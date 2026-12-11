// Canonical stock-token registry for DISPLAY (Stocks row, Top Movers, Stock page).
//
// Source of truth: docs/CHAIN_FACTS.md — stock tokens verified on-chain with a
// liquid v3 pool vs USDG (or WETH). Launch PAIRING is a separate, stricter set
// (the on-chain launch allowlist; today only NVDA) and is NOT driven by this list.
//
// Today only NVDA is enumerated+verified in CHAIN_FACTS (TSLA/AAPL/SPY/… are a
// documented TODO: enumerate from v3 PoolCreated events, then add entries here —
// no code change beyond this array). Every entry MUST be a real on-chain pool;
// never add a symbol without a verified pool (that would fabricate a price).
import type { Hex } from "@/lib/data/types";
import { activeChains } from "@/lib/chains/registry";
import { STOCK_LOGOS } from "@/lib/stocks";

export type Quote = "USDG" | "USDC" | "WETH";

/** Elysium v4 price source (display: pool spot; launch: COURPriceReaderV4 recorded TWAP) */
export interface V4Source { poolId: Hex; quote: "USDC" | "HYPE"; assetIs0: boolean }

export interface StockEntry {
  /** network the stock token (pair asset) lives on */
  chainId: number;
  sym: string;
  name: string;
  token: Hex; // stock ERC-20
  tokenDecimals: number; // read from decimals() when enumerating (NVDA = 18)
  pool: Hex; // reference v3 pool (zero address for v4 entries)
  quote: Quote; // the pool's other side (v3)
  feeTier: number; // 100 | 500 | 3000 | 10000
  /** set for Elysium (v4) entries — priced by lib/data/v4price.ts */
  v4?: V4Source;
  logo?: string;
}

// USDG = 6 decimals, WETH = 18 (CHAIN_FACTS.md).
export const QUOTE_DECIMALS: Record<Quote, number> = { USDG: 6, USDC: 6, WETH: 18 };

// Derived from the chain registry (lib/chains/registry.ts): every pair asset of every
// LIVE chain with an on-chain price source. Add assets there, not here.
export const STOCK_REGISTRY: StockEntry[] = activeChains().flatMap((c) =>
  c.pairAssets.map((a) => ({
    chainId: c.id,
    sym: a.symbol,
    name: a.name,
    token: a.address,
    tokenDecimals: a.decimals,
    ...(a.price.kind === "v3-twap"
      ? { pool: a.price.pool, quote: a.price.quote, feeTier: a.price.feeTier }
      : { pool: "0x0000000000000000000000000000000000000000" as Hex, quote: "USDC" as Quote, feeTier: a.price.fee, v4: { poolId: a.price.poolId, quote: a.price.quote, assetIs0: a.price.assetIs0 } }),
    logo: STOCK_LOGOS[a.symbol],
  })),
);

// Symbols that are allowed as a LAUNCH pairing are read on-chain (launchAllowlist),
// never from this display registry — see lib/data/onchain.ts isLaunchAllowed.
