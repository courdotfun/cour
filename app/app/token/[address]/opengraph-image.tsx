import { ImageResponse } from "next/og";
import { headers } from "next/headers";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadToken } from "@/lib/server/token";
import { findPairAsset } from "@/lib/chains/registry";
import { normAddr } from "@/lib/util/address";
import { OG_IMAGE_PATH, pairLabel } from "@/lib/seo/og";
import { STOCK_LOGOS } from "@/lib/stocks";

// Link-preview card for /token/<address> (X / Telegram / Discord). Same look as public/og/cour-og-v2.png:
// #05110f with a dot grid, Instrument Serif for name/ticker, JetBrains Mono for small labels, the
// pair logo in a round chip, a small Oink bottom-right. Real data (indexer → on-chain fallback via
// loadToken), cached 60 s. Any failure → the static cour-og-v2.png, so a preview never breaks.
export const runtime = "nodejs";
export const revalidate = 60;
export const alt = "COUR token";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const asset = (f: string) => readFile(join(process.cwd(), "assets/og", f));
let fonts: Promise<[Buffer, Buffer, Buffer]> | null = null;
let oink: Promise<string> | null = null;
const cache = new Map<string, { at: number; v: Card | null }>();

type Card = { name: string; tick: string; pair: string; pairSym: string; mcap: string; progress: number; graduated: boolean };
const txt = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").slice(0, n);
const usd = (v: number) => (!isFinite(v) || v <= 0 ? "$0" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`);

function timeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

async function card(addr: string): Promise<Card | null> {
  const c = cache.get(addr);
  if (c && Date.now() - c.at < 60_000) return c.v;
  const d = await timeout(loadToken(addr), 7000);
  const sym = d ? (findPairAsset(d.ui.chainId, d.raw.stock)?.symbol ?? d.ui.pair) : "";
  const v: Card | null = d
    ? {
        name: txt(d.ui.name, 32),
        tick: txt(d.ui.tick, 16).toUpperCase(),
        pair: pairLabel(sym),
        pairSym: sym,
        mcap: usd(d.ui._mc),
        progress: Math.max(0, Math.min(100, d.ui.progressBps / 100)),
        graduated: d.ui.graduated,
      }
    : null;
  cache.set(addr, { at: Date.now(), v });
  return v;
}

async function dataUri(r: Response): Promise<string | null> {
  const ct = (r.headers.get("content-type") || "").split(";")[0];
  if (!r.ok || !["image/png", "image/jpeg", "image/svg+xml"].includes(ct)) return null;
  const b = Buffer.from(await r.arrayBuffer());
  return b.length > 0 && b.length < 3_000_000 ? `data:${ct};base64,${b.toString("base64")}` : null;
}

/** token logo via the existing /api/token-image (only formats the renderer can draw) */
async function logo(origin: string, addr: string): Promise<string | null> {
  try { return await dataUri(await timeout(fetch(`${origin}/api/token-image/${addr}`), 5000)); } catch { return null; }
}

// Pair-asset logos: same sources as the app (public/v8/bridge.js logoMap, public/assets/logos/SOURCES.md).
const PAIR_FILES: Record<string, string> = {
  WHYPE: "hype.svg", HYPE: "hype.svg", KNTQ: "kntq.svg", wNVDAx: "nvdax.png", wSPYx: "spyx.png", wQQQx: "qqqx.png",
  EQMU: "mu.svg", EQSPCX: "spcx.svg", EQANT: "ant.svg", EQSPY: "spyx.png", EQQQQ: "qqqx.png",
};
const PAIR_CO: Record<string, string> = { EQNVDA: "NVDA", EQTSLA: "TSLA", EQAAPL: "AAPL", EQGOOG: "GOOGL", EQMETA: "META", EQMSFT: "MSFT", EQAMZN: "AMZN" };
const CRYPTO = new Set(["WHYPE", "HYPE", "KNTQ"]);

async function pairLogo(origin: string, sym: string): Promise<string | null> {
  const co = STOCK_LOGOS[PAIR_CO[sym] ?? sym];
  if (co) return co;
  const f = PAIR_FILES[sym];
  if (!f) return null;
  try { return await dataUri(await timeout(fetch(`${origin}/assets/logos/${f}`), 4000)); } catch { return null; }
}

async function fallback(origin: string): Promise<Response> {
  const r = await fetch(`${origin}${OG_IMAGE_PATH}`).catch(() => null);
  if (r && r.ok) return new Response(await r.arrayBuffer(), { headers: { "content-type": "image/png", "cache-control": "public, max-age=60, s-maxage=60" } });
  return Response.redirect(`${origin}${OG_IMAGE_PATH}`, 302);
}

export default async function Image({ params }: { params: Promise<{ address: string }> }) {
  const h = await headers();
  const origin = `https://${h.get("x-forwarded-host") || h.get("host") || "cour.fun"}`;
  const addr = normAddr((await params).address);
  try {
    if (!addr) return fallback(origin);
    const [c, lg, [serif, serifIt, mono], pig] = await Promise.all([
      card(addr),
      logo(origin, addr),
      (fonts ??= Promise.all([asset("InstrumentSerif-Regular.ttf"), asset("InstrumentSerif-Italic.ttf"), asset("JetBrainsMono-Medium.ttf")])),
      (oink ??= asset("oink.png").then((b) => `data:image/png;base64,${b.toString("base64")}`)),
    ]);
    if (!c) return fallback(origin);
    const pl = await pairLogo(origin, c.pairSym);
    // palette of cour-og-v2.png
    const bg = "#05110f", cream = "#f3ecdf", mint = "#8fdcc0", live = "#4ade80", amber = "#e3b85c", muted = "#8a9a94", line = "rgba(143,220,192,0.22)";
    const pct = c.graduated ? 100 : c.progress;
    const label = { fontFamily: "Mono", fontSize: 20, letterSpacing: 4, color: muted } as const;
    const tickSize = c.tick.length > 9 ? 96 : 132;
    const img = new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "56px 72px", fontFamily: "Serif", color: cream,
          backgroundColor: bg,
          backgroundImage: "radial-gradient(circle at 82% 62%, rgba(46,160,120,0.20), rgba(5,17,15,0) 45%), radial-gradient(circle, rgba(143,220,192,0.16) 1.2px, transparent 1.6px)",
          backgroundSize: "1200px 630px, 22px 22px" }}>
          {/* top row: status (left) + mechanism (right), mono caps like the static card */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", ...label, color: mint, fontSize: 22 }}>
              <div style={{ width: 12, height: 12, borderRadius: 6, background: live, marginRight: 14 }} />
              {c.graduated ? "GRADUATED · UNISWAP V4" : "LIVE ON ELYSIUM"}
            </div>
            <div style={{ display: "flex", ...label, color: amber }}>BONDING CURVE → UNISWAP V4</div>
          </div>
          {/* token: logo + $TICK / name */}
          <div style={{ display: "flex", alignItems: "center", marginTop: 26 }}>
            {lg ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lg} width={128} height={128} style={{ borderRadius: 64, border: `2px solid ${line}`, objectFit: "cover" }} alt="" />
            ) : (
              <div style={{ width: 128, height: 128, borderRadius: 64, display: "flex", alignItems: "center", justifyContent: "center", background: "#0d2a23", border: `2px solid ${line}`, fontSize: 72, color: mint }}>{c.tick.slice(0, 1) || "?"}</div>
            )}
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 36, maxWidth: 820 }}>
              <div style={{ fontSize: tickSize, lineHeight: 1, letterSpacing: -1 }}>{"$" + c.tick}</div>
              <div style={{ fontFamily: "SerifItalic", fontStyle: "italic", fontSize: 44, color: mint, marginTop: 6 }}>{c.name}</div>
            </div>
          </div>
          {/* pair chip + market cap */}
          <div style={{ display: "flex", alignItems: "flex-start", marginTop: 28 }}>
            <div style={{ display: "flex", flexDirection: "column", marginRight: 56 }}>
              <div style={{ display: "flex", ...label }}>PAIRED WITH</div>
              <div style={{ display: "flex", alignItems: "center", marginTop: 12, padding: "8px 26px 8px 8px", borderRadius: 999, border: `1.5px solid ${line}`, background: "rgba(13,42,35,0.7)" }}>
                <div style={{ width: 52, height: 52, borderRadius: 26, display: "flex", alignItems: "center", justifyContent: "center", background: CRYPTO.has(c.pairSym) ? "#0d2a23" : "#ffffff", overflow: "hidden" }}>
                  {pl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={pl} width={CRYPTO.has(c.pairSym) || pl.startsWith("data:image/png") ? 52 : 32} height={CRYPTO.has(c.pairSym) || pl.startsWith("data:image/png") ? 52 : 32} style={{ objectFit: "contain" }} alt="" />
                  ) : (
                    <div style={{ display: "flex", fontFamily: "Mono", fontSize: 18, color: "#111" }}>{c.pair.slice(0, 2)}</div>
                  )}
                </div>
                <div style={{ display: "flex", fontSize: 40, marginLeft: 16 }}>{c.pair}</div>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", ...label }}>MARKET CAP</div>
              <div style={{ display: "flex", fontSize: 56, lineHeight: 1, marginTop: 18, color: amber }}>{c.mcap}</div>
            </div>
          </div>
          {/* progress */}
          <div style={{ display: "flex", flexDirection: "column", marginTop: 28, width: 720 }}>
            <div style={{ display: "flex", justifyContent: "space-between", ...label, fontSize: 18 }}>
              <span>{c.graduated ? "GRADUATED → UNISWAP V4" : "PROGRESS TO GRADUATION"}</span>
              <span style={{ color: mint }}>{`${pct.toFixed(pct < 10 && pct > 0 ? 1 : 0)}%`}</span>
            </div>
            <div style={{ display: "flex", height: 8, borderRadius: 4, background: "rgba(143,220,192,0.12)", marginTop: 12 }}>
              <div style={{ width: `${Math.max(pct, 1.5)}%`, height: 8, borderRadius: 4, background: mint }} />
            </div>
          </div>
          <div style={{ display: "flex", position: "absolute", left: 72, bottom: 48, ...label, fontSize: 20 }}>
            <span style={{ color: cream }}>COUR.FUN</span><span style={{ marginLeft: 22 }}>{"·   LP LOCKED FOREVER IN THE COUR HOOK"}</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pig} width={150} height={150} alt="" style={{ position: "absolute", right: 56, bottom: 40, borderRadius: 75, border: `2px solid ${line}`, objectFit: "cover" }} />
        </div>
      ),
      {
        ...size,
        fonts: [
          { name: "Serif", data: serif, weight: 400, style: "normal" },
          { name: "SerifItalic", data: serifIt, weight: 400, style: "italic" },
          { name: "Mono", data: mono, weight: 500, style: "normal" },
        ],
        headers: { "cache-control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300" },
      },
    );
    // render here (ImageResponse renders lazily while streaming) so any render error still falls back
    const png = await img.arrayBuffer();
    return new Response(png, { headers: { "content-type": "image/png", "cache-control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300" } });
  } catch {
    return fallback(origin);
  }
}
