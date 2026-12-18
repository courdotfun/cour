// @cour/sdk — quote and trade COUR tokens on Elysium from your own code.
//
// Every COUR token trades in ONE Uniswap v4 pool whose hook is COURHook: the bonding curve is a hook-owned position
// in that pool before graduation, the locked full-range LP after. So the same calls work for the token's whole life:
//   • quotes: the official Uniswap V4Quoter on the token's pool (the hook's creator fee, anti-snipe tax and the
//     graduation are inside the quoted output — no off-chain curve math);
//   • trades: the official Universal Router (V4_SWAP, Permit2), with amountOutMinimum as the protection. Buys must use
//     the extreme price limit (the router does); exact-output swaps are not supported.
// Swaps are sent with a gas limit of 1.5× the estimate: a swap that lands in a block with a newer timestamp also
// writes the hook's TWAP accumulator, which an estimate made on the latest block does not include.
import {
  concat, encodeAbiParameters, encodeFunctionData, parseAbiParameters, toHex, zeroAddress,
  type Address, type Hash, type Hex, type PublicClient, type WalletClient,
} from "viem";
import { ELYSIUM, PAIR_ASSETS, WHYPE_USDC_HOP, type PairRoute } from "./addresses.js";
import {
  erc20Abi, factoryAbi, feeVaultAbi, hookAbi, permit2Abi, stateViewAbi, universalRouterAbi, v4QuoterAbi, wethAbi,
} from "./abi.js";

export * from "./addresses.js";
export * from "./abi.js";

export const TOTAL_SUPPLY = 1_000_000_000n * 10n ** 18n;
/** topic0 of the COUR events (checked against Elysium logs). */
export const TOPICS = {
  TokenLaunched: "0x9b0a2386fd3b892cade5eb9eb4fd12ece185c5a1d80b865be68625ef19fb4c42",
  Trade: "0xe89daa9d1b4df5065ace41fcda035c774cf5f249c4720917af5a7b3f81ae3940",
  Graduated: "0x9f701a4334b59dd58c98f71a6f2e478a654257267378c8642728bb4951d5ec3d",
  FeeTaken: "0x40f9135b052ab3989f5d166e503a95b20d932a5bcd98ff125b387fe1d31e64c2",
} as const;

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };
export type TokenState = {
  token: Address;
  /** quote asset (WHYPE for HYPE) — also called the pair asset */
  stock: Address;
  stockDecimals: number;
  creator: Address;
  feeRecipient: Address;
  creatorFeeBps: number;
  /** 0 CREATOR · 1 HOLDERS · 2 BUYBACK · 3 BUYBACK_BURN */
  mode: number;
  launchedAt: number;
  graduated: boolean;
  /** curve progress in bps of the curve supply (10000 once graduated) */
  progressBps: number;
  sqrtPriceX96: bigint;
  /** price of 1 token in the quote asset (human units), pool spot */
  priceInStock: number;
  /** fully diluted market cap in the quote asset (1e9 tokens × price) */
  marketCapInStock: number;
  poolKey: PoolKey;
  poolId: Hex;
  tokenIsZero: boolean;
};
type Writer = WalletClient & { account: { address: Address } };
const lc = (a: string) => a.toLowerCase() as Address;
const deadlineIn = (secs: number) => BigInt(Math.floor(Date.now() / 1000) + secs);
const BPS = 10_000n;

/** The token's pool key, as recorded by COURHook. */
export async function getPoolKey(pc: PublicClient, token: Address): Promise<PoolKey> {
  const k = await pc.readContract({ address: ELYSIUM.hook, abi: hookAbi, functionName: "poolKeyOf", args: [token] });
  if (k.hooks === zeroAddress) throw new Error("Not a COUR token");
  return { currency0: lc(k.currency0), currency1: lc(k.currency1), fee: k.fee, tickSpacing: k.tickSpacing, hooks: lc(k.hooks) };
}

export async function isGraduated(pc: PublicClient, token: Address): Promise<boolean> {
  return pc.readContract({ address: ELYSIUM.hook, abi: hookAbi, functionName: "graduated", args: [token] });
}

