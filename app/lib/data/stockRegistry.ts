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
import { deployment } from "@/lib/chain/deployment";
import { STOCK_LOGOS } from "@/lib/stocks";

export type Quote = "USDG" | "WETH";

export interface StockEntry {
  sym: string;
  name: string;
  token: Hex; // stock ERC-20
  tokenDecimals: number; // read from decimals() when enumerating (NVDA = 18)
  pool: Hex; // reference v3 pool
  quote: Quote; // the pool's other side
  feeTier: number; // 100 | 500 | 3000 | 10000
  logo?: string;
}

// USDG = 6 decimals, WETH = 18 (CHAIN_FACTS.md).
export const QUOTE_DECIMALS: Record<Quote, number> = { USDG: 6, WETH: 18 };

export const STOCK_REGISTRY: StockEntry[] = [
  {
    sym: "NVDA",
    name: "NVIDIA",
    token: deployment.nvda,
    tokenDecimals: 18,
    pool: deployment.nvdaUsdgPool, // NVDA/USDG fee-500, ~$3M (CHAIN_FACTS.md)
    quote: "USDG",
    feeTier: 500,
    logo: STOCK_LOGOS["NVDA"],
  },
];

// Symbols that are allowed as a LAUNCH pairing are read on-chain (launchAllowlist),
// never from this display registry — see lib/data/onchain.ts isLaunchAllowed.
