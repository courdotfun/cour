import "server-only";
import { indexerJson } from "./indexer";

// Home card sparkline (owner 14 Dec): the SHAPE = the token's last 5-minute closes, only buckets that had a
// trade (no long flat line with a jump at the end — the line waves over its whole width); the NUMBER and
// the COLOUR = the 24 h change (price 24 h ago, or the launch price for a younger token).
// Cached per token so the 4 s Home snapshot and the 5 s /api/v8/sparks poll don't hit the indexer per card.
type Candle = { bucketTs: number; openUsd: number | null; closeUsd: number | null };
type Spark = { h: number[]; chg: number };
export const SPARK_POINTS = 48; // 48 traded 5-minute buckets
const H = 3600;
const shapeCache = new Map<string, { at: number; v: number[] | null }>();
const refCache = new Map<string, { at: number; v: number | null }>();
const busy = new Map<string, Promise<unknown>>();

function once<T>(key: string, f: () => Promise<T>): Promise<T> {
  let p = busy.get(key) as Promise<T> | undefined;
  if (!p) { p = f().finally(() => busy.delete(key)); busy.set(key, p); }
  return p;
}

/** last SPARK_POINTS closes of 5-minute buckets that had a trade (oldest first) */
async function shape(a: string): Promise<number[] | null> {
  const hit = shapeCache.get(a);
  if (hit && Date.now() - hit.at < 8_000) return hit.v;
  const v = await once("s:" + a, async () => {
    const j = await indexerJson<{ candles: Candle[] }>(`/candles?token=${a}&interval=5m&limit=${SPARK_POINTS}`, { revalidate: 5 });
    if (!j?.candles) return hit?.v ?? null; // indexer hiccup: keep the last good line
    const out: number[] = [];
    for (const k of j.candles) if (k.closeUsd != null && k.closeUsd > 0) out.push(k.closeUsd);
    if (out.length === 1) { const o = j.candles[0].openUsd; out.unshift(o != null && o > 0 ? o : out[0]); }
    return out.length ? out : null;
  });
  shapeCache.set(a, { at: Date.now(), v });
  return v;
}

/** the price 24 h ago (last hourly close before the window), else the first price known (younger token) */
async function ref24(a: string): Promise<number | null> {
  const hit = refCache.get(a);
  if (hit && Date.now() - hit.at < 60_000) return hit.v;
  const v = await once("r:" + a, async () => {
    const j = await indexerJson<{ candles: Candle[] }>(`/candles?token=${a}&interval=1h&limit=30`, { revalidate: 30 });
    if (!j?.candles) return hit?.v ?? null;
    const start = Math.floor(Date.now() / 1000 / H) * H - 23 * H;
    let before: number | null = null, first: number | null = null;
    for (const k of j.candles) {
      if (!(k.closeUsd != null && k.closeUsd > 0)) continue;
      if (k.bucketTs < start) before = k.closeUsd;
      else if (first == null) first = k.openUsd != null && k.openUsd > 0 ? k.openUsd : k.closeUsd;
    }
    return before ?? first;
  });
  refCache.set(a, { at: Date.now(), v });
  return v;
}

/** {h, chg} for a Home card; `lastUsd` (live price) closes the line. null = no trade yet. */
export async function spark24(address: string, lastUsd: number | null): Promise<Spark | null> {
  const a = address.toLowerCase();
  const [s, r] = await Promise.all([shape(a), ref24(a)]);
  if (!s) return null;
  const h = s.slice();
  if (lastUsd != null && lastUsd > 0) h[h.length - 1] = lastUsd;
  const now = h[h.length - 1];
  const chg = r != null && r > 0 ? Math.round((now / r - 1) * 10000) / 100 : 0;
  return { h, chg };
}

/** 5-minute closes of a series of price points (pair assets: every v4 swap), traded buckets only */
export function fiveMinuteCloses(points: { t: number; p: number }[], n = SPARK_POINTS): number[] {
  const out: number[] = [];
  let b = -1;
  for (const x of points) {
    if (!(x.p > 0)) continue;
    const k = Math.floor(x.t / 300);
    if (k !== b) { out.push(x.p); b = k; } else out[out.length - 1] = x.p;
  }
  return out.slice(-n);
}
