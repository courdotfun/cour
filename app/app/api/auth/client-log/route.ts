import { limitOr429 } from "@/lib/server/ratelimit";

export const dynamic = "force-dynamic";

// Connect / approval-signature failures reported by the browser (public/v8/bridge.js), so a
// failure on a phone wallet shows up in the Vercel logs. No addresses, no signatures.
export async function POST(req: Request) {
  const rl = limitOr429(req, "client-log", 20, 60_000);
  if (rl) return rl;
  const j = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const s = (v: unknown, n: number) => String(v ?? "").replace(/0x[0-9a-fA-F]{40}/g, "0x…").replace(/[\r\n]+/g, " ").slice(0, n);
  if (j) console.warn("[auth] client failure", JSON.stringify({ what: s(j.what, 40), step: s(j.step, 20), code: s(j.code, 12), msg: s(j.msg, 300), wallet: s(j.wallet, 120), ua: s(j.ua, 200) }));
  return new Response(null, { status: 204 });
}
