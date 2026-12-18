import "server-only";
import { loadToken } from "./token";
import { findPairAsset, requireActiveChain } from "@/lib/chains/registry";

// Token-page data for the v8 port (bridge.js → v8 openToken/tkTab seams). Everything real:
// indexer stats/trades/holders, on-chain fallback, creator metadata (IPFS). Strings v8
// renders with innerHTML are stripped of HTML-significant characters.
const clean = (s: unknown, n = 64) => String(s ?? "").replace(/[<>&"'`\\]/g, "").slice(0, n);
const SUPPLY_RAW = 1e27; // 1B tokens × 1e18

export async function v8TokenDetail(address: string) {
  const d = await loadToken(address);
  if (!d) return null;
  const pair = findPairAsset(d.ui.chainId, d.raw.stock)?.symbol ?? d.ui.pair;
  return (
    {
      address,
      name: clean(d.ui.name, 32),
      tick: clean(d.ui.tick, 16).toUpperCase(),
      chainId: d.ui.chainId,
      priceUsd: d.ui.lastPriceUsd,
      holders: d.holderCount,
      vol24: d.volume24hUsd,
      liq: d.liquidityUsd,
      creator: d.raw.creator.toLowerCase(),
      feeBps: d.raw.feeBps,
      pair: clean(pair, 16),
      graduated: d.ui.graduated,
      // for the bridge's realtime fast path (eth_getLogs via /api/rpc): every swap of every COUR token emits one
      // Trade(token indexed, …) from the COUR hook; how to price it before the indexer has it
      hook: requireActiveChain(d.ui.chainId).contracts.hook.toLowerCase(),
      tokenIsZero: d.raw.tokenIsZero,
      stock: d.raw.stock.toLowerCase(),
      stockDecimals: d.raw.stockDecimals,
      poolId: d.raw.poolId ? d.raw.poolId.toLowerCase() : null,
      stockUsd: d.raw.lastPriceUsd != null && d.raw.lastPriceStock > 0 ? d.raw.lastPriceUsd / d.raw.lastPriceStock : null,
      desc: d.description ? clean(d.description, 600) : "",
      trades: d.trades.slice(0, 30).map((t) => ({
        side: t.side,
        amount: Number(t.tokenAmount) / 1e18,
        trader: t.trader.toLowerCase(),
        priceUsd: t.priceUsd,
        source: t.source,
        ts: t.ts,
        tx: t.txHash,
        // with tx: the dedupe key against realtime RPC logs (one tx can hold several trades)
        li: t.logIndex,
        block: t.block,
      })),
      holders_: d.holders
        .filter((h) => !h.isExcluded)
        .slice(0, 12)
        .map((h) => ({ address: h.address.toLowerCase(), amount: Number(h.balance) / 1e18, pct: (Number(h.balance) / SUPPLY_RAW) * 100 })),
    }
  );
}
