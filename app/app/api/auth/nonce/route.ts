import { generateNonce } from "siwe";
import { SignJWT } from "jose";
import { setNonce } from "@/lib/server/session";

export const dynamic = "force-dynamic";

// SIWE nonce, delivered TWO ways (either is enough at /api/auth/verify):
//  1. httpOnly cookie (SameSite=Lax, Secure in prod, 5 min, single-use) — first-party, same origin;
//  2. `token` in the body: the nonce HMAC-signed with SESSION_SECRET, 5-min expiry — for wallet
//     WebViews (iOS WKWebView in Bitget/Trust) that drop or delay cookies.
export async function GET() {
  const nonce = generateNonce();
  await setNonce(nonce);
  const s = process.env.SESSION_SECRET;
  const token = s && s.length >= 16
    ? await new SignJWT({ n: nonce, k: "siwe-nonce" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(s))
    : undefined;
  return Response.json({ nonce, token }, { headers: { "cache-control": "no-store" } });
}