/** Everything about a COUR token in one call batch: config, phase, progress, price, market cap, pool key. */
export async function getTokenState(pc: PublicClient, token: Address): Promise<TokenState> {
  const [s, poolKey, td, progress, poolId] = await Promise.all([
    pc.readContract({ address: ELYSIUM.hook, abi: hookAbi, functionName: "poolState", args: [token] }),
    getPoolKey(pc, token),
    pc.readContract({ address: ELYSIUM.feeVault, abi: feeVaultAbi, functionName: "tokenData", args: [token] }),
    pc.readContract({ address: ELYSIUM.hook, abi: hookAbi, functionName: "progressBps", args: [token] }),
    pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "poolIdOf", args: [token] }),
  ]);
  if (s.phase === 0) throw new Error("Not a COUR token");
  const sd = await pc.readContract({ address: td.quote, abi: erc20Abi, functionName: "decimals" });
  const [sqrtPriceX96] = await pc.readContract({ address: ELYSIUM.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] });
  const r = Number(sqrtPriceX96) / 2 ** 96;
  const p01 = r * r; // currency1 per currency0, raw units
  const raw = s.tokenIsZero ? p01 : 1 / p01; // quote raw per token raw
  const priceInStock = raw * 10 ** (18 - sd);
  return {
    token: lc(token), stock: lc(td.quote), stockDecimals: sd, creator: lc(td.creator), feeRecipient: lc(td.feeRecipient),
    creatorFeeBps: s.feeBps, mode: td.mode, launchedAt: Number(s.launchedAt),
    graduated: s.phase === 2, progressBps: Number(progress), sqrtPriceX96,
    priceInStock, marketCapInStock: priceInStock * 1e9,
    poolKey, poolId, tokenIsZero: s.tokenIsZero,
  };
}

/** LaunchTax.taxBps: 9900·(5−dt)^6/5^6 in whole bps for whole-second dt < 5 after launch, else 0. */
export function launchTaxBps(launchedAt: number, nowTs: number): bigint {
  if (nowTs <= launchedAt) return 9900n;
  const dt = BigInt(nowTs - launchedAt);
  if (dt >= 5n) return 0n;
  return (9900n * (5n - dt) ** 6n) / 15625n;
}
const mulDivUp = (a: bigint, b: bigint, d: bigint) => (a * b + d - 1n) / d;

async function quoteSingle(pc: PublicClient, s: TokenState, zeroForOne: boolean, amount: bigint): Promise<bigint> {
  const { result } = await pc.simulateContract({
    address: ELYSIUM.v4Quoter,
    abi: v4QuoterAbi,
    functionName: "quoteExactInputSingle",
    args: [{ poolKey: s.poolKey, zeroForOne, exactAmount: amount, hookData: "0x" }],
  });
  return result[0];
}

/**
 * Quote asset in → tokens out (V4Quoter, both phases). `fee` / `tax` = what the hook charges on this input at the
 * latest block's timestamp (fee = ceil(in·bps/1e4); tax = anti-snipe, first 5 s, 100 % to the COUR treasury).
 * `launchSecond: true` = the launch second, when tax + fee reach 100 % and buys revert.
 */
export async function quoteBuy(pc: PublicClient, token: Address, stockIn: bigint): Promise<{ tokensOut: bigint; fee: bigint; tax: bigint; venue: "curve" | "pool"; launchSecond?: true }> {
  const s = await getTokenState(pc, token);
  const now = Number((await pc.getBlock()).timestamp);
  const fee = mulDivUp(stockIn, BigInt(s.creatorFeeBps), BPS);
  const taxBps = launchTaxBps(s.launchedAt, now);
  const tax = taxBps === 0n ? 0n : mulDivUp(stockIn, taxBps, BPS);
  const venue = s.graduated ? "pool" : "curve";
  if (fee + tax >= stockIn) return { tokensOut: 0n, fee, tax, venue, launchSecond: true };
  return { tokensOut: await quoteSingle(pc, s, !s.tokenIsZero, stockIn), fee, tax, venue };
}

/** Tokens in → quote asset out (the hook's fee already deducted). */
export async function quoteSell(pc: PublicClient, token: Address, tokensIn: bigint): Promise<{ stockOut: bigint; fee: bigint; venue: "curve" | "pool" }> {
  const s = await getTokenState(pc, token);
  const stockOut = await quoteSingle(pc, s, s.tokenIsZero, tokensIn);
  const bps = BigInt(s.creatorFeeBps);
  const gross = stockOut > 0n ? (stockOut * BPS) / (BPS - bps) : 0n;
  return { stockOut, fee: gross - stockOut, venue: s.graduated ? "pool" : "curve" };
}

async function ensureAllowance(pc: PublicClient, wc: Writer, erc20: Address, spender: Address, amount: bigint) {
  const cur = await pc.readContract({ address: erc20, abi: erc20Abi, functionName: "allowance", args: [wc.account.address, spender] });
  if (cur >= amount) return;
  const h = await wc.writeContract({ address: erc20, abi: erc20Abi, functionName: "approve", args: [spender, (1n << 256n) - 1n], account: wc.account, chain: wc.chain ?? null });
  const r = await pc.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error("approve reverted");
}

