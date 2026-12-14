// @cour/sdk — quote and trade COUR tokens on Elysium from your own code.
//
// One rule for integrators: trade through COURRouter. It sends the trade to the token's bonding curve
// before graduation and to its Uniswap v4 pool (with the COUR hook) after, so the same call works for
// the token's whole life. Quotes: the curve's own view functions before graduation (exactly what the
// contract will do, no off-chain math), the Uniswap v4 Quoter after (simulates the pool + hook fee).
import {
  concat, encodeAbiParameters, encodeFunctionData, keccak256, parseAbiParameters, toHex, zeroAddress,
  type Address, type Hash, type Hex, type PublicClient, type WalletClient,
} from "viem";
import { ELYSIUM, PAIR_ASSETS, POOL_LP_FEE, POOL_TICK_SPACING, WHYPE_USDC_HOP, type PairRoute } from "./addresses.js";
import {
  curveAbi, erc20Abi, factoryAbi, permit2Abi, routerAbi, stateViewAbi, universalRouterAbi, v4QuoterAbi, wethAbi,
} from "./abi.js";

export * from "./addresses.js";
export * from "./abi.js";

export const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 18n;
export const TOPICS = {
  TokenLaunched: "0x89a2c4d00534627bf29d07eb9b7d4b07df796fee92155e24140f3af3b0a89462",
  CurveTrade: "0xff97a934874a0b13dbb8d5d75e670ef1518b2691d415a892491d156802c93059",
  Graduated: "0xdf9e4d7e38c0b4f9b2b0c31c082370dd912b89a99ebaf6129c106a6b81253f67",
  FeeTaken: "0x08916d3d93945bad75aff3d475d35b4b8161581f79d173840c72eca62c545a75",
} as const;

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
export type TokenState = {
  token: Address; curve: Address; stock: Address; stockDecimals: number; creator: Address;
  creatorFeeBps: number; mode: number; launchedAt: number;
  graduated: boolean; progressBps: number; vS: bigint; vT: bigint;
  /** price of 1 token in the pair asset (human units) */
  priceInStock: number;
  /** fully diluted market cap in the pair asset (1e9 tokens × price) */
  marketCapInStock: number;
  poolKey: PoolKey; poolId: Hex; tokenIsZero: boolean;
};
type Writer = WalletClient & { account: { address: Address } };
const lc = (a: string) => a.toLowerCase() as Address;
const deadlineIn = (secs: number) => BigInt(Math.floor(Date.now() / 1000) + secs);

