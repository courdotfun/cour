// On-chain trade quotes for the order panel. Every number comes from a contract call — nothing is estimated or
// hardcoded.
//
// Every COUR token trades in ONE Uniswap v4 pool whose hook is COURHook: the bonding curve is a hook-owned position
// in that pool before graduation, the locked full-range LP after. So both phases quote the same way: the official
// V4Quoter.quoteExactInputSingle on the token's PoolKey (the hook's fee, anti-snipe tax and graduation are inside the
// quoted output). The fee / tax breakdown shown next to it uses the hook's own rounding (fee = ceil(gross·bps/1e4),
// tax = LaunchTax.taxOn).
// Pay with native HYPE (buys): HYPE → quote first (WHYPE: 1:1 wrap; other quotes: their v4 route), then the pool.
// Price impact = how much worse the quoted rate is than a tiny (1/1000) quote on the same route.
import { erc20Abi, feeVaultAbi, hookAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { findPairAsset, requireActiveChain, type Hex } from "../chains/registry";
import { userError } from "../ui/errors";
import type { PoolKey } from "./permit2";
import { quoteNativeToAsset, wrappedNative } from "./v4swap";

const PHASE_POOL = 2; // COURHook.Phase: NONE 0, CURVE 1, POOL 2
const BPS = 10000n;

const v4QuoterAbi = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

export interface TokenMarket {
  chainId: number;
  token: Hex;
  /** quote asset (internal name: pair asset / "stock") */
  stock: Hex;
  stockDecimals: number;
  feeBps: number; // creator fee charged by the hook on every trade
  mode: number; // 0 CREATOR · 1 HOLDERS · 2 BUYBACK · 3 BUYBACK_BURN
  creator: Hex;
  feeRecipient: Hex;
  graduated: boolean;
  launchedAt: number;
  tokenIsZero: boolean;
  key: PoolKey;
}

// pool key + config never change after launch: read once per token; the phase is re-read at most every 15 s
const MKT = new Map<string, { base: Omit<TokenMarket, "graduated" | "feeRecipient">; grad: boolean; gradAt: number; feeRecipient: Hex }>();

/** Live market parameters of a COUR token (COURHook + FeeVault, never the indexer). */
export async function loadMarket(chainId: number, token: Hex): Promise<TokenMarket> {
  const { contracts } = requireActiveChain(chainId);
  const pc = publicClientFor(chainId);
  const id = `${chainId}:${token.toLowerCase()}`;
  let m = MKT.get(id);
  if (!m) {
    const [s, key, td] = (await Promise.all([
      pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "poolState", args: [token] }),
      pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "poolKeyOf", args: [token] }),
      pc.readContract({ address: contracts.feeVault, abi: feeVaultAbi, functionName: "tokenData", args: [token] }),
    ])) as [any, any, any];
    if (!s || Number(s.phase) === 0) throw new Error("Not a COUR token on this network");
    const stockDecimals = Number(await pc.readContract({ address: td.quote, abi: erc20Abi, functionName: "decimals" }));
    m = {
      base: {
        chainId,
        token,
        stock: (td.quote as string).toLowerCase() as Hex,
        stockDecimals,
        feeBps: Number(s.feeBps),
        mode: Number(td.mode),
        creator: (td.creator as string).toLowerCase() as Hex,
        launchedAt: Number(s.launchedAt),
        tokenIsZero: Boolean(s.tokenIsZero),
        key: { currency0: key.currency0, currency1: key.currency1, fee: Number(key.fee), tickSpacing: Number(key.tickSpacing), hooks: key.hooks },
      },
      grad: Number(s.phase) === PHASE_POOL,
      gradAt: Date.now(),
      feeRecipient: (td.feeRecipient as string).toLowerCase() as Hex,
    };
    MKT.set(id, m);
  } else if (!m.grad && Date.now() - m.gradAt > 15_000) {
    m.grad = (await pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "graduated", args: [token] })) as boolean;
    m.gradAt = Date.now();
  }
  return { ...m.base, graduated: m.grad, feeRecipient: m.feeRecipient };
}

export type Side = "buy" | "sell";
export type Pay = "pair" | "native";

export interface TradeQuote {
  side: Side;
  pay: Pay;
  route: "curve" | "pool";
  amountIn: bigint;
  amountOut: bigint;
  minOut: bigint;
  slippageBps: number;
  /** quote-asset amount entering the pool (buy) — for native pay, after the HYPE → quote leg */
  stockIn: bigint | null;
  /** creator fee charged, in quote raw units */
  fee: bigint;
  feeBps: number;
  /** anti-snipe tax (buys blocked in the launch second, then 25.95 / 4.61 / 0.40 %, 0 from t=4; 100 % to the COUR treasury), quote raw units */
  tax: bigint;
  /** 0..10000; null when it can't be computed (tiny inputs) */
  priceImpactBps: number | null;
  /** human route, e.g. ["HYPE","WHYPE","$TICK"] */
  path: string[];
  v3FeesBps: number[];
}

/** LaunchTax.taxBps (src/libraries/LaunchTax.sol): 9900·(5−dt)^6/5^6 for whole-second dt < 5, else 0. */
export function launchTaxBps(launchedAt: number, nowTs: number): bigint {
  if (nowTs <= launchedAt) return 9900n;
  const dt = BigInt(nowTs - launchedAt);
  if (dt >= 5n) return 0n;
  const base = 5n - dt;
  return (9900n * base ** 6n) / 15625n;
}

