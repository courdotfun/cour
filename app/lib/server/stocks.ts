import "server-only";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { priceStock, type StockPrice } from "@/lib/data/v3price";
import { priceStockV4 } from "@/lib/data/v4price";
import { dbConfigured, getDb } from "@/db/client";
import { stockSnapshots } from "@/db/schema";
import { and, eq, gte, lte, asc } from "drizzle-orm";

// Server-side stock pricing with a 60s in-memory cache (per server instance).
// One eth_call batch per stock per minute → Home / Stocks / Top Movers / Stock
// page all read from this single cached snapshot. Never fabricates: a stock with
// no readable pool price is dropped from the list; a stock with no 24h history
// carries chg24h=null (UI renders "—").

const TTL_MS = 60_000;
let cache: { at: number; data: StockPrice[] } | null = null;
let inflight: Promise<StockPrice[]> | null = null;

// 24h change fallback: when the v3 pool can't serve observe([86400,…]) (short
// observation ring), use the per-minute snapshot written by the monitor poller.
// Picks the snapshot nearest ~24h ago within a ±90min window. Never fabricates.
async function fill24hFromSnapshots(stocks: StockPrice[]): Promise<void> {
  const need = stocks.filter((s) => s.chg24h === null && s.priceUsd !== null);
  if (!need.length || !dbConfigured()) return;
  const nowS = Math.floor(Date.now() / 1000);
  const target = nowS - 86400;
  const lo = target - 90 * 60;
  const hi = target + 90 * 60;
  try {
    const db = getDb();
    await Promise.all(
      need.map(async (s) => {
        const tok = s.token.toLowerCase();
        const rows = await db
          .select()
          .from(stockSnapshots)
          .where(and(eq(stockSnapshots.token, tok), gte(stockSnapshots.bucketTs, lo), lte(stockSnapshots.bucketTs, hi)))
          .orderBy(asc(stockSnapshots.bucketTs));
        if (!rows.length) return;
        // nearest to target
        let best = rows[0];
        for (const r of rows) if (Math.abs(r.bucketTs - target) < Math.abs(best.bucketTs - target)) best = r;
        if (best.priceUsd > 0 && s.priceUsd !== null) {
          s.chg24h = ((s.priceUsd - best.priceUsd) / best.priceUsd) * 100;
        }
      }),
    );
  } catch {
    /* table may not exist yet (poller hasn't run) → leave chg24h null */
  }
}

async function compute(): Promise<StockPrice[]> {
  const all = await Promise.all(STOCK_REGISTRY.map((e) => (e.v4 ? priceStockV4(e, STOCK_REGISTRY) : priceStock(e))));
  // Display only stocks that passed the liquidity check and have a real price.
  const live = all.filter((s) => s.liquid && s.priceUsd !== null);
  await fill24hFromSnapshots(live);
  return live;
}

export async function loadStocks(): Promise<StockPrice[]> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return cache.data;
  if (inflight) return inflight;
  inflight = compute()
    .then((data) => {
      cache = { at: Date.now(), data };
      return data;
    })
    .catch(() => (cache ? cache.data : []))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export type { StockPrice };
