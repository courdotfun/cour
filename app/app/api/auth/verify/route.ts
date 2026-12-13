import { SiweMessage } from "siwe";
import { z } from "zod";
import { jwtVerify } from "jose";
import { takeNonce, createSession } from "@/lib/server/session";
import { limitOr429 } from "@/lib/server/ratelimit";
import { getChain } from "@/lib/chains/registry";
import { consumeNonce } from "@/lib/server/nonces";

export const dynamic = "force-dynamic";

const Body = z.object({ message: z.string().max(4000), signature: z.string().max(500), token: z.string().max(1000).optional() });

/** Hosts that may ask for a SIWE approval: cour.fun, www, preview.cour.fun and this project's
 *  own Vercel URLs (team cour1, project cour-app). Loopback only for local E2E builds. */
function allowedHost(host: string): boolean {
  return (
    /^(www\.|preview\.)?cour\.fun$/.test(host) ||
    /^cour-[a-z0-9]+-cour1\.vercel\.app$/.test(host) || // per-deployment URLs
    /^cour-app(-[a-z0-9-]+)?(-cour1)?\.vercel\.app$/.test(host) || // cour-app-beta, cour-app-git-<branch>-cour1
    (process.env.COUR_LOCAL_HTTP === "1" && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))
  );
}

// nonces accepted through the body token (cookie-less WebViews). Single use is enforced for
// BOTH paths after the signature checks out: consumeNonce() (Postgres app.used_nonces).
async function nonceFromToken(token: string | undefined): Promise<string | null> {
  const s = process.env.SESSION_SECRET;
  if (!token || !s || s.length < 16) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(s)); // checks exp (5 min)
    if (payload.k !== "siwe-nonce" || typeof payload.n !== "string") return null;
    return payload.n;
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  const rl = limitOr429(req, "auth", 20, 60_000);
  if (rl) return rl;

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });

  // the host the page was served from (Vercel sets x-forwarded-host); must be ours
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  if (!allowedHost(host)) {
    console.warn("[auth] verify: host not allowed", host);
    return Response.json({ error: "wrong_domain" }, { status: 401 });
  }

  // cookie (primary, single-use) or the signed body token (cookie-less wallet WebViews)
  const cookieNonce = await takeNonce();
  const tokenNonce = cookieNonce ? null : await nonceFromToken(parsed.data.token);
  const expectedNonce = cookieNonce ?? tokenNonce;
  if (!expectedNonce) {
    console.warn("[auth] verify: no nonce (cookie missing, token", parsed.data.token ? "invalid/expired/used)" : "absent)");
    return Response.json({ error: "nonce_expired" }, { status: 401 });
  }

  try {
    const msg = new SiweMessage(parsed.data.message);
    // domain + uri = the same host that served the page and this request (anti-phishing replay)
    let uriHost = "";
    try { uriHost = new URL(msg.uri).host; } catch {}
    if (msg.domain !== host || uriHost !== host) {
      console.warn("[auth] verify: domain mismatch", { domain: msg.domain, uriHost, host });
      return Response.json({ error: "wrong_domain" }, { status: 401 });
    }
    // only networks COUR knows (registry); on-chain actions are still gated by lib/chain/guard.ts
    if (!getChain(msg.chainId)) return Response.json({ error: "wrong_chain" }, { status: 401 });
    // freshness: issued within the last 10 minutes
    const issued = msg.issuedAt ? Date.parse(msg.issuedAt) : NaN;
    if (!(Math.abs(Date.now() - issued) < 600_000)) return Response.json({ error: "stale" }, { status: 401 });
    const res = await msg.verify({ signature: parsed.data.signature, nonce: expectedNonce });
    if (!res.success) {
      console.warn("[auth] verify: signature check failed", res.error?.type);
      return Response.json({ error: "verify_failed" }, { status: 401 });
    }
    // anti-replay: the nonce is spent now; a second verify with it (replayed token, or replayed
    // cookie + signature) is refused even on another serverless instance
    const used = await consumeNonce(expectedNonce);
    if (used !== "ok") {
      console.warn("[auth] verify: nonce", used === "replay" ? "already used (replay)" : "store unavailable");
      return Response.json({ error: used === "replay" ? "nonce_used" : "try_again" }, { status: used === "replay" ? 401 : 503 });
    }
    await createSession(msg.address, msg.chainId);
    console.info("[auth] verify ok", { chainId: msg.chainId, via: cookieNonce ? "cookie" : "token" });
    return Response.json({ ok: true, address: msg.address.toLowerCase(), chainId: msg.chainId });
  } catch (e) {
    console.warn("[auth] verify: exception", String((e as { type?: string })?.type ?? (e as Error)?.message ?? e).slice(0, 160));
    return Response.json({ error: "verify_failed" }, { status: 401 });
  }
}