const mulDivUp = (a: bigint, b: bigint, d: bigint) => (a * b + d - 1n) / d;

/** fee + tax the hook charges on a buy of `gross` quote (COURHook.beforeSwap rounding) */
export function buyCharges(m: Pick<TokenMarket, "feeBps" | "launchedAt">, gross: bigint, nowTs = Math.floor(Date.now() / 1000)) {
  const fee = mulDivUp(gross, BigInt(m.feeBps), BPS);
  const taxBps = launchTaxBps(m.launchedAt, nowTs);
  const tax = taxBps === 0n ? 0n : mulDivUp(gross, taxBps, BPS);
  return { fee, tax };
}

async function poolOut(m: TokenMarket, side: Side, amountIn: bigint): Promise<bigint> {
  const c = requireActiveChain(m.chainId);
  // buy = quote → token; zeroForOne = the input is currency0
  const zeroForOne = side === "buy" ? !m.tokenIsZero : m.tokenIsZero;
  const { result } = await publicClientFor(m.chainId).simulateContract({
    address: c.contracts.v4Quoter,
    abi: v4QuoterAbi,
    functionName: "quoteExactInputSingle",
    args: [{ poolKey: m.key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
  });
  return (result as readonly [bigint, bigint])[0];
}

/** One pool leg: quote ⇄ token, with the hook's fee / tax breakdown. */
export async function legOut(m: TokenMarket, side: Side, amountIn: bigint): Promise<{ out: bigint; fee: bigint; tax: bigint }> {
  const out = await poolOut(m, side, amountIn);
  if (side === "buy") return { out, ...buyCharges(m, amountIn) };
  // sell: the hook takes ceil(gross·bps/1e4) from the quote output; `out` is after that fee
  const bps = BigInt(m.feeBps);
  const gross = out > 0n ? (out * BPS) / (BPS - bps) : 0n;
  return { out, fee: gross - out, tax: 0n };
}

function symbolOf(chainId: number, addr: Hex): string {
  const c = requireActiveChain(chainId);
  const a = addr.toLowerCase();
  return c.pairAssets.find((p) => p.address.toLowerCase() === a)?.symbol ?? (c.extra.usdg?.toLowerCase() === a ? "USDC" : `${addr.slice(0, 6)}…`);
}

/** HYPE → quote amount for a native-pay buy (1:1 wrap for WHYPE, the quote's v4 route otherwise). */
async function nativeToQuote(m: TokenMarket, amountIn: bigint): Promise<bigint> {
  if (m.stock === wrappedNative(m.chainId)) return amountIn;
  if (!findPairAsset(m.chainId, m.stock)) {
    throw userError(`Paying with ${requireActiveChain(m.chainId).nativeCurrency.symbol} isn't available for this token — pay with ${symbolOf(m.chainId, m.stock)} instead.`);
  }
  return quoteNativeToAsset(m.chainId, m.stock, amountIn);
}

async function routeOut(m: TokenMarket, side: Side, pay: Pay, amountIn: bigint) {
  let stockIn: bigint | null = null;
  let legIn = amountIn;
  if (side === "buy") {
    stockIn = pay === "native" ? await nativeToQuote(m, amountIn) : amountIn;
    legIn = stockIn;
  }
  const leg = await legOut(m, side, legIn);
  return { ...leg, stockIn };
}

export async function quoteTrade(opts: {
  market: TokenMarket;
  side: Side;
  pay: Pay;
  amountIn: bigint;
  slippageBps: number;
  tick: string;
}): Promise<TradeQuote> {
  const { market: m, side, amountIn, slippageBps } = opts;
  const pay: Pay = side === "sell" ? "pair" : opts.pay; // sells always pay out the quote asset
  if (amountIn <= 0n) throw userError("Enter an amount");

  const small = amountIn / 1000n;
  const mainP = routeOut(m, side, pay, amountIn).catch((e) => {
    // Anti-snipe: in the launch second the tax + creator fee reach 100 % and the hook refuses the buy.
    if (side === "buy" && Math.floor(Date.now() / 1000) - m.launchedAt < 10) {
      throw userError("Launch protection is active for the first seconds after launch — try again in a moment.");
    }
    throw e;
  });
  const [main, ref] = await Promise.all([mainP, small > 0n ? routeOut(m, side, pay, small).catch(() => null) : Promise.resolve(null)]);

  let priceImpactBps: number | null = null;
  if (ref && ref.out > 0n && main.out > 0n) {
    const rMain = (main.out * 10n ** 18n) / amountIn;
    const rRef = (ref.out * 10n ** 18n) / small;
    if (rRef > 0n) priceImpactBps = Math.max(0, Number(10000n - (rMain * 10000n) / rRef));
  }

  const quoteSym = symbolOf(m.chainId, m.stock);
  const native = requireActiveChain(m.chainId).nativeCurrency.symbol;
  const names =
    side === "sell" ? [`$${opts.tick}`, quoteSym] : pay === "native" ? [native, quoteSym, `$${opts.tick}`] : [quoteSym, `$${opts.tick}`];

  return {
    side,
    pay,
    route: m.graduated ? "pool" : "curve",
    amountIn,
    amountOut: main.out,
    minOut: (main.out * BigInt(10000 - slippageBps)) / 10000n,
    slippageBps,
    stockIn: main.stockIn,
    fee: main.fee,
    feeBps: m.feeBps,
    tax: main.tax,
    priceImpactBps,
    path: names,
    v3FeesBps: [],
  };
}
