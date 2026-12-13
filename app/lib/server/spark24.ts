import "server-only";
import { indexerJson } from "./indexer";

// Home card sparkline = the token's REAL last 24 h (hourly closes from the indexer), and the 24 h change
// against the price 24 h ago (or the launch price for a younger token). Cached 60 s per token so the
// 4 s Home snapshot does not hit the indexer once per card every rebuild.
type Candle = { bucketTs: number; openUsd: number | null; closeUsd: number | null };
type Spark = { h: number[]; chg: number };
const cache = new Map<string, { at: number; v: Spark | null }>();
const busy = new Map<string, Promise<Spark | null>>();
const H = 3600;

function build(candles: Candle[], now: number): Spark | null {
  const cur = Math.floor(now / H) * H, start = cur - 23 * H;
  let ref: number | null = null;
  const by = new Map<number, Candle>();
  for (const k of candles) {
    if (!(k.closeUsd != null && k.closeUsd > 0)) continue;
    if (k.bucketTs < start) ref = k.closeUsd; // last close before the window = the price 24 h ago
    else by.set(k.bucketTs, k);
  }
  const h: number[] = ref != null ? [ref] : []; // first point = the price 24 h ago
  let prev = ref;
  for (let b = start; b <= cur; b += H) {
    const k = by.get(b);
    if (k) {
      if (prev == null) { prev = k.openUsd != null && k.openUsd > 0 ? k.openUsd : k.closeUsd!; ref = prev; h.push(prev); } // younger than 24 h: start at launch
      prev = k.closeUsd!;
    }
    if (prev != null) h.push(prev); // no trade in that hour = the price did not move
  }
  if (ref == null || h.length < 2) return null;
  return { h, chg: 0 };
}

async function load(addr: string): Promise<Spark | null> {
  const j = await indexerJson<{ candles: Candle[] }>(`/candles?token=${addr}&interval=1h&limit=30`, { revalidate: 30 });
  if (!j?.candles) return cache.get(addr)?.v ?? null; // indexer hiccup: keep the last good line
  return build(j.candles, Math.floor(Date.now() / 1000));
}

/** {h, chg} for a Home card; `lastUsd` (live price) closes the line. null = no price history yet. */
export async function spark24(address: string, lastUsd: number | null): Promise<Spark | null> {
  const a = address.toLowerCase();
  const hit = cache.get(a);
  let v: Spark | null;
  if (hit && Date.now() - hit.at < 60_000) v = hit.v;
  else {
    let p = busy.get(a);
    if (!p) { p = load(a).finally(() => busy.delete(a)); busy.set(a, p); }
    v = await p;
    cache.set(a, { at: Date.now(), v });
  }
  if (!v) return null;
  const h = v.h.slice();
  if (lastUsd != null && lastUsd > 0) h[h.length - 1] = lastUsd;
  const first = h[0];
  const chg = first > 0 ? Math.round((h[h.length - 1] / first - 1) * 10000) / 100 : 0;
  return { h, chg };
}
