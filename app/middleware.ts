import { NextRequest, NextResponse } from "next/server";
import { isBlocked, isCrawler, ALLOW_PATHS } from "@/lib/config/regions";

// Country + subdivision from Vercel's geo (request.geo on the edge; header fallback).
// Returns null when unknown so isBlocked fails open (a deliberate legal choice — see
// regions.ts).
function geoCountry(request: NextRequest): string | null {
  const g = (request as unknown as { geo?: { country?: string } }).geo;
  return g?.country ?? request.headers.get("x-vercel-ip-country") ?? null;
}
function geoRegion(request: NextRequest): string | null {
  const g = (request as unknown as { geo?: { region?: string } }).geo;
  return g?.region ?? request.headers.get("x-vercel-ip-country-region") ?? null;
}

// Strict, nonce-based Content-Security-Policy (defense-in-depth on top of React's
// auto-escaping). A fresh nonce is minted per request; Next.js reads it from the
// request CSP header and stamps it onto its own framework/inline scripts, and the
// root layout stamps it onto our ThemeScript + oink-ava Script. Because there is NO
// 'unsafe-inline' in script-src, injected inline event handlers (onerror=…) and
// injected <script> tags cannot execute — closing the classic XSS path even if a
// string ever slipped past escaping.
export function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV !== "production";

  // Geo-block: serve /blocked to visitors from a blocked country (BLOCKED_COUNTRIES
  // in lib/config/regions.ts — placeholder blocks US per the product brief; final
  // list is a legal decision). Fails open on unknown geo. API routes and ALLOW_PATHS
  // stay reachable. NEXT_PUBLIC_DISABLE_GEOBLOCK=1 bypasses it (local/preview testing).
  const { pathname } = request.nextUrl;
  const geoDisabled = process.env.NEXT_PUBLIC_DISABLE_GEOBLOCK === "1";
  const exempt =
    pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/") ||
    ALLOW_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
  // Never geo-block search/preview crawlers (SEO + link previews must work from any DC).
  const crawler = isCrawler(request.headers.get("user-agent"));
  if (!geoDisabled && !exempt && !crawler && isBlocked(geoCountry(request), geoRegion(request))) {
    const url = request.nextUrl.clone();
    url.pathname = "/blocked";
    return NextResponse.rewrite(url);
  }

  // Local fork testing only: a loopback http RPC (anvil) must be reachable and not upgraded.
  // Production RPCs are https, so this is a no-op there.
  const rpc = process.env.NEXT_PUBLIC_RPC_URL ?? "";
  const localRpc = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(rpc) ? new URL(rpc).origin : null;
  const csp = [
    "default-src 'self'",
    // Next's inline bootstrap + our ThemeScript carry the nonce; same-origin chunks
    // and /oink-ava.js are allowed by 'self'. 'unsafe-eval' only in dev (React Refresh).
    `script-src 'self' 'nonce-${nonce}'${isDev ? " 'unsafe-eval'" : ""}`,
    // Many components use inline style={{…}} (ported verbatim from v8); 'unsafe-inline'
    // for STYLES only is standard and carries no script-execution risk. Google Fonts CSS.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    // Token/profile images come from IPFS gateways + data URIs (extracted v8 assets).
    "img-src 'self' data: blob: https:",
    // RPC (Robinhood Chain), the indexer, IPFS gateways, wallet RPCs.
    `connect-src 'self' https: wss:${localRpc ? " " + localRpc : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(isDev || localRpc ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  // Next reads the nonce from THIS request header and applies it to its scripts.
  requestHeaders.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  response.headers.set("x-frame-options", "DENY");
  return response;
}

export const config = {
  // Run on all paths except static assets and image optimizer (they need no CSP and
  // keeping them static preserves caching / TTFB).
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|v8.css|.*\\.(?:js|mjs|css|png|jpg|jpeg|gif|webp|avif|svg|ico|woff2?|ttf|json|txt|map)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
