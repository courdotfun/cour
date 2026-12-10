// Pure math helpers — ported verbatim from indexer/src/lib.ts (Ponder) so prices,
// candles and progress are bit-for-bit comparable between the two indexers.

export const WAD = 10n ** 18n;
export const BPS = 10000n;

export const INTERVALS: { label: string; size: number }[] = [
  { label: "1m", size: 60 },
  { label: "5m", size: 300 },
  { label: "1h", size: 3600 },
  { label: "1d", size: 86400 },
];

/** USD per whole stock token as a float, from the 1e18-scaled value. */
export function stockUsdFloat(priceX18: bigint | null | undefined): number | null {
  if (priceX18 === null || priceX18 === undefined) return null;
  return Number(priceX18) / 1e18;
}

/** whole = (vS/10^sdec) / (vT/10^18) = (priceX18/1e18) * 10^(18 - sdec). Token is 18 dec. */
export function priceStockWhole(priceX18: bigint, stockDecimals: number): number {
  return (Number(priceX18) / 1e18) * 10 ** (18 - stockDecimals);
}

/** priceX18 = vS * 1e18 / vT (matches CurveMath.priceX18). */
export function priceX18FromReserves(vS: bigint, vT: bigint): bigint {
  if (vT === 0n) return 0n;
  return (vS * WAD) / vT;
}

/** Raw amount → float of whole tokens. */
export function toWhole(raw: bigint, decimals: number): number {
  return Number(raw) / 10 ** decimals;
}

/** Bonding-curve progress (mirrors COURCurve.progressBps()). */
export function progressBps(vT0: bigint, vTStop: bigint, vT: bigint): number {
  const soldAtStop = vT0 - vTStop;
  if (soldAtStop <= 0n) return 0;
  let bps = ((vT0 - vT) * BPS) / soldAtStop;
  if (bps > BPS) bps = BPS;
  if (bps < 0n) bps = 0n;
  return Number(bps);
}

/**
 * Key for the stockUsd effect. Recent trades (≤15 min old → realtime) are priced per
 * minute bucket; older trades (historical backfill) share key 0 = "current price", which
 * mirrors Ponder's backfill behaviour and avoids one RPC read per historical minute.
 */
export function usdMinuteKey(ts: number, nowSec = Math.floor(Date.now() / 1000)): number {
  return ts >= nowSec - 900 ? Math.floor(ts / 60) : 0;
}