/** ERC-20 → Permit2 and Permit2 → Universal Router approvals, each only when missing. */
async function ensurePermit2(pc: PublicClient, wc: Writer, asset: Address, amount: bigint) {
  await ensureAllowance(pc, wc, asset, ELYSIUM.permit2, amount);
  const [amt, exp] = await pc.readContract({ address: ELYSIUM.permit2, abi: permit2Abi, functionName: "allowance", args: [wc.account.address, asset, ELYSIUM.universalRouter] });
  const now = Math.floor(Date.now() / 1000);
  if (amt >= amount && Number(exp) > now + 600) return;
  const h = await wc.writeContract({ address: ELYSIUM.permit2, abi: permit2Abi, functionName: "approve", args: [asset, ELYSIUM.universalRouter, (1n << 160n) - 1n, now + 30 * 86400], account: wc.account, chain: wc.chain ?? null });
  const r = await pc.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error("Permit2 approve reverted");
}

/** Universal Router V4_SWAP with SWAP_EXACT_IN_SINGLE · SETTLE_ALL · TAKE_ALL (layout with minHopPriceX36). */
export function encodeSingleSwap(a: { key: PoolKey; zeroForOne: boolean; amountIn: bigint; minOut: bigint; deadline: bigint }): Hex {
  const [cin, cout] = a.zeroForOne ? [a.key.currency0, a.key.currency1] : [a.key.currency1, a.key.currency0];
  const params = encodeAbiParameters(
    parseAbiParameters("((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 amountIn,uint128 amountOutMinimum,uint256 minHopPriceX36,bytes hookData)"),
    [{ poolKey: a.key, zeroForOne: a.zeroForOne, amountIn: a.amountIn, amountOutMinimum: a.minOut, minHopPriceX36: 0n, hookData: "0x" }],
  );
  const settle = encodeAbiParameters(parseAbiParameters("address,uint256"), [cin, a.amountIn]);
  const take = encodeAbiParameters(parseAbiParameters("address,uint256"), [cout, a.minOut]);
  const input = encodeAbiParameters(parseAbiParameters("bytes,bytes[]"), [concat([toHex(0x06, { size: 1 }), toHex(0x0c, { size: 1 }), toHex(0x0f, { size: 1 })]), [params, settle, take]]);
  return encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: ["0x10", [input], a.deadline] });
}

async function sendSwap(pc: PublicClient, wc: Writer, data: Hex): Promise<Hash> {
  const est = await pc.estimateGas({ account: wc.account.address, to: ELYSIUM.universalRouter, data });
  return wc.sendTransaction({ to: ELYSIUM.universalRouter, data, gas: (est * 3n) / 2n, account: wc.account, chain: wc.chain ?? null });
}

export type TradeOpts = { slippageBps?: number; deadlineSecs?: number };

/** Buy `token` with `stockIn` of its quote asset through the Universal Router (Permit2 approvals if needed). */
export async function buy(pc: PublicClient, wc: Writer, token: Address, stockIn: bigint, o: TradeOpts = {}): Promise<{ hash: Hash; minOut: bigint; quoted: bigint }> {
  const s = await getTokenState(pc, token);
  const q = await quoteBuy(pc, token, stockIn);
  if (q.launchSecond) throw new Error("Launch protection: buys are not possible in the launch second");
  const minOut = (q.tokensOut * BigInt(10_000 - (o.slippageBps ?? 100))) / 10_000n;
  await ensurePermit2(pc, wc, s.stock, stockIn);
  const data = encodeSingleSwap({ key: s.poolKey, zeroForOne: !s.tokenIsZero, amountIn: stockIn, minOut, deadline: deadlineIn(o.deadlineSecs ?? 600) });
  return { hash: await sendSwap(pc, wc, data), minOut, quoted: q.tokensOut };
}

/** Sell `tokensIn` of `token` for its quote asset through the Universal Router. */
export async function sell(pc: PublicClient, wc: Writer, token: Address, tokensIn: bigint, o: TradeOpts = {}): Promise<{ hash: Hash; minOut: bigint; quoted: bigint }> {
  const s = await getTokenState(pc, token);
  const q = await quoteSell(pc, token, tokensIn);
  const minOut = (q.stockOut * BigInt(10_000 - (o.slippageBps ?? 100))) / 10_000n;
  await ensurePermit2(pc, wc, token, tokensIn);
  const data = encodeSingleSwap({ key: s.poolKey, zeroForOne: s.tokenIsZero, amountIn: tokensIn, minOut, deadline: deadlineIn(o.deadlineSecs ?? 600) });
  return { hash: await sendSwap(pc, wc, data), minOut, quoted: q.stockOut };
}

// ───────────────────────── native HYPE ⇄ quote asset (Uniswap v4 via the Universal Router)
// "Buy with HYPE" is two transactions: HYPE → quote asset (wrap for WHYPE, else a v4 swap), then buy() with what
// you received.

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
