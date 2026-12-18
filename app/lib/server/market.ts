import "server-only";
import { indexerJson } from "./indexer";
import { serverClientFor } from "./chain";
import factoryAbiJson from "@/lib/chain/abi/COURFactory.json";
import { mapToken, type UiToken } from "@/lib/live/map";
import { loadStocks, type StockPrice } from "@/lib/server/stocks";
import type { TokenRow, UserStats } from "@/lib/data/types";
import type { Abi, Hex } from "viem";
import { DEFAULT_CHAIN_ID, isExcludedToken, requireActiveChain } from "@/lib/chains/registry";

const factoryAbi = factoryAbiJson as Abi;

// Live launch state, read from the contract (never hardcoded): public launches are open only while
// Factory.launchesPaused() is false (the owner opens them). Defaults to `true` (closed) on any RPC error.
async function launchesPausedOnChain(): Promise<boolean> {
  try {
    return (await serverClientFor(DEFAULT_CHAIN_ID).readContract({
      address: requireActiveChain(DEFAULT_CHAIN_ID).contracts.factory,
      abi: factoryAbi,
      functionName: "launchesPaused",
    })) as boolean;
  } catch {
    return true;
  }
}

type TokensResp = { tokens: TokenRow[] };
type TopResp = { users: UserStats[]; window?: string };
type StatsResp = { totalTokens: number };

/** Display names users set in Edit profile (app DB), for the given addresses. */
async function profileNames(addrs: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!addrs.length) return out;
  try {
    const { getDb, dbConfigured, schema } = await import("@/db/client");
    if (!dbConfigured()) return out;
    const { inArray, and, eq } = await import("drizzle-orm");
    const rows = await getDb()
      .select({ address: schema.profiles.address, name: schema.profiles.name })
      .from(schema.profiles)
      .where(and(eq(schema.profiles.chainId, DEFAULT_CHAIN_ID), inArray(schema.profiles.address, addrs.map((a) => a.toLowerCase()))));
    for (const r of rows) if (r.name) out.set(r.address, r.name);
  } catch {
    /* names are optional */
  }
  return out;
}

// last good answer per list: a failed / slow indexer read never empties the market (no flicker)
const lastGood = new Map<string, TokensResp>();
async function rowFor(filter: string, limit = 12): Promise<UiToken[]> {
  const key = `${filter}:${limit}`;
  let data = await indexerJson<TokensResp>(`/tokens?filter=${filter}&limit=${limit}`);
  if (data?.tokens) lastGood.set(key, data);
  else {
    data = await indexerJson<TokensResp>(`/tokens?filter=${filter}&limit=${limit}`); // one retry
    if (data?.tokens) lastGood.set(key, data); else data = lastGood.get(key) ?? null;
  }
  // logo = our image proxy (metadata → image, permanent CDN cache): never lost on refresh
  // trending24h: only rows the indexer actually ranked by 24h trades (an older indexer ignores the
  // filter and returns every token — never show those as Trending)
  // listings never show excluded tokens (the indexer filters them too — this is a second guard)
  return (data?.tokens ?? []).filter((t) => !isExcludedToken(t.address)).filter((t) => filter !== "trending24h" || Number((t as { trades24h?: number }).trades24h) > 0).map((t) => mapToken(t, { logo: (t as { metadataURI?: string | null }).metadataURI ? `/api/token-image/${String(t.address).toLowerCase()}` : null }));
}

export type MarketData = {
  trending: UiToken[];
  fresh: UiToken[];
  graduated: UiToken[];
  /** About to graduate: not graduated, progress >= 50%, highest first */
  graduating: UiToken[];
  /** every launched token, largest market cap first */
  mcap: UiToken[];
  topUsers: (UserStats & { name?: string | null })[];
  /** what the indexer actually ranked by: rolling 24h volume, or lifetime (older indexer) */
  topWindow: "24h" | "all";
  totalTokens: number;
  /** Factory.launchesPaused(): public launches are closed while true */
  launchesPaused: boolean;
  stocks: StockPrice[]; // real v3-priced stocks (empty in FIXTURE mode)
};

export const FIXTURE = process.env.NEXT_PUBLIC_VISUAL_FIXTURE === "1";

export async function loadMarket(): Promise<MarketData> {
  if (FIXTURE) {
    // Visual-parity mode: serve the SAME demo tokens as design/cour-v8.html so
    // screenshots can be diffed pixel-for-pixel. NEVER enabled in production.
    const { FIXTURE_TOKENS } = await import("@/lib/fixture");
    const by = (c: string) => FIXTURE_TOKENS.filter((t) => t.cat === c);
    return {
      trending: by("trending"),
      fresh: by("new"),
      graduated: by("graduated"),
      graduating: [],
      mcap: [],
      topUsers: [],
      topWindow: "24h",
      totalTokens: FIXTURE_TOKENS.length,
      launchesPaused: false,
      stocks: [], // FIXTURE Stocks row uses static syms (StockRow falls back)
    };
  }
  // Trending = largest REAL 24h volume (≥1 trade in the last 24h; owner 12 Dec). New launch / Graduated
  // keep their own rows; a token can't be "trending" just from curve progress any more.
  // New launch = newest by launch time (owner 12 Dec: a token may be in New launch AND Trending).
  // Market cap = all tokens by market cap; Graduation = not graduated, closest to $60K first.
  const [trendRaw, freshRaw, gradRaw, gradingRaw, allRaw, top, stats, launchesPaused, stocks] = await Promise.all([
    rowFor("trending24h"),
    rowFor("new"),
    rowFor("graduated"),
    rowFor("graduating"),
    rowFor("new", 50),
    indexerJson<TopResp>("/top-users?window=24h&limit=100"),
    indexerJson<StatsResp>("/stats"),
    launchesPausedOnChain(),
    loadStocks(),
  ]);
  const trending = trendRaw.map((t) => ({ ...t, cat: "trending" as const, badge: "Trending" as const }));
  const notTrend = (t: UiToken): UiToken => (t.cat === "trending" ? { ...t, cat: "new", badge: "New" } : t);
  const fresh = freshRaw.map(notTrend), graduated = gradRaw.map(notTrend);
  // About to graduate (owner 12 Dec): NOT graduated and bonding-curve progress >= 50% (COURHook.progressBps =
  // tokens sold from the curve / curve supply), highest progress first
  const graduating = gradingRaw.map(notTrend).filter((t) => !t.graduated && (t.progressBps ?? 0) >= 5000);
  const mcap = allRaw.map(notTrend).filter((t) => (t._mc ?? 0) > 0).sort((a, b) => (b._mc ?? 0) - (a._mc ?? 0)).slice(0, 12);
  const users = (top?.users ?? []).filter((u) => u.volumeUsd > 0 || u.tradeCount > 0);
  const names = await profileNames(users.map((u) => u.address));
  return {
    trending,
    fresh,
    graduated,
    graduating,
    mcap,
    topUsers: users.map((u) => ({ ...u, name: names.get(u.address.toLowerCase()) ?? null })),
    topWindow: top?.window === "24h" ? "24h" : "all",
    totalTokens: stats?.totalTokens ?? trending.length + fresh.length + graduated.length,
    launchesPaused,
    stocks,
  };
}
