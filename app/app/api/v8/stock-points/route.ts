import { NextRequest, NextResponse } from "next/server";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { DEFAULT_CHAIN_ID } from "@/lib/chains/registry";
import { v4PointsUsd } from "@/lib/server/v4history";

// Realtime price points of a pair asset (every Uniswap v4 swap, USD) for the v9 1s…5m candles.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sym = req.nextUrl.searchParams.get("sym") ?? "";
  const chainId = Number(req.nextUrl.searchParams.get("chainId") ?? DEFAULT_CHAIN_ID);
  const e = STOCK_REGISTRY.find((x) => x.chainId === chainId && x.sym === sym);
  if (!e || !e.v4) return NextResponse.json({ sym, points: [] }, { status: 404 });
  try {
    const points = (await v4PointsUsd(e, STOCK_REGISTRY)).map((x) => ({ t: x.t, p: x.p, v: x.v }));
    return NextResponse.json({ sym, points }, { headers: { "cache-control": "public, max-age=1, s-maxage=2, stale-while-revalidate=10" } });
  } catch {
    return NextResponse.json({ sym, points: [] }, { status: 502 });
  }
}
