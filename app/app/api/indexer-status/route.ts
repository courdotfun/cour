import { NextResponse } from "next/server";
import { INDEXER_URL } from "@/lib/server/indexer";

// Reports how far behind the indexer's latest indexed block is (seconds), so the UI
// can honestly tell users when history/charts are delayed. Prices & trading read
// on-chain directly and are NOT affected by this lag.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetch(`${INDEXER_URL}/status`, {
      headers: { accept: "application/json" },
      next: { revalidate: 15 },
    });
    if (!res.ok) return NextResponse.json({ lagSeconds: null }, { headers: { "cache-control": "no-store" } });
    const body = (await res.json()) as Record<string, { block?: { timestamp?: number } }>;
    const chain = Object.values(body)[0];
    const ts = chain?.block?.timestamp;
    const lagSeconds = typeof ts === "number" ? Math.max(0, Math.floor(Date.now() / 1000) - ts) : null;
    return NextResponse.json({ lagSeconds }, { headers: { "cache-control": "public, max-age=15" } });
  } catch {
    return NextResponse.json({ lagSeconds: null }, { headers: { "cache-control": "no-store" } });
  }
}
