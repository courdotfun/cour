import { ImageResponse } from "next/og";
import { headers } from "next/headers";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadToken } from "@/lib/server/token";
import { findPairAsset } from "@/lib/chains/registry";
import { normAddr } from "@/lib/util/address";
import { pairLabel } from "@/lib/seo/og";

// Link-preview card for /token/<address> (X / Telegram / Discord). Same look as public/og/cour-og.png:
// dark, green grid, Fredoka. Real data (indexer → on-chain fallback via loadToken), cached 60 s.
// Any failure → the static cour-og.png, so a preview never breaks.
export const runtime = "nodejs";
export const revalidate = 60;
export const alt = "COUR token";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const asset = (f: string) => readFile(join(process.cwd(), "assets/og", f));
let fonts: Promise<[Buffer, Buffer]> | null = null;
let oink: Promise<string> | null = null;
const cache = new Map<string, { at: number; v: Card | null }>();

type Card = { name: string; tick: string; pair: string; mcap: string; progress: number; graduated: boolean };
const txt = (s: unknown, n: number) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").slice(0, n);
const usd = (v: number) => (!isFinite(v) || v <= 0 ? "$0" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`);

function timeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

async function card(addr: string): Promise<Card | null> {
  const c = cache.get(addr);
  if (c && Date.now() - c.at < 60_000) return c.v;
  const d = await timeout(loadToken(addr), 7000);
  const v: Card | null = d
    ? {
        name: txt(d.ui.name, 32),
        tick: txt(d.ui.tick, 16).toUpperCase(),
        pair: pairLabel(findPairAsset(d.ui.chainId, d.raw.stock)?.symbol ?? d.ui.pair),
        mcap: usd(d.ui._mc),
        progress: Math.max(0, Math.min(100, d.ui.progressBps / 100)),
        graduated: d.ui.graduated,
      }
    : null;
  cache.set(addr, { at: Date.now(), v });
  return v;
}

/** token logo via the existing /api/token-image (only formats the renderer can draw) */
async function logo(origin: string, addr: string): Promise<string | null> {
  try {
    const r = await timeout(fetch(`${origin}/api/token-image/${addr}`), 5000);
    const ct = (r.headers.get("content-type") || "").split(";")[0];
    if (!r.ok || !["image/png", "image/jpeg", "image/svg+xml"].includes(ct)) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 0 && b.length < 3_000_000 ? `data:${ct};base64,${b.toString("base64")}` : null;
  } catch { return null; }
}

async function fallback(origin: string): Promise<Response> {
  const r = await fetch(`${origin}/og/cour-og.png?v=2`).catch(() => null);
  if (r && r.ok) return new Response(await r.arrayBuffer(), { headers: { "content-type": "image/png", "cache-control": "public, max-age=60, s-maxage=60" } });
  return Response.redirect(`${origin}/og/cour-og.png?v=2`, 302);
}

export default async function Image({ params }: { params: Promise<{ address: string }> }) {
  const h = await headers();
  const origin = `https://${h.get("x-forwarded-host") || h.get("host") || "cour.fun"}`;
  const addr = normAddr((await params).address);
  try {
    if (!addr) return fallback(origin);
    const [c, lg, [f6, f7], pig] = await Promise.all([
      card(addr),
      logo(origin, addr),
      (fonts ??= Promise.all([asset("Fredoka-600.ttf"), asset("Fredoka-700.ttf")])),
      (oink ??= asset("oink.png").then((b) => `data:image/png;base64,${b.toString("base64")}`)),
    ]);
    if (!c) return fallback(origin);
    const green = "#4ade80", cream = "#fdf6e9", muted = "#a9b8c9";
    const pct = c.graduated ? 100 : c.progress;
    const img = new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "48px 64px", fontFamily: "Fredoka", color: cream,
          backgroundColor: "#07100c",
          backgroundImage: "radial-gradient(circle at 78% 40%, rgba(34,197,94,0.20), rgba(7,16,12,0) 55%), linear-gradient(rgba(74,222,128,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(74,222,128,0.07) 1px, transparent 1px)",
          backgroundSize: "1200px 630px, 48px 48px, 48px 48px" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", padding: "8px 20px", borderRadius: 999, border: "2px solid rgba(74,222,128,0.45)", background: "rgba(20,60,40,0.55)", fontSize: 24, fontWeight: 600, color: green }}>
              <div style={{ width: 12, height: 12, borderRadius: 6, background: green, marginRight: 12 }} />
              {c.graduated ? "Graduated · Uniswap v4" : "Live on Elysium"}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", marginTop: 30 }}>
            {lg ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={lg} width={150} height={150} style={{ borderRadius: 32, border: "4px solid rgba(74,222,128,0.5)", objectFit: "cover" }} alt="" />
            ) : (
              <div style={{ width: 150, height: 150, borderRadius: 32, display: "flex", alignItems: "center", justifyContent: "center", background: "#1f6f46", fontSize: 80, fontWeight: 700 }}>{c.tick.slice(0, 1) || "?"}</div>
            )}
            <div style={{ display: "flex", flexDirection: "column", marginLeft: 36, maxWidth: 760 }}>
              <div style={{ fontSize: 84, fontWeight: 700, lineHeight: 1, textShadow: "0 6px 0 #14532d" }}>{"$" + c.tick}</div>
              <div style={{ fontSize: 36, fontWeight: 600, color: muted, marginTop: 10 }}>{c.name}</div>
            </div>
          </div>
          <div style={{ display: "flex", marginTop: 28 }}>
            <div style={{ display: "flex", flexDirection: "column", padding: "14px 26px", borderRadius: 18, border: "2px solid rgba(74,222,128,0.35)", background: "rgba(16,40,28,0.7)", marginRight: 20 }}>
              <div style={{ fontSize: 22, color: muted, fontWeight: 600 }}>Paired with</div>
              <div style={{ fontSize: 40, fontWeight: 700, color: green }}>{c.pair}</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", padding: "14px 26px", borderRadius: 18, border: "2px solid rgba(250,204,21,0.35)", background: "rgba(40,34,10,0.6)" }}>
              <div style={{ fontSize: 22, color: muted, fontWeight: 600 }}>Market cap</div>
              <div style={{ fontSize: 40, fontWeight: 700, color: "#facc15" }}>{c.mcap}</div>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 26, width: 760 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 24, fontWeight: 600, color: muted }}>
              <span>{c.graduated ? "Graduated → Uniswap v4" : "Progress to graduation"}</span>
              <span style={{ color: green }}>{`${pct.toFixed(pct < 10 && pct > 0 ? 1 : 0)}%`}</span>
            </div>
            <div style={{ display: "flex", height: 22, borderRadius: 11, background: "rgba(255,255,255,0.08)", marginTop: 10 }}>
              <div style={{ width: `${Math.max(pct, 1.5)}%`, height: 22, borderRadius: 11, background: "linear-gradient(90deg,#22c55e,#4ade80)" }} />
            </div>
          </div>
          <div style={{ display: "flex", position: "absolute", left: 64, bottom: 40, fontSize: 30, fontWeight: 600 }}>
            <span>cour.fun</span><span style={{ color: muted, marginLeft: 12 }}>{"· LP burned at graduation"}</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pig} width={210} height={220} alt="" style={{ position: "absolute", right: 48, bottom: 40, borderRadius: 105, border: "4px solid rgba(74,222,128,0.35)", objectFit: "cover" }} />
        </div>
      ),
      {
        ...size,
        fonts: [{ name: "Fredoka", data: f6, weight: 600, style: "normal" }, { name: "Fredoka", data: f7, weight: 700, style: "normal" }],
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
