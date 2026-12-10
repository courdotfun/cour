import "server-only";
import { publicClient } from "@/lib/chain/client";
import { deployment } from "@/lib/chain/deployment";
import priceReaderAbiJson from "@/lib/chain/abi/COURPriceReader.json";
import { QUOTE_DECIMALS, type StockEntry } from "./stockRegistry";
import type { Abi, Hex } from "viem";

// Off-chain replica of PriceReader's v3 TWAP (observe → arithmetic-mean tick →
// price). Computed server-side via eth_call so DISPLAY prices cover stocks that
// are not in PriceReader's on-chain allowlist, without any contract change. Every
// value comes from a real pool read — never fabricated. For allowlisted stocks
// this matches PriceReader.stockUsd (used as a sanity cross-check in tests).

const priceReaderAbi = priceReaderAbiJson as Abi;

// Minimal Uniswap v3 pool ABI (only the reads we need).
const V3_POOL_ABI = [
  { type: "function", name: "token0", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "token1", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "function", name: "liquidity", stateMutability: "view", inputs: [], outputs: [{ type: "uint128" }] },
  {
    type: "function", name: "slot0", stateMutability: "view", inputs: [],
    outputs: [
      { name: "sqrtPriceX96", type: "uint160" },
      { name: "tick", type: "int24" },
      { name: "observationIndex", type: "uint16" },
      { name: "observationCardinality", type: "uint16" },
      { name: "observationCardinalityNext", type: "uint16" },
      { name: "feeProtocol", type: "uint8" },
      { name: "unlocked", type: "bool" },
    ],
  },
  {
    type: "function", name: "observe", stateMutability: "view",
    inputs: [{ name: "secondsAgos", type: "uint32[]" }],
    outputs: [
      { name: "tickCumulatives", type: "int56[]" },
      { name: "secondsPerLiquidityCumulativeX128", type: "uint160[]" },
    ],
  },
] as const;

const DEFAULT_TWAP_WINDOW = 1800; // 30m fallback if PriceReader.twapWindow() is unreadable

export interface StockPrice {
  chainId: number;
  sym: string;
  name: string;
  token: Hex;
  logo?: string;
  priceUsd: number | null; // null if the pool/quote can't be priced (never a guess)
  chg24h: number | null; // percent; null → UI shows "—"
  liquid: boolean; // passed the liquidity check
}

let twapWindowCache: { w: number; at: number } | null = null;
async function twapWindow(): Promise<number> {
  const now = Date.now();
  if (twapWindowCache && now - twapWindowCache.at < 300_000) return twapWindowCache.w;
  let w = DEFAULT_TWAP_WINDOW;
  try {
    const v = (await publicClient.readContract({
      address: deployment.priceReader,
      abi: priceReaderAbi,
      functionName: "twapWindow",
    })) as number | bigint;
    const n = Number(v);
    if (n > 0) w = n;
  } catch {
    /* use default */
  }
  twapWindowCache = { w, at: now };
  return w;
}

/** Arithmetic-mean tick over [olderAgo, newerAgo] seconds, via pool.observe. */
async function meanTick(pool: Hex, olderAgo: number, newerAgo: number): Promise<number> {
  const span = olderAgo - newerAgo;
  if (span <= 0) throw new Error("bad window");
  const [tickCumulatives] = (await publicClient.readContract({
    address: pool,
    abi: V3_POOL_ABI,
    functionName: "observe",
    args: [[olderAgo, newerAgo]],
  })) as [readonly bigint[], readonly bigint[]];
  // observe returns [older, newer]; mean = (newer - older) / span.
  const diff = tickCumulatives[1] - tickCumulatives[0];
  return Number(diff) / span;
}

/**
 * Whole-unit price of the stock in QUOTE units from a v3 arithmetic-mean tick.
 * P = 1.0001^tick = token1_raw / token0_raw.
 *  stock=token0: price = P   * 10^(stockDec - quoteDec)
 *  stock=token1: price = 1/P * 10^(stockDec - quoteDec)
 */
function priceInQuote(mt: number, e: StockEntry, stockIsToken0: boolean): number {
  const qDec = QUOTE_DECIMALS[e.quote];
  const P = Math.pow(1.0001, mt);
  const base = stockIsToken0 ? P : 1 / P;
  return base * Math.pow(10, e.tokenDecimals - qDec);
}

/** USD per whole stock from the quote price. USDG ≈ $1; WETH not yet wired → null. */
function quoteToUsd(priceQuote: number, e: StockEntry): number | null {
  if (e.quote === "USDG" || e.quote === "USDC") return priceQuote; // USD stables ≈ $1
  // WETH-quoted stocks need WETH/USD (wethUsdgPool); no such stock in the registry
  // today, so return null rather than guess.
  return null;
}

export async function priceStock(e: StockEntry): Promise<StockPrice> {
  const out: StockPrice = { chainId: e.chainId, sym: e.sym, name: e.name, token: e.token, logo: e.logo, priceUsd: null, chg24h: null, liquid: false };
  try {
    const [token0, liquidity, slot0] = (await Promise.all([
      publicClient.readContract({ address: e.pool, abi: V3_POOL_ABI, functionName: "token0" }),
      publicClient.readContract({ address: e.pool, abi: V3_POOL_ABI, functionName: "liquidity" }),
      publicClient.readContract({ address: e.pool, abi: V3_POOL_ABI, functionName: "slot0" }),
    ])) as [Hex, bigint, readonly [bigint, number, number, number, number, number, boolean]];

    out.liquid = liquidity > 0n;
    if (!out.liquid) return out;

    const stockIsToken0 = token0.toLowerCase() === e.token.toLowerCase();
    const w = await twapWindow();

    // Current price: TWAP over the PriceReader window; fall back to slot0 spot tick
    // if the pool lacks that much observation history.
    let nowTick: number;
    try {
      nowTick = await meanTick(e.pool, w, 0);
    } catch {
      nowTick = slot0[1]; // spot tick
    }
    const priceUsd = quoteToUsd(priceInQuote(nowTick, e, stockIsToken0), e);
    out.priceUsd = priceUsd;

    // 24h change: mean tick over the window ending ~24h ago. Pools on this chain
    // keep only a short observation ring, so this usually reverts — then chg24h
    // stays null and the UI shows "—" (an app-side snapshot fallback can fill this
    // in once it has ≥24h of history; never fabricated).
    if (priceUsd !== null) {
      try {
        const thenTick = await meanTick(e.pool, 86400 + w, 86400);
        const then = quoteToUsd(priceInQuote(thenTick, e, stockIsToken0), e);
        if (then && then > 0) out.chg24h = ((priceUsd - then) / then) * 100;
      } catch {
        /* no 24h history on-chain → leave null (see snapshot fallback) */
      }
    }
  } catch {
    /* pool unreadable → priceUsd stays null, liquid false */
  }
  return out;
}
