import "server-only";
import { parseAbi, type Hex } from "viem";
import { publicClientFor } from "@/lib/chain/client";
import { getChain } from "@/lib/chains/registry";
import { noteReadError } from "@/lib/server/readErrors";
import type { StockEntry } from "./stockRegistry";

export interface StockPrice {
  chainId: number;
  sym: string;
  name: string;
  token: Hex;
  logo?: string;
  priceUsd: number | null; // null if the pool/quote can't be priced (never a guess)
  /** set when the price READ failed (RPC error) — shown as an error, not as "no price" */
  priceError?: string | null;
  chg24h: number | null; // percent; null → UI shows "—"
  liquid: boolean; // passed the liquidity check
}

// DISPLAY prices for Elysium pair assets (Stocks row, Stock page, Create chips): the v4 pool SPOT
// through the official StateView, valued in USD through USDC directly or HYPE → USDC (the WHYPE
// route's pool). Launch pricing never uses this — COURPriceReaderV4 (recorded TWAP + guards) does.
// Every value is a real pool read; an unreadable pool gives priceUsd null (never a guess).

const svAbi = parseAbi([
  "function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32) view returns (uint128)",
]);

function stateView(chainId: number): Hex {
  const sv = (getChain(chainId)?.extra as { v4StateView?: Hex } | undefined)?.v4StateView;
  if (!sv) throw new Error("no StateView for chain " + chainId);
  return sv;
}

/** quote units per whole asset at the pool spot */
async function spotInQuote(chainId: number, e: StockEntry, quoteDec: number): Promise<number | null> {
  if (!e.v4) return null;
  const s0 = await publicClientFor(chainId).readContract({ address: stateView(chainId), abi: svAbi, functionName: "getSlot0", args: [e.v4.poolId] });
  const sq = Number(s0[0]) / 2 ** 96;
  if (!(sq > 0)) return null;
  const raw = e.v4.assetIs0 ? sq * sq : 1 / (sq * sq); // quote raw per asset raw
  return raw * 10 ** (e.tokenDecimals - quoteDec);
}

let hypeCache: { at: number; px: number | null } | null = null;
/** HYPE/USD from the WHYPE route's pool (native HYPE / USDC). A failed read THROWS (and is never cached). */
export async function hypeUsd(chainId: number, all: StockEntry[]): Promise<number | null> {
  if (hypeCache && Date.now() - hypeCache.at < 30_000) return hypeCache.px;
  const w = all.find((x) => x.chainId === chainId && x.sym === "WHYPE");
  const px = w ? await spotInQuote(chainId, w, 6) : null;
  hypeCache = { at: Date.now(), px };
  return px;
}

export async function priceStockV4(e: StockEntry, all: StockEntry[]): Promise<StockPrice> {
  const base = { chainId: e.chainId, sym: e.sym, name: e.name, token: e.token, logo: e.logo, chg24h: null as number | null };
  try {
    if (!e.v4) return { ...base, priceUsd: null, liquid: false };
    if (e.v4.quote === "USDC") {
      const p = await spotInQuote(e.chainId, e, 6);
      return { ...base, priceUsd: p, liquid: p !== null };
    }
    const [inHype, h] = await Promise.all([spotInQuote(e.chainId, e, 18), hypeUsd(e.chainId, all)]);
    const p = inHype !== null && h !== null ? inHype * h : null;
    return { ...base, priceUsd: p, liquid: p !== null };
  } catch (e) {
    noteReadError(`stock price ${e ? base.sym : ""}`, e);
    return { ...base, priceUsd: null, liquid: false, priceError: (e as { shortMessage?: string })?.shortMessage ?? String(e) };
  }
}
