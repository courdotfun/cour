import { NextRequest, NextResponse } from "next/server";
import { v8TokenDetail } from "@/lib/server/v8token";
import { limitOr429 } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rl = limitOr429(req, "v8token", 240, 60_000);
  if (rl) return rl;
  const address = (req.nextUrl.searchParams.get("address") ?? "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return NextResponse.json({ error: "bad_address" }, { status: 400 });
  const d = await v8TokenDetail(address);
  if (!d) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(d, { headers: { "cache-control": "public, max-age=2, s-maxage=3, stale-while-revalidate=20" } });
}
