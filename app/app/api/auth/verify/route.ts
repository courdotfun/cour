import { SiweMessage } from "siwe";
import { z } from "zod";
import { takeNonce, createSession } from "@/lib/server/session";
import { limitOr429 } from "@/lib/server/ratelimit";
import { getChain } from "@/lib/chains/registry";

export const dynamic = "force-dynamic";

const Body = z.object({ message: z.string().max(4000), signature: z.string().max(500) });

export async function POST(req: Request) {
  const rl = limitOr429(req, "auth", 20, 60_000);
  if (rl) return rl;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });

  const expectedNonce = await takeNonce();
  if (!expectedNonce) return Response.json({ error: "nonce_expired" }, { status: 401 });

  try {
    const msg = new SiweMessage(parsed.data.message);
    const res = await msg.verify({ signature: parsed.data.signature, nonce: expectedNonce });
    if (!res.success) return Response.json({ error: "verify_failed" }, { status: 401 });
    // The approval is bound to the network the user signed on; only networks COUR knows
    // (registry). On-chain actions are still gated to LIVE chains by lib/chain/guard.ts.
    if (!getChain(msg.chainId)) return Response.json({ error: "wrong_chain" }, { status: 401 });
    // Freshness: issued within the last 10 minutes (the nonce is single-use as well).
    const issued = msg.issuedAt ? Date.parse(msg.issuedAt) : NaN;
    if (!(Math.abs(Date.now() - issued) < 600_000)) return Response.json({ error: "stale" }, { status: 401 });
    // Domain binding: the message must be for this host (anti-phishing replay).
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (host && msg.domain !== host) return Response.json({ error: "wrong_domain" }, { status: 401 });
    await createSession(msg.address, msg.chainId);
    return Response.json({ ok: true, address: msg.address.toLowerCase(), chainId: msg.chainId });
  } catch {
    return Response.json({ error: "verify_failed" }, { status: 401 });
  }
}
