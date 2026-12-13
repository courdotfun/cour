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
// WalletConnect relay + verify/explorer endpoints (only external hosts the browser may reach).
const WC_CONNECT = [
  "wss://relay.walletconnect.com",
  "wss://relay.walletconnect.org",
  "https://*.walletconnect.com",
  "https://*.walletconnect.org",
  "https://*.reown.com",
].join(" ");

export function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV !== "production";

  // Geo-block: serve /blocked to visitors from a blocked country (BLOCKED_COUNTRIES
  // in lib/config/regions.ts — placeholder blocks US per the product brief; final
  // list is a legal decision). Fails open on unknown geo. API routes and ALLOW_PATHS
  // stay reachable. NEXT_PUBLIC_DISABLE_GEOBLOCK=1 bypasses it (local/preview testing).
  const { pathname } = request.nextUrl;
  // Decision K5 (2026-12-11): no country is blocked. Users attest eligibility in the risk
  // popup (components/shell/RiskGate.tsx) instead. Risk recorded in docs/RISKS.md.

  // Local http serving (fork E2E, test/e2e-wallet/serve-fork.sh sets COUR_LOCAL_HTTP=1): don't
  // upgrade same-origin http requests. Production is https, so this is a no-op there.
  const localHttp = process.env.COUR_LOCAL_HTTP === "1";

  // ---- v8 port (docs/V8_PORT_MAP.md): page paths serve design/cour-v8.html verbatim via
  // /v8doc. COUR_UI=react falls back to the old React pages (rollback switch).
  const V8_PAGE = /^\/(?:$|token\/[^/]+$|stock\/[^/]+$|create$|profile$|pools$|category$|u\/[^/]+$|user\/[^/]+$|docs$|docs\/[a-z0-9-]+$|roadmap$)/;
  const isV8Doc = pathname === "/v8doc"; // the rewrite target passes through middleware too
  if (isV8Doc || (process.env.COUR_UI !== "react" && V8_PAGE.test(pathname))) {
    // v8 uses inline <script> blocks and onclick="" handlers → 'unsafe-inline' is required on
    // THIS document (nonces can't cover inline handlers). XSS mitigation: every
    // user-controlled string is stripped server-side before v8 sees it (app/v8doc/route.ts).
    const v8csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "media-src 'self' data: blob:",
      `connect-src 'self' ${WC_CONNECT}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      ...(isDev || localHttp ? [] : ["upgrade-insecure-requests"]),
    ].join("; ");
    let res: NextResponse;
    if (isV8Doc) res = NextResponse.next();
    else {
      const url = request.nextUrl.clone();
      url.pathname = "/v8doc";
      url.search = "?p=" + encodeURIComponent(pathname);
      res = NextResponse.rewrite(url);
    }
    res.headers.set("content-security-policy", v8csp);
    res.headers.set("x-content-type-options", "nosniff");
    res.headers.set("referrer-policy", "strict-origin-when-cross-origin");
    res.headers.set("x-frame-options", "DENY");
    return res;
  }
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
    // Browser talks ONLY to our origin (RPC reads via /api/rpc, indexer via /api/ix) + WalletConnect.
    `connect-src 'self' ${WC_CONNECT}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(isDev || localHttp ? [] : ["upgrade-insecure-requests"]),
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
