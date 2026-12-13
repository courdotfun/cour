import "server-only";
import type { TokenDetail } from "./token";
import { fixtureStockDetail } from "@/lib/fixtureStock";
import { loadStocks } from "./stocks";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { dbConfigured, getDb } from "@/db/client";
import { stockSnapshots } from "@/db/schema";
import { and, eq, gte, asc } from "drizzle-orm";

const FIXTURE = process.env.NEXT_PUBLIC_VISUAL_FIXTURE === "1";

export type Candle = { o: number; h: number; l: number; c: number; v: number };

/** Hourly OHLC from the per-minute price snapshots written by the monitor poller (last 7 days).
 *  Real data only — no snapshots → [] (the chart shows an empty state). v = 0: a price feed
 *  has no volume. */
export async function snapshotCandles(token: string): Promise<Candle[]> {
  if (!dbConfigured()) return [];
  const since = Math.floor(Date.now() / 1000) - 7 * 86400;
  try {
    const rows = await getDb()
      .select({ ts: stockSnapshots.bucketTs, p: stockSnapshots.priceUsd })
      .from(stockSnapshots)
      .where(and(eq(stockSnapshots.token, token.toLowerCase()), gte(stockSnapshots.bucketTs, since)))
      .orderBy(asc(stockSnapshots.bucketTs));
    const out: Candle[] = [];
    let hour = -1;
    for (const r of rows) {
      if (!(r.p > 0)) continue;
      const h = Math.floor(r.ts / 3600);
      if (h !== hour) { out.push({ o: r.p, h: r.p, l: r.p, c: r.p, v: 0 }); hour = h; }
      else { const c = out[out.length - 1]; c.h = Math.max(c.h, r.p); c.l = Math.min(c.l, r.p); c.c = r.p; }
    }
    return out;
  } catch {
    return [];
  }
}

export interface StockDetail extends TokenDetail {
  stock: { priceUsd: number | null; chg24h: number | null; chainId: number; decimals: number };
}

export async function loadStock(symbol: string): Promise<StockDetail | null> {
  const sym = symbol.toUpperCase();
  const base = fixtureStockDetail(sym); // neutral static chrome shape (labels / ids)
  if (!base) return null;
  if (FIXTURE) return { ...base, stock: { priceUsd: null, chg24h: null, chainId: 4663, decimals: 18 } };
  const entry = STOCK_REGISTRY.find((e) => e.sym === sym);
  if (!entry) return null;
  const [prices, candles] = await Promise.all([loadStocks(), snapshotCandles(entry.token)]);
  const p = prices.find((s) => s.sym === sym && s.chainId === entry.chainId) ?? null;
  return {
    ...base,
    candles, // replaces the fixture's synthetic series
    ui: { ...base.ui, name: entry.name, address: entry.token, pairedStock: entry.token, lastPriceUsd: p?.priceUsd ?? null, stockDecimals: entry.tokenDecimals },
    raw: { ...base.raw, address: entry.token, stock: entry.token },
    stock: { priceUsd: p?.priceUsd ?? null, chg24h: p?.chg24h ?? null, chainId: entry.chainId, decimals: entry.tokenDecimals },
  };
}
