import { NextResponse } from "next/server";
import { indexerJson } from "@/lib/server/indexer";
import { noteReadError } from "@/lib/server/readErrors";
import { buildTokenList, type ListToken } from "@/lib/server/tokenlist";
import { DEFAULT_CHAIN_ID, isExcludedToken, isOfficialCour } from "@/lib/chains/registry";

// /tokenlist.json — every LISTED COUR token (excluded tokens such as the E2E test token never appear), in the Uniswap
// Token Lists format, for wallets and aggregators. Source: the indexer's /tokens listing (already filtered), filtered
// again here. If the indexer cannot be read the answer is 503 — never an empty list that would look valid.
export const dynamic = "force-dynamic";

const PAGE = 500;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET() {
  const rows: ListToken[] = [];
  for (let offset = 0; offset < 10_000; offset += PAGE) {
    const page = await indexerJson<{ tokens: ListToken[] }>(`/tokens?filter=new&limit=${PAGE}&offset=${offset}&chainId=${DEFAULT_CHAIN_ID}`, { revalidate: 30 });
    if (!page || !Array.isArray(page.tokens)) {
      noteReadError("tokenlist indexer", new Error(`indexer /tokens offset ${offset} unreadable`));
      return NextResponse.json({ error: "read_failed" }, { status: 503, headers: { ...CORS, "cache-control": "no-store" } });
    }
    rows.push(...page.tokens);
    if (page.tokens.length < PAGE) break;
  }
  const { list, skipped } = buildTokenList(rows, {
    chainId: DEFAULT_CHAIN_ID,
    origin: "https://cour.fun",
    now: new Date(),
    isExcluded: isExcludedToken,
    isOfficial: isOfficialCour,
  });
  // the token-lists schema requires at least one token: no listed token yet → no list (never an invalid document)
  if (!list.tokens.length) return NextResponse.json({ error: "no_listed_tokens" }, { status: 404, headers: { ...CORS, "cache-control": "public, max-age=30" } });
  return NextResponse.json(list, {
    headers: { ...CORS, "cache-control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300", "x-cour-skipped-tokens": String(skipped) },
  });
}
