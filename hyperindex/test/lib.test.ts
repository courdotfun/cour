// Pure-math tests of src/lib.ts (node --test, native type stripping). The on-chain cross-check against the deployed
// COURHook is scripts/check-math-onchain.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { amount0Delta, amount1Delta, progressBps, quotePerToken, usdMinuteKey } from "../src/lib.ts";

const Q96 = 1n << 96n;

test("price 1:1 at sqrtP = 2^96 for equal decimals, both token orders", () => {
  assert.equal(quotePerToken(Q96, true, 18), 1);
  assert.equal(quotePerToken(Q96, false, 18), 1);
});

test("price scales with quote decimals (6-dec quote: raw 1e-12 per raw token = 1 whole per whole)", () => {
  const sqrt = BigInt(Math.round(Math.sqrt(1e-12) * 2 ** 96)); // raw quote/raw token = 1e-12, token is currency0
  assert.ok(Math.abs(quotePerToken(sqrt, true, 6) - 1) < 1e-9);
});

test("token as currency1 inverts the pool price", () => {
  const sqrt4 = 2n * Q96; // currency1/currency0 = 4
  assert.equal(quotePerToken(sqrt4, true, 18), 4);
  assert.equal(quotePerToken(sqrt4, false, 18), 0.25);
});

test("amount deltas are symmetric in argument order and zero on equal prices", () => {
  const a = Q96, b = 2n * Q96, L = 10n ** 24n;
  assert.equal(amount0Delta(a, b, L), amount0Delta(b, a, L));
  assert.equal(amount1Delta(a, b, L), amount1Delta(b, a, L));
  assert.equal(amount0Delta(a, a, L), 0n);
  assert.equal(amount1Delta(a, a, L), L * 0n);
  assert.equal(amount1Delta(a, b, L), L); // L * (2-1)
  assert.equal(amount0Delta(a, b, L), L / 2n); // L * (1/1 - 1/2)
});

test("progress: 0 at start, capped at 10000, 10000 once graduated", () => {
  const c = { tokenIsZero: false, sqrtStart: 2n * Q96, curveLiquidity: 10n ** 24n, curveTokens: 10n ** 24n, graduated: false };
  assert.equal(progressBps(c.sqrtStart, c), 0);
  assert.equal(progressBps(Q96, c), 10000); // sold = L*(2-1) = curveTokens → 100 %
  assert.equal(progressBps(Q96 / 2n, c), 10000); // beyond → capped
  assert.equal(progressBps(c.sqrtStart, { ...c, graduated: true }), 10000);
  assert.equal(progressBps(Q96, { ...c, curveTokens: 0n }), 0);
});

test("usd minute key: recent trades per minute, backfill shares key 0", () => {
  const now = 1_800_000_000;
  assert.equal(usdMinuteKey(now - 60, now), Math.floor((now - 60) / 60));
  assert.equal(usdMinuteKey(now - 3600, now), 0);
});