/** The one legitimate graduation pool key for (token, stock): fee 0, tick spacing 60, COUR hook, sorted currencies. */
export function getPoolKey(token: Address, stock: Address, hook: Address = ELYSIUM.hook): { key: PoolKey; tokenIsZero: boolean; poolId: Hex } {
  const tokenIsZero = BigInt(token) < BigInt(stock);
  const [currency0, currency1] = tokenIsZero ? [token, stock] : [stock, token];
  const key: PoolKey = { currency0: lc(currency0), currency1: lc(currency1), fee: POOL_LP_FEE, tickSpacing: POOL_TICK_SPACING, hooks: lc(hook) };
  const poolId = keccak256(encodeAbiParameters(parseAbiParameters("address,address,uint24,int24,address"), [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
  return { key, tokenIsZero, poolId };
}

export async function isGraduated(pc: PublicClient, token: Address): Promise<boolean> {
  const curve = await pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "curveOf", args: [token] });
  if (curve === zeroAddress) throw new Error("Not a COUR token");
  return pc.readContract({ address: curve, abi: curveAbi, functionName: "graduated" });
}

/** Everything about a COUR token in one call batch: config, curve state, price, market cap, pool key. */
export async function getTokenState(pc: PublicClient, token: Address): Promise<TokenState> {
  const [cfg, curve] = await Promise.all([
    pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "tokenConfig", args: [token] }),
    pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "curveOf", args: [token] }),
  ]);
  if (curve === zeroAddress) throw new Error("Not a COUR token");
  const [graduated, progressBps, vS, vT] = await Promise.all([
    pc.readContract({ address: curve, abi: curveAbi, functionName: "graduated" }),
    pc.readContract({ address: curve, abi: curveAbi, functionName: "progressBps" }),
    pc.readContract({ address: curve, abi: curveAbi, functionName: "vS" }),
    pc.readContract({ address: curve, abi: curveAbi, functionName: "vT" }),
  ]);
  const { key, tokenIsZero, poolId } = getPoolKey(token, cfg.stock);
  const sd = cfg.stockDecimals;
  let priceInStock: number;
  if (!graduated) priceInStock = (Number(vS) / 10 ** sd) / (Number(vT) / 1e18);
  else {
    const [sqrtPriceX96] = await pc.readContract({ address: ELYSIUM.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] });
    const r = Number(sqrtPriceX96) / 2 ** 96;
    const p01 = r * r; // currency1 per currency0, raw units
    const raw = tokenIsZero ? p01 : 1 / p01; // stock raw per token raw
    priceInStock = raw * 10 ** (18 - sd);
  }
  return {
    token: lc(token), curve: lc(curve), stock: lc(cfg.stock), stockDecimals: sd, creator: lc(cfg.creator),
    creatorFeeBps: cfg.creatorFeeBps, mode: cfg.mode, launchedAt: Number(cfg.launchedAt),
    graduated, progressBps: Number(progressBps), vS, vT,
    priceInStock, marketCapInStock: priceInStock * 1e9,
    poolKey: key, poolId, tokenIsZero,
  };
}

/** Pair asset in → tokens out. Curve: exact contract result incl. fee + anti-snipe tax. Pool: v4 Quoter (hook fee included). */
export async function quoteBuy(pc: PublicClient, token: Address, stockIn: bigint): Promise<{ tokensOut: bigint; fee: bigint; tax: bigint; venue: "curve" | "pool"; launchSecond?: true }> {
  const s = await getTokenState(pc, token);
  if (!s.graduated) {
    try {
      const [tokensOut, fee, tax] = await pc.readContract({ address: s.curve, abi: curveAbi, functionName: "quoteBuy", args: [stockIn] });
      return { tokensOut, fee, tax, venue: "curve" };
    } catch (e) {
      // Launch second (anti-snipe): 99 % tax + the creator fee exceed the input, so the curve's quote
      // underflows and a buy reverts with ZeroAmount. Nothing can be bought until the next second.
      const now = Number((await pc.getBlock()).timestamp);
      if (now <= s.launchedAt) return { tokensOut: 0n, fee: (stockIn * BigInt(s.creatorFeeBps) + 9999n) / 10000n, tax: (stockIn * 9900n + 9999n) / 10000n, venue: "curve", launchSecond: true };
      throw e;
    }
  }
  const path = [{ intermediateCurrency: s.token, fee: s.poolKey.fee, tickSpacing: s.poolKey.tickSpacing, hooks: s.poolKey.hooks, hookData: "0x" as Hex }];
  const { result } = await pc.simulateContract({ address: ELYSIUM.v4Quoter, abi: v4QuoterAbi, functionName: "quoteExactInput", args: [{ exactCurrency: s.stock, path, exactAmount: stockIn }] });
  return { tokensOut: result[0], fee: (stockIn * BigInt(s.creatorFeeBps) + 9999n) / 10000n, tax: 0n, venue: "pool" };
}

