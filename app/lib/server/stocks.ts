import "server-only";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { priceStock, type StockPrice } from "@/lib/data/v3price";

// Server-side stock pricing with a 60s in-memory cache (per server instance).
// One eth_call batch per stock per minute → Home / Stocks / Top Movers / Stock
// page all read from this single cached snapshot. Never fabricates: a stock with
// no readable pool price is dropped from the list; a stock with no 24h history
// carries chg24h=null (UI renders "—").

const TTL_MS = 60_000;
let cache: { at: number; data: StockPrice[] } | null = null;
let inflight: Promise<StockPrice[]> | null = null;

async function compute(): Promise<StockPrice[]> {
  const all = await Promise.all(STOCK_REGISTRY.map((e) => priceStock(e)));
  // Display only stocks that passed the liquidity check and have a real price.
  return all.filter((s) => s.liquid && s.priceUsd !== null);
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
