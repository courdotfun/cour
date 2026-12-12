import { NextRequest, NextResponse } from "next/server";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { DEFAULT_CHAIN_ID } from "@/lib/chains/registry";
import { v4PointsUsd } from "@/lib/server/v4history";

// Recent trades of a pair asset (crypto or stock token): the latest Swap events of its Uniswap v4
// pool — the same swaps the realtime chart is built from. Newest first, USD price per swap.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sym = req.nextUrl.searchParams.get("sym") ?? "";
  const chainId = Number(req.nextUrl.searchParams.get("chainId") ?? DEFAULT_CHAIN_ID);
  const e = STOCK_REGISTRY.find((x) => x.chainId === chainId && x.sym === sym);
  if (!e || !e.v4) return NextResponse.json({ sym, trades: [] }, { status: 404 });
  try {
    const pts = await v4PointsUsd(e, STOCK_REGISTRY);
    const trades = pts.filter((x) => x.q != null && x.q !== 0).slice(-30).reverse()
      .map((x) => ({ ts: x.t, side: (x.q as number) > 0 ? "buy" : "sell", amount: Math.abs(x.q as number), priceUsd: x.p, valueUsd: x.v, tx: x.h ?? null }));
    return NextResponse.json({ sym, trades }, { headers: { "cache-control": "public, max-age=2, s-maxage=3, stale-while-revalidate=15" } });
  } catch {
    return NextResponse.json({ sym, trades: [] }, { status: 502 });
  }
}
