import { NextRequest, NextResponse } from "next/server";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { DEFAULT_CHAIN_ID } from "@/lib/chains/registry";
import { v4HistoryUsd } from "@/lib/server/v4history";

// 7 days of hourly USD closes of a pair asset, rebuilt from its Uniswap v4 Swap logs.
// Loaded by the browser after the page renders; the CDN keeps it 10 minutes.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const sym = req.nextUrl.searchParams.get("sym") ?? "";
  const chainId = Number(req.nextUrl.searchParams.get("chainId") ?? DEFAULT_CHAIN_ID);
  const e = STOCK_REGISTRY.find((x) => x.chainId === chainId && x.sym === sym);
  if (!e || !e.v4) return NextResponse.json({ sym, hist: [] }, { status: 404 });
  const hist = await v4HistoryUsd(e, STOCK_REGISTRY);
  const h = hist.length >= 25 ? hist : [];
  const chg24h = h.length && h[h.length - 25] > 0 ? ((h[h.length - 1] - h[h.length - 25]) / h[h.length - 25]) * 100 : null;
  return NextResponse.json({ sym, hist, chg24h }, { headers: { "cache-control": hist.length ? "public, s-maxage=600, stale-while-revalidate=3600" : "no-store" } });
}