/** Tokens in → pair asset out (fee already deducted). */
export async function quoteSell(pc: PublicClient, token: Address, tokensIn: bigint): Promise<{ stockOut: bigint; fee: bigint; venue: "curve" | "pool" }> {
  const s = await getTokenState(pc, token);
  if (!s.graduated) {
    const [stockOut, fee] = await pc.readContract({ address: s.curve, abi: curveAbi, functionName: "quoteSell", args: [tokensIn] });
    return { stockOut, fee, venue: "curve" };
  }
  const path = [{ intermediateCurrency: s.stock, fee: s.poolKey.fee, tickSpacing: s.poolKey.tickSpacing, hooks: s.poolKey.hooks, hookData: "0x" as Hex }];
  const { result } = await pc.simulateContract({ address: ELYSIUM.v4Quoter, abi: v4QuoterAbi, functionName: "quoteExactInput", args: [{ exactCurrency: s.token, path, exactAmount: tokensIn }] });
  const stockOut = result[0];
  return { stockOut, fee: (stockOut * BigInt(s.creatorFeeBps)) / (10000n - BigInt(s.creatorFeeBps)), venue: "pool" };
}

async function ensureAllowance(pc: PublicClient, wc: Writer, erc20: Address, spender: Address, amount: bigint) {
  const cur = await pc.readContract({ address: erc20, abi: erc20Abi, functionName: "allowance", args: [wc.account.address, spender] });
  if (cur >= amount) return;
  const h = await wc.writeContract({ address: erc20, abi: erc20Abi, functionName: "approve", args: [spender, amount], account: wc.account, chain: wc.chain ?? null });
  const r = await pc.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error("approve reverted");
}

export type TradeOpts = { slippageBps?: number; deadlineSecs?: number };

/** Buy `token` with `stockIn` of its pair asset through COURRouter (approves the router if needed). */
export async function buy(pc: PublicClient, wc: Writer, token: Address, stockIn: bigint, o: TradeOpts = {}): Promise<{ hash: Hash; minOut: bigint; quoted: bigint }> {
  const s = await getTokenState(pc, token);
  const q = await quoteBuy(pc, token, stockIn);
  const minOut = (q.tokensOut * BigInt(10_000 - (o.slippageBps ?? 100))) / 10_000n;
  await ensureAllowance(pc, wc, s.stock, ELYSIUM.router, stockIn);
  const hash = await wc.writeContract({ address: ELYSIUM.router, abi: routerAbi, functionName: "buy", args: [token, stockIn, minOut, deadlineIn(o.deadlineSecs ?? 600)], account: wc.account, chain: wc.chain ?? null });
  return { hash, minOut, quoted: q.tokensOut };
}

/** Sell `tokensIn` of `token` for its pair asset through COURRouter. */
export async function sell(pc: PublicClient, wc: Writer, token: Address, tokensIn: bigint, o: TradeOpts = {}): Promise<{ hash: Hash; minOut: bigint; quoted: bigint }> {
  const q = await quoteSell(pc, token, tokensIn);
  const minOut = (q.stockOut * BigInt(10_000 - (o.slippageBps ?? 100))) / 10_000n;
  await ensureAllowance(pc, wc, token, ELYSIUM.router, tokensIn);
  const hash = await wc.writeContract({ address: ELYSIUM.router, abi: routerAbi, functionName: "sell", args: [token, tokensIn, minOut, deadlineIn(o.deadlineSecs ?? 600)], account: wc.account, chain: wc.chain ?? null });
  return { hash, minOut, quoted: q.stockOut };
}

// ───────────────────────── native HYPE ⇄ pair asset (Uniswap v4 via the Universal Router)
// COURRouter.buyWithETH is not configured on Elysium (it is v3-only), so "buy with HYPE" is two
// transactions: HYPE → pair asset (wrap for WHYPE, else a v4 swap), then buy() with what you received.

