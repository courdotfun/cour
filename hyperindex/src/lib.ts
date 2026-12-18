// Pure math helpers (no I/O) — unit-tested in test/lib.test.ts.

export const BPS = 10000n;
const Q96 = 1n << 96n;

export const INTERVALS: { label: string; size: number }[] = [
  { label: "1m", size: 60 },
  { label: "5m", size: 300 },
  { label: "1h", size: 3600 },
  { label: "1d", size: 86400 },
];

/** USD per whole asset as a float, from the 1e18-scaled value. */
export function usdFloat(priceX18: bigint | null | undefined): number | null {
  if (priceX18 === null || priceX18 === undefined) return null;
  return Number(priceX18) / 1e18;
}

/** Raw amount → float of whole tokens. */
export function toWhole(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

/**
 * Quote per WHOLE token from a v4 sqrtPriceX96 (token = 18 decimals). v4 price = currency1 / currency0 in raw
 * units: token is currency0 → raw quote per raw token; token is currency1 → raw token per raw quote (inverted).
 */
export function quotePerToken(sqrtPriceX96: bigint, tokenIsZero: boolean, quoteDecimals: number): number {
  if (sqrtPriceX96 === 0n) return 0;
  const s = Number(sqrtPriceX96) / 2 ** 96;
  const p = s * s; // currency1 per currency0, raw
  const rawQuotePerRawToken = tokenIsZero ? p : 1 / p;
  return rawQuotePerRawToken * 10 ** (18 - quoteDecimals);
}

/** SqrtPriceMath.getAmount0Delta(a, b, L, roundUp = false) for a, b in any order. */
export function amount0Delta(a: bigint, b: bigint, L: bigint): bigint {
  const [lo, hi] = a < b ? [a, b] : [b, a];
  if (lo === 0n) return 0n;
  return ((L << 96n) * (hi - lo)) / hi / lo;
}

/** SqrtPriceMath.getAmount1Delta(a, b, L, roundUp = false) for a, b in any order. */
export function amount1Delta(a: bigint, b: bigint, L: bigint): bigint {
  const d = a < b ? b - a : a - b;
  return (L * d) / Q96;
}

/** Curve progress in bps of the curve supply — mirrors COURHook.progressBps() (10000 once graduated). */
export function progressBps(
  sqrtP: bigint,
  c: { tokenIsZero: boolean; sqrtStart: bigint; curveLiquidity: bigint; curveTokens: bigint; graduated: boolean },
): number {
  if (c.graduated) return 10000;
  if (c.curveTokens === 0n) return 0;
  // tokens sold from the curve position between P_start and the current price
  const sold = c.tokenIsZero ? amount0Delta(c.sqrtStart, sqrtP, c.curveLiquidity) : amount1Delta(sqrtP, c.sqrtStart, c.curveLiquidity);
  const bps = (sold * BPS) / c.curveTokens;
  return Number(bps > BPS ? BPS : bps);
}

/**
 * Key for the quote→USD effect. Recent trades (≤15 min old → realtime) are priced per minute bucket; older
 * trades (historical backfill) share key 0 = "current price" (one RPC read instead of one per historical minute).
 */
export function usdMinuteKey(ts: number, nowSec = Math.floor(Date.now() / 1000)): number {
  return ts >= nowSec - 900 ? Math.floor(ts / 60) : 0;
}
