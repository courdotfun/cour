import { NextResponse } from "next/server";
import { loadStocks } from "@/lib/server/stocks";
import { chainIdFromRequest } from "@/lib/server/chainParam";

// Real stock prices (off-chain v3 TWAP) for the Stocks row, Top Movers and the
// Stock page. Server-side + 60s cached in loadStocks(); values come only from
// on-chain pool reads (no fabricated prices). chg24h may be null → client shows "—".
export const dynamic = "force-dynamic"; // never statically prerendered (live price)

export async function GET(req: Request) {
  // Optional ?chainId= (default: all live chains).
  const chainId = chainIdFromRequest(req, { allowAll: true });
  if (chainId === null) return NextResponse.json({ error: "bad_chain" }, { status: 400 });
  const all = await loadStocks();
  const stocks = chainId === undefined ? all : all.filter((s) => s.chainId === chainId);
  return NextResponse.json(
    { stocks },
    { headers: { "cache-control": "public, max-age=30, stale-while-revalidate=60" } },
  );
}
