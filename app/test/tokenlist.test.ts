import { describe, expect, it } from "vitest";
import { buildTokenList } from "../lib/server/tokenlist";

const CTEST = "0x46eee12d9a6054a39bc8d32eb17ec1d8d2ca3912";
const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";
const opts = (official: string | null = null) => ({
  chainId: 99901,
  origin: "https://cour.fun",
  now: new Date("2026-12-19T00:00:00Z"),
  isExcluded: (a: string) => a === CTEST,
  isOfficial: (a: string) => a === official,
});

describe("token list", () => {
  it("lists valid tokens in the token-lists shape, checksummed, sorted, with logos", () => {
    const { list, skipped } = buildTokenList([{ address: B, name: "Bee Token", symbol: "BEE" }, { address: A, name: "Ant", symbol: "ANT" }], opts());
    expect(skipped).toBe(0);
    expect(list.name).toBe("COUR");
    expect(list.version).toEqual({ major: 1, minor: 2, patch: 0 });
    expect(list.tokens.map((t) => t.symbol)).toEqual(["ANT", "BEE"]);
    expect(list.tokens[0]).toMatchObject({ chainId: 99901, decimals: 18, logoURI: `https://cour.fun/api/token-image/${A}` });
    expect(list.tokens[0].address).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });

  it("never lists excluded tokens (CTEST) and drops duplicates", () => {
    const { list } = buildTokenList([{ address: CTEST, name: "COUR E2E Test", symbol: "CTEST" }, { address: A, name: "Ant", symbol: "ANT" }, { address: A, name: "Ant", symbol: "ANT" }], opts());
    expect(list.tokens.map((t) => t.address.toLowerCase())).toEqual([A]);
  });

  it("leaves out (never rewrites) names / symbols that break the schema patterns", () => {
    const { list, skipped } = buildTokenList(
      [
        { address: A, name: "x".repeat(61), symbol: "OK" },
        { address: B, name: "Fine", symbol: "HAS SPACE" },
        { address: "0x3333333333333333333333333333333333333333", name: "", symbol: "X" },
        { address: "0x4444444444444444444444444444444444444444", name: "Good One", symbol: "GOOD" },
      ],
      opts(),
    );
    expect(skipped).toBe(3);
    expect(list.tokens.map((t) => t.symbol)).toEqual(["GOOD"]);
  });

  it("tags only the official $COUR", () => {
    const { list } = buildTokenList([{ address: A, name: "COUR", symbol: "COUR" }, { address: B, name: "Bee", symbol: "BEE" }], opts(A));
    expect(list.tokens.find((t) => t.symbol === "COUR")?.tags).toEqual(["official"]);
    expect(list.tokens.find((t) => t.symbol === "BEE")?.tags).toBeUndefined();
  });
});

// Validation against the official schema (test/fixtures/tokenlist.schema.json = @uniswap/token-lists 1.0.0-beta.34,
// MIT). Ajv 6 is already in the dependency tree (not hoisted under pnpm) — loaded from the store path.
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import schema from "./fixtures/tokenlist.schema.json";

describe("token list — official schema", () => {
  const store = join(__dirname, "..", "node_modules", ".pnpm");
  const dir = readdirSync(store).find((d) => /^ajv@6\./.test(d));
  const Ajv = dir ? createRequire(import.meta.url)(join(store, dir, "node_modules", "ajv")) : null;

  it.skipIf(!Ajv)("a built list validates", () => {
    const ajv = new Ajv({ allErrors: true, format: "full" });
    const validate = ajv.compile(schema);
    const { list } = buildTokenList(
      [
        { address: A, name: "Ant Token 🐜", symbol: "ANT" },
        { address: B, name: "COUR", symbol: "COUR" },
      ],
      opts(B),
    );
    const ok = validate(list);
    if (validate.errors) console.log(JSON.stringify(validate.errors, null, 1));
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it.skipIf(!Ajv)("an empty list is NOT valid (why the route answers 404 until a token is listed)", () => {
    const ajv = new Ajv({ allErrors: true, format: "full" });
    const { list } = buildTokenList([], opts());
    expect(ajv.validate(schema, list)).toBe(false);
  });
});

describe("token list — official $COUR", () => {
  it("the official $COUR alone makes a valid, non-empty list with the official tag", () => {
    const { list } = buildTokenList([{ address: A, name: "COUR", symbol: "COUR" }], opts(A));
    expect(list.tokens).toHaveLength(1);
    expect(list.tokens[0].tags).toEqual(["official"]);
  });
});
