import { describe, it, expect, beforeAll } from "vitest";

describe("SIWE nonce anti-replay (lib/server/nonces.ts, in-memory path)", () => {
  beforeAll(() => { delete process.env.APP_DATABASE_URL; });
  it("a nonce is accepted once, then refused as a replay", async () => {
    const { consumeNonce } = await import("@/lib/server/nonces");
    const n = "n" + Math.random().toString(36).slice(2);
    expect(await consumeNonce(n)).toBe("ok");
    expect(await consumeNonce(n)).toBe("replay");
    expect(await consumeNonce(n + "x")).toBe("ok");
  });
});
