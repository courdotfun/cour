// Start-MC prefill for pairs without a USD price on COUR: ≈ $4,000 at the market price, editable.
// The React form uses lib/util/startMcEstimate.ts; the live v8 page uses the copy in public/v8/bridge.js — both checked.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { estimateStartMc } from "@/lib/util/startMcEstimate";

const src = readFileSync("public/v8/bridge.js", "utf8");
const m = /B\.startMcEstimate = (function \(priceUsd\) \{[\s\S]*?\n {2}\});/.exec(src);
const bridgeEst = new Function(`return ${m![1].replace(/\}\);?$/, "}")}`)() as (p: unknown) => string | null;

describe("start market cap estimate", () => {
  it("$4,000 / market price, 4 significant digits", () => {
    expect(estimateStartMc(1)).toBe("4000");
    expect(estimateStartMc(24.53)).toBe("163.1"); // 163.065…
    expect(estimateStartMc(450)).toBe("8.889");
    expect(estimateStartMc(0.1679)).toBe("23824"); // 23,823.7 → 4 sig digits on the integer part keeps it whole
    expect(estimateStartMc(150000)).toBe("0.02667");
  });
  it("no usable price → null (the creator sets it)", () => {
    for (const p of [null, undefined, 0, -1, NaN, Infinity]) expect(estimateStartMc(p as number)).toBeNull();
  });
  it("the live v8 copy (bridge.js) gives the same results", () => {
    expect(m).not.toBeNull();
    for (const p of [1, 24.53, 450, 0.1679, 150000, 3.3, 0, null]) expect(bridgeEst(p)).toBe(estimateStartMc(p as number));
  });
});
