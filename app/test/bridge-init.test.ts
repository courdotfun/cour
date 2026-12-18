// Regression (go-live 19 Dec 2026): a top-level `B.x = …` placed before `var B = window.__V8BRIDGE__` throws at load
// (hoisted var is undefined) and aborts the whole bridge — every page then fails (secList, STOCK_PX, …).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("bridge.js init order", () => {
  it("B is assigned before any top-level B.x = … statement", () => {
    const lines = readFileSync("public/v8/bridge.js", "utf8").split(/\r?\n/);
    const decl = lines.findIndex((l) => /^\s{2}var B = window\.__V8BRIDGE__;/.test(l));
    expect(decl).toBeGreaterThan(0);
    const early = lines.slice(0, decl).map((l, i) => [i + 1, l] as const).filter(([, l]) => /^\s{2}B\.[A-Za-z_$]+\s*=/.test(l));
    expect(early).toEqual([]);
  });
});
