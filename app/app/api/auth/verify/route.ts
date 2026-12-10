import { SiweMessage } from "siwe";
import { z } from "zod";
import { takeNonce, createSession } from "@/lib/server/session";
import { limitOr429 } from "@/lib/server/ratelimit";
import { isActiveChainId } from "@/lib/chains/registry";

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
    // The session is bound to the network the user signed on; only live COUR chains.
    if (!isActiveChainId(msg.chainId)) return Response.json({ error: "wrong_chain" }, { status: 401 });
    // Domain binding: the message must be for this host (anti-phishing replay).
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    if (host && msg.domain !== host) return Response.json({ error: "wrong_domain" }, { status: 401 });
    await createSession(msg.address, msg.chainId);
    return Response.json({ ok: true, address: msg.address.toLowerCase(), chainId: msg.chainId });
  } catch {
    return Response.json({ error: "verify_failed" }, { status: 401 });
  }
}
