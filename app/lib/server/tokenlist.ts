// COUR token list in the Uniswap Token Lists format (https://tokenlists.org, schema v1 rules). Pure builder — the
// route (app/tokenlist.json/route.ts) feeds it the listed tokens from the indexer. Names / symbols are set by whoever
// launches a token, so a token whose name or symbol does not match the schema patterns is LEFT OUT (never rewritten:
// a changed name would be a different token); the route reports how many were left out.
import { getAddress } from "viem";

export interface ListToken {
  address: string;
  name: string | null;
  symbol: string | null;
}

export interface TokenList {
  name: string;
  timestamp: string;
  version: { major: number; minor: number; patch: number };
  keywords: string[];
  logoURI: string;
  tags: Record<string, { name: string; description: string }>;
  tokens: { chainId: number; address: string; name: string; symbol: string; decimals: number; logoURI: string; tags?: string[] }[];
}

// patterns of the official token-lists JSON schema (https://uniswap.org/tokenlist.schema.json, @uniswap/token-lists
// 1.0.0-beta.34): name ≤ 60 chars matching ^[ \S+]+$, symbol ≤ 20 chars matching ^\S+$, 1 ≤ tokens ≤ 10,000
const NAME_RE = /^[ \S+]+$/;
const SYMBOL_RE = /^\S+$/;
const MAX_TOKENS = 10_000;

export function buildTokenList(
  rows: ListToken[],
  opts: { chainId: number; origin: string; now: Date; isExcluded: (a: string) => boolean; isOfficial: (a: string) => boolean },
): { list: TokenList; skipped: number } {
  const seen = new Set<string>();
  let skipped = 0;
  const tokens: TokenList["tokens"] = [];
  for (const r of rows) {
    const a = String(r.address || "").toLowerCase();
    if (!/^0x[0-9a-f]{40}$/.test(a) || seen.has(a) || opts.isExcluded(a)) continue;
    seen.add(a);
    const name = (r.name ?? "").trim(), symbol = (r.symbol ?? "").trim();
    if (!name || name.length > 60 || !NAME_RE.test(name) || !symbol || symbol.length > 20 || !SYMBOL_RE.test(symbol)) {
      skipped++;
      continue;
    }
    const t: TokenList["tokens"][number] = {
      chainId: opts.chainId,
      address: getAddress(a),
      name,
      symbol,
      decimals: 18,
      logoURI: `${opts.origin}/api/token-image/${a}`,
    };
    if (opts.isOfficial(a)) t.tags = ["official"];
    tokens.push(t);
    if (tokens.length >= MAX_TOKENS) break;
  }
  tokens.sort((x, y) => x.address.localeCompare(y.address));
  return {
    skipped,
    list: {
      name: "COUR",
      timestamp: opts.now.toISOString(),
      // tokens are only ever added (an excluded token is never listed) → minor = token count
      version: { major: 1, minor: tokens.length, patch: 0 },
      keywords: ["cour", "elysium", "launchpad"],
      logoURI: `${opts.origin}/icon-512.png`,
      tags: { official: { name: "Official", description: "The official COUR token" } },
      tokens,
    },
  };
}
