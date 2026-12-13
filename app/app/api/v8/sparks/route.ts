import { NextRequest, NextResponse } from "next/server";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { DEFAULT_CHAIN_ID } from "@/lib/chains/registry";
import { v4PointsUsd } from "@/lib/server/v4history";
import { spark24, fiveMinuteCloses } from "@/lib/server/spark24";

// Home card sparklines, realtime (the page polls every 5 s): 5-minute closes of every pair asset (its
// Uniswap v4 swaps) and of the COUR tokens on the page (indexer 5m candles), traded buckets only.
// ?tokens=0xa,0xb… (≤ 80). Pair lines are shared by everyone → built once per 5 s per server.
export const dynamic = "force-dynamic";

let pairsCache: { at: number; v: Record<string, number[]> } | null = null;
let pairsBusy: Promise<Record<string, number[]>> | null = null;
async function pairLines(chainId: number): Promise<Record<string, number[]>> {
  if (pairsCache && Date.now() - pairsCache.at < 5_000) return pairsCache.v;
  if (!pairsBusy) {
    pairsBusy = (async () => {
      const out: Record<string, number[]> = { ...(pairsCache?.v ?? {}) };
      const list = STOCK_REGISTRY.filter((e) => e.chainId === chainId && e.v4);
      for (let i = 0; i < list.length; i += 4) { // at most 4 pools at a time
        await Promise.all(list.slice(i, i + 4).map(async (e) => {
          try { const c = fiveMinuteCloses(await v4PointsUsd(e, STOCK_REGISTRY)); if (c.length >= 2) out[e.sym] = c; } catch { /* keep the last line */ }
        }));
      }
      pairsCache = { at: Date.now(), v: out };
      return out;
    })().finally(() => { pairsBusy = null; });
  }
  return pairsCache && Date.now() - pairsCache.at < 30_000 ? pairsCache.v : pairsBusy;
}

export async function GET(req: NextRequest) {
  const chainId = Number(req.nextUrl.searchParams.get("chainId") ?? DEFAULT_CHAIN_ID);
  const tokens = (req.nextUrl.searchParams.get("tokens") ?? "").toLowerCase().split(",").filter((a) => /^0x[0-9a-f]{40}$/.test(a)).slice(0, 80);
  const [pairs, toks] = await Promise.all([
    pairLines(chainId).catch(() => ({})),
    Promise.all(tokens.map(async (a) => [a, await spark24(a, null).catch(() => null)] as const)),
  ]);
  const t: Record<string, { h: number[]; chg: number }> = {};
  for (const [a, s] of toks) if (s) t[a] = s;
  return NextResponse.json({ pairs, tokens: t }, { headers: { "cache-control": "public, max-age=2, s-maxage=4, stale-while-revalidate=4" } });
}
