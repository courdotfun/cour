/**
 * Suggested start market cap, in the pair asset, for a pair WITHOUT a USD price on COUR: the contract's USD start
 * ($4,000 = Constants.START_MC_USD / Factory.startMcUsd, read on-chain 19 Dec 2026) divided by the asset's market
 * price (spot of its on-chain pool, /api/stocks). Only a prefill — labelled "estimated from market price"; the
 * creator can change it, and the contract uses exactly what is sent. null when there is no usable market price.
 * Mirrored in public/v8/bridge.js (B.startMcEstimate) — keep both identical (test/start-mc-estimate.test.ts).
 */
export const START_MC_USD = 4000;

export function estimateStartMc(priceUsd: number | null | undefined, targetUsd: number = START_MC_USD): string | null {
  if (typeof priceUsd !== "number" || !isFinite(priceUsd) || priceUsd <= 0) return null;
  const v = targetUsd / priceUsd;
  if (!isFinite(v) || v <= 0) return null;
  // 4 significant digits, plain decimal (no exponent), trailing zeros trimmed
  const digits = Math.max(0, 3 - Math.floor(Math.log10(v)));
  return v.toFixed(Math.min(digits, 12)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}
