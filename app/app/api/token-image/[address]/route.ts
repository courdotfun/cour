import { NextRequest, NextResponse } from "next/server";
import type { Hex } from "viem";
import { indexerJson } from "@/lib/server/indexer";
import { serverClientFor } from "@/lib/server/chain";
import { DEFAULT_CHAIN_ID } from "@/lib/chains/registry";

// Token logo, always from the token's own metadata: metadataURI (indexer, else the token contract)
// → metadata JSON → image → bytes. Several IPFS gateways (first that answers wins). A token's
// metadataURI never changes, so the CDN keeps the answer for a year; a miss is not cached long.
export const runtime = "nodejs";

// our own Pinata gateway first (no public rate limit; it serves everything COUR pinned at launch),
// public gateways only as a fallback (they rate-limit: 429)
const OWN = (process.env.PINATA_GATEWAY || "").replace(/\/$/, "");
const PUBLIC = ["https://gateway.pinata.cloud/ipfs/", "https://ipfs.io/ipfs/", "https://dweb.link/ipfs/"];
const meta = new Map<string, string | null>(); // address → image URI (per server instance)
const tokenAbi = [{ type: "function", name: "metadataURI", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] }] as const;

function cidPath(uri: string): string | null { return uri.startsWith("ipfs://") ? uri.slice(7).replace(/^ipfs\//, "") : null; }
async function fetchUri(uri: string, ms: number): Promise<Response | null> {
  const p = cidPath(uri);
  if (!p) return /^https:\/\//.test(uri) ? firstOk([uri], ms) : null;
  if (OWN) { const r = await firstOk([`${OWN}/ipfs/${p}`], ms); if (r) return r; }
  return firstOk(PUBLIC.map((g) => g + p), ms);
}
async function firstOk(urls: string[], ms: number): Promise<Response | null> {
  // race the gateways, keep the first 2xx (a slow / dead gateway never blocks the logo)
  const ctrl = new AbortController();
  const tries = urls.map((u) => fetch(u, { signal: ctrl.signal, cache: "no-store" }).then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status))))));
  const timer = setTimeout(() => ctrl.abort(), ms);
  try { const r = await Promise.any(tries); return r; } catch { return null; } finally { clearTimeout(timer); }
}
async function imageUri(addr: string): Promise<string | null> {
  if (meta.has(addr)) return meta.get(addr)!;
  let uri: string | null = (await indexerJson<{ metadataURI?: string }>(`/token/${addr}`))?.metadataURI ?? null;
  if (!uri) {
    try { uri = (await serverClientFor(DEFAULT_CHAIN_ID).readContract({ address: addr as Hex, abi: tokenAbi, functionName: "metadataURI" })) as string; } catch { uri = null; }
  }
  if (!uri) return null;
  const r = await fetchUri(uri, 8000);
  if (!r) return null; // gateways down: try again next time (not remembered)
  let img: string | null = null;
  try { const j = (await r.json()) as { image?: string }; img = typeof j.image === "string" ? j.image : null; } catch { img = null; }
  meta.set(addr, img);
  return img;
}

// one lookup per address at a time, and a miss is remembered for 60 s (no request storms)
const inflight = new Map<string, Promise<string | null>>();
const missAt = new Map<string, number>();
function lookup(addr: string): Promise<string | null> {
  const m = missAt.get(addr); if (m && Date.now() - m < 60_000) return Promise.resolve(null);
  let p = inflight.get(addr);
  if (!p) { p = imageUri(addr).then((v) => { if (!v) missAt.set(addr, Date.now()); return v; }).finally(() => inflight.delete(addr)); inflight.set(addr, p); }
  return p;
}
const bytes = new Map<string, { type: string; buf: Buffer }>(); // small per-instance byte cache (≤ 200 logos)

export async function GET(_req: NextRequest, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const addr = String(address || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(addr)) return new NextResponse("bad address", { status: 400 });
  const hit = bytes.get(addr);
  if (hit) return new NextResponse(new Uint8Array(hit.buf), { headers: { "content-type": hit.type, "cache-control": "public, max-age=86400, s-maxage=31536000, immutable", "x-content-type-options": "nosniff" } });
  const img = await lookup(addr);
  if (!img) return new NextResponse(null, { status: 404, headers: { "cache-control": "public, max-age=60, s-maxage=60" } });
  if (img.startsWith("data:image/")) {
    const m = /^data:(image\/[a-z+.-]+);base64,(.*)$/i.exec(img);
    if (!m) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(Buffer.from(m[2], "base64")), { headers: { "content-type": m[1], "cache-control": "public, max-age=86400, s-maxage=31536000, immutable" } });
  }
  const r = await fetchUri(img, 10000);
  if (!r) return new NextResponse(null, { status: 504, headers: { "cache-control": "no-store" } });
  const type = r.headers.get("content-type") || "image/png";
  if (!/^image\//.test(type)) return new NextResponse(null, { status: 415 });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 5_000_000) return new NextResponse(null, { status: 413 });
  if (bytes.size < 200) bytes.set(addr, { type, buf });
  return new NextResponse(new Uint8Array(buf), { headers: { "content-type": type, "cache-control": "public, max-age=86400, s-maxage=31536000, immutable", "x-content-type-options": "nosniff" } });
}