export function pairRoute(asset: Address): PairRoute {
  const r = PAIR_ASSETS.find((x) => x.address.toLowerCase() === asset.toLowerCase());
  if (!r) throw new Error("Unknown pair asset " + asset);
  return r;
}
type PathKey = { intermediateCurrency: Address; fee: number; tickSpacing: number; hooks: Address; hookData: Hex };
const hop = (cur: Address, p: { fee: number; tickSpacing: number; hooks: Address }): PathKey => ({ intermediateCurrency: cur, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks, hookData: "0x" });
function pathFromHype(r: PairRoute): PathKey[] {
  if (r.quote === "HYPE") return [hop(r.address, r)];
  return [hop(ELYSIUM.usdc, WHYPE_USDC_HOP), hop(r.address, r)];
}
function pathToHype(r: PairRoute): PathKey[] {
  if (r.quote === "HYPE") return [hop(zeroAddress, r)];
  return [hop(ELYSIUM.usdc, r), hop(zeroAddress, WHYPE_USDC_HOP)];
}
const PATH_T = "(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[]";
function v4SwapInput(currencyIn: Address, path: PathKey[], amountIn: bigint, currencyOut: Address, minOut: bigint): Hex {
  // Elysium's Universal Router uses the v4-periphery ExactInputParams WITH minHopPriceX36.
  const p = encodeAbiParameters(parseAbiParameters(`(address currencyIn,${PATH_T} path,uint256[] minHopPriceX36,uint128 amountIn,uint128 amountOutMinimum)`), [
    { currencyIn, path, minHopPriceX36: [], amountIn, amountOutMinimum: minOut },
  ]);
  const settle = encodeAbiParameters(parseAbiParameters("address,uint256"), [currencyIn, amountIn]);
  const take = encodeAbiParameters(parseAbiParameters("address,uint256"), [currencyOut, minOut]);
  // V4_SWAP actions: SWAP_EXACT_IN 0x07, SETTLE_ALL 0x0c, TAKE_ALL 0x0f
  return encodeAbiParameters(parseAbiParameters("bytes,bytes[]"), [concat([toHex(0x07, { size: 1 }), toHex(0x0c, { size: 1 }), toHex(0x0f, { size: 1 })]), [p, settle, take]]);
}

/** How much `asset` `hypeIn` wei of native HYPE buys now. */
export async function quoteHypeToPairAsset(pc: PublicClient, asset: Address, hypeIn: bigint): Promise<bigint> {
  const r = pairRoute(asset);
  if (r.quote === "WRAP") return hypeIn;
  const { result } = await pc.simulateContract({ address: ELYSIUM.v4Quoter, abi: v4QuoterAbi, functionName: "quoteExactInput", args: [{ exactCurrency: zeroAddress, path: pathFromHype(r), exactAmount: hypeIn }] });
  return result[0];
}

/** How much native HYPE `amountIn` of `asset` sells for now. */
export async function quotePairAssetToHype(pc: PublicClient, asset: Address, amountIn: bigint): Promise<bigint> {
  const r = pairRoute(asset);
  if (r.quote === "WRAP") return amountIn;
  const { result } = await pc.simulateContract({ address: ELYSIUM.v4Quoter, abi: v4QuoterAbi, functionName: "quoteExactInput", args: [{ exactCurrency: asset, path: pathToHype(r), exactAmount: amountIn }] });
  return result[0];
}

/** HYPE → pair asset. Returns the amount received (balance difference). */
export async function hypeToPairAsset(pc: PublicClient, wc: Writer, asset: Address, hypeIn: bigint, o: TradeOpts = {}): Promise<{ hash: Hash; received: bigint }> {
  const r = pairRoute(asset);
  const before = await pc.readContract({ address: asset, abi: erc20Abi, functionName: "balanceOf", args: [wc.account.address] });
  let hash: Hash;
  if (r.quote === "WRAP") {
    hash = await wc.writeContract({ address: asset, abi: wethAbi, functionName: "deposit", value: hypeIn, account: wc.account, chain: wc.chain ?? null });
  } else {
    const q = await quoteHypeToPairAsset(pc, asset, hypeIn);
    const minOut = (q * BigInt(10_000 - (o.slippageBps ?? 100))) / 10_000n;
    const input = v4SwapInput(zeroAddress, pathFromHype(r), hypeIn, asset, minOut);
    hash = await wc.sendTransaction({ to: ELYSIUM.universalRouter, data: encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: ["0x10", [input], deadlineIn(o.deadlineSecs ?? 600)] }), value: hypeIn, account: wc.account, chain: wc.chain ?? null });
  }
  const rc = await pc.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error("HYPE → pair asset reverted");
  const after = await pc.readContract({ address: asset, abi: erc20Abi, functionName: "balanceOf", args: [wc.account.address], blockNumber: rc.blockNumber });
  return { hash, received: after - before };
}

