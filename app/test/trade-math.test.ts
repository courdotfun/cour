import { describe, expect, it } from "vitest";
import { buyCharges, launchTaxBps } from "../lib/features/quote";
import { encodeSingleSwap } from "../lib/features/permit2";

// Reference values: src/libraries/LaunchTax.sol taxBps = 9900·(5−dt)^6/15625 (integer division) and
// COURHook.beforeSwap: fee = mulDivUp(gross, feeBps, 1e4), tax = ceil(gross·taxBps/1e4).
describe("anti-snipe tax (LaunchTax.sol)", () => {
  it("matches the contract table", () => {
    const L = 1_000_000;
    expect(launchTaxBps(L, L)).toBe(9900n); // same second
    expect(launchTaxBps(L, L - 3)).toBe(9900n); // clock skew → maximum
    expect(launchTaxBps(L, L + 1)).toBe((9900n * 4096n) / 15625n); // 2595
    expect(launchTaxBps(L, L + 1)).toBe(2595n);
    expect(launchTaxBps(L, L + 2)).toBe(461n); // 9900·729/15625 = 461.89 → 461 (integer division)
    expect(launchTaxBps(L, L + 3)).toBe(40n); // 9900·64/15625
    expect(launchTaxBps(L, L + 4)).toBe(0n); // 9900·1/15625 = 0.63 → 0
    expect(launchTaxBps(L, L + 5)).toBe(0n);
    expect(launchTaxBps(L, L + 3600)).toBe(0n);
  });

  it("fee and tax round up (against the buyer), like the hook", () => {
    const m = { feeBps: 300, launchedAt: 1_000_000 };
    expect(buyCharges(m, 5_000_000_000_000_000n, 1_000_100)).toEqual({ fee: 150_000_000_000_000n, tax: 0n }); // mainnet CTEST buy
    expect(buyCharges(m, 1n, 1_000_100)).toEqual({ fee: 1n, tax: 0n }); // ceil
    const t1 = buyCharges(m, 10_000n, 1_000_001);
    expect(t1.tax).toBe(2595n);
    expect(t1.fee).toBe(300n);
  });
});

describe("Universal Router calldata", () => {
  it("is a V4_SWAP execute with the three single-swap actions", () => {
    const data = encodeSingleSwap({
      key: {
        currency0: "0x46eee12d9a6054a39bc8d32eb17ec1d8d2ca3912",
        currency1: "0xba876237b0f021a6c6d852d6c26e107997cc5e81",
        fee: 0,
        tickSpacing: 60,
        hooks: "0x4a8bfc5df054ffd262bd4b0a07d202f7638be8ec",
      },
      zeroForOne: false,
      amountIn: 10n ** 18n,
      minOut: 1n,
      deadline: 2n ** 40n,
    });
    expect(data.slice(0, 10)).toBe("0x3593564c"); // execute(bytes,bytes[],uint256)
    expect(data).toContain("060c0f"); // SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL
  });
});
