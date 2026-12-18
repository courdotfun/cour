import { describe, it, expect } from "vitest";
import { normAddr, eqAddr } from "@/lib/util/address";
import { rateLimit } from "@/lib/server/ratelimit";
import { fromRaw, toRaw, progressPct } from "@/lib/ui/format";

describe("address util", () => {
  it("normalises valid addresses to lowercase", () => {
    expect(normAddr("0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2")).toBe(
      "0xdca6d36e44e848a7c4088fb5d12ffded22ea7fa2",
    );
  });
  it("rejects junk", () => {
    expect(normAddr("0x123")).toBeNull();
    expect(normAddr("hello")).toBeNull();
    expect(normAddr(42)).toBeNull();
  });
  it("eqAddr is case-insensitive", () => {
    expect(eqAddr("0xABC0000000000000000000000000000000000000", "0xabc0000000000000000000000000000000000000")).toBe(true);
    expect(eqAddr(null, "0x0")).toBe(false);
  });
});

describe("rate limit", () => {
  it("allows up to the limit then blocks", () => {
    const key = "test:" + Math.random();
    expect(rateLimit(key, 3, 1000).ok).toBe(true);
    expect(rateLimit(key, 3, 1000).ok).toBe(true);
    expect(rateLimit(key, 3, 1000).ok).toBe(true);
    const over = rateLimit(key, 3, 1000);
    expect(over.ok).toBe(false);
    expect(over.retryAfter).toBeGreaterThan(0);
  });
});

describe("format helpers", () => {
  it("fromRaw / toRaw round-trip", () => {
    expect(fromRaw(1_000000000000000000n, 18)).toBe(1);
    expect(toRaw("1.5", 18)).toBe(1_500000000000000000n);
  });
  it("progressPct clamps bps", () => {
    expect(progressPct(10000)).toBe(100);
    expect(progressPct(0)).toBe(0);
  });
});