/** Pair asset → native HYPE (WHYPE: unwrap; else Permit2 approvals + a v4 swap). */
export async function pairAssetToHype(pc: PublicClient, wc: Writer, asset: Address, amountIn: bigint, o: TradeOpts = {}): Promise<{ hash: Hash }> {
  const r = pairRoute(asset);
  if (r.quote === "WRAP") {
    const hash = await wc.writeContract({ address: asset, abi: wethAbi, functionName: "withdraw", args: [amountIn], account: wc.account, chain: wc.chain ?? null });
    await pc.waitForTransactionReceipt({ hash });
    return { hash };
  }
  const me = wc.account.address, ur = ELYSIUM.universalRouter;
  await ensureAllowance(pc, wc, asset, ELYSIUM.permit2, amountIn);
  const [amt, exp] = await pc.readContract({ address: ELYSIUM.permit2, abi: permit2Abi, functionName: "allowance", args: [me, asset, ur] });
  if (amt < amountIn || exp < Math.floor(Date.now() / 1000) + 60) {
    const h = await wc.writeContract({ address: ELYSIUM.permit2, abi: permit2Abi, functionName: "approve", args: [asset, ur, (1n << 160n) - 1n, Math.floor(Date.now() / 1000) + 30 * 86400], account: wc.account, chain: wc.chain ?? null });
    await pc.waitForTransactionReceipt({ hash: h });
  }
  const q = await quotePairAssetToHype(pc, asset, amountIn);
  const minOut = (q * BigInt(10_000 - (o.slippageBps ?? 100))) / 10_000n;
  const input = v4SwapInput(asset, pathToHype(r), amountIn, zeroAddress, minOut);
  const hash = await wc.sendTransaction({ to: ur, data: encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: ["0x10", [input], deadlineIn(o.deadlineSecs ?? 600)] }), value: 0n, account: wc.account, chain: wc.chain ?? null });
  const rc = await pc.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error("pair asset → HYPE reverted");
  return { hash };
}

/** Convenience: HYPE → pair asset → token (2 tx + approve). */
export async function buyWithHype(pc: PublicClient, wc: Writer, token: Address, hypeIn: bigint, o: TradeOpts = {}) {
  const s = await getTokenState(pc, token);
  const leg1 = await hypeToPairAsset(pc, wc, s.stock, hypeIn, o);
  const leg2 = await buy(pc, wc, token, leg1.received, o);
  return { leg1, leg2 };
}

/** Convenience: token → pair asset → HYPE. */
export async function sellToHype(pc: PublicClient, wc: Writer, token: Address, tokensIn: bigint, o: TradeOpts = {}) {
  const s = await getTokenState(pc, token);
  const before = await pc.readContract({ address: s.stock, abi: erc20Abi, functionName: "balanceOf", args: [wc.account.address] });
  const leg1 = await sell(pc, wc, token, tokensIn, o);
  const rc = await pc.waitForTransactionReceipt({ hash: leg1.hash });
  if (rc.status !== "success") throw new Error("sell reverted");
  const after = await pc.readContract({ address: s.stock, abi: erc20Abi, functionName: "balanceOf", args: [wc.account.address], blockNumber: rc.blockNumber });
  const leg2 = await pairAssetToHype(pc, wc, s.stock, after - before, o);
  return { leg1, leg2 };
}
