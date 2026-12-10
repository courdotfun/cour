import "server-only";
import { indexerJson } from "./indexer";
import { mapToken, mapCandles, type UiToken } from "@/lib/live/map";
import type { TokenRow, TradeRow, HolderRow, CandleRow } from "@/lib/data/types";
import { curveAbi, erc20Abi, factoryAbi, hookAbi, priceReaderAbi, tokenAbi } from "@/lib/chain/abi";
import { DEFAULT_CHAIN_ID, requireActiveChain, type Hex } from "@/lib/chains/registry";
import { serverClientFor } from "./chain";

const stateViewAbi = [
  {
    type: "function",
    name: "getSlot0",
    stateMutability: "view",
    inputs: [{ name: "poolId", type: "bytes32" }],
    outputs: [
      { name: "sqrtPriceX96", type: "uint160" },
      { name: "tick", type: "int24" },
      { name: "protocolFee", type: "uint24" },
      { name: "lpFee", type: "uint24" },
    ],
  },
] as const;
const ZERO = "0x0000000000000000000000000000000000000000";

/**
 * Liquidity in USD, read on-chain: pair-asset reserve held by the curve (pre-graduation), or
 * 2× the pool's pair-asset reserve (full-range v4 position ≈ equal value both sides) after
 * graduation, valued with PriceReader.stockUsd. null when the chain can't price it.
 */
async function liquidityUsdOnchain(row: TokenRow, chainId: number): Promise<number | null> {
  try {
    const c = requireActiveChain(chainId);
    const pc = serverClientFor(chainId);
    const [reserve, px] = await Promise.all([
      row.graduated
        ? (pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "poolStockReserve", args: [row.address as Hex, row.stock as Hex] }) as Promise<bigint>)
        : (pc.readContract({ address: row.stock as Hex, abi: erc20Abi, functionName: "balanceOf", args: [row.curve as Hex] }) as Promise<bigint>),
      pc.readContract({ address: c.contracts.priceReader, abi: priceReaderAbi, functionName: "stockUsd", args: [row.stock as Hex] }) as Promise<readonly [bigint, number]>,
    ]);
    const whole = Number(reserve) / 10 ** row.stockDecimals;
    return whole * (Number(px[0]) / 1e18) * (row.graduated ? 2 : 1);
  } catch {
    return null;
  }
}

/**
 * Build the token row straight from the chain when the indexer doesn't have it yet
 * (fresh launch inside the indexer's lag window, or indexer down). Every field is a contract
 * read; aggregates the chain can't answer (volume, trade count, history) are 0 / empty.
 */
export async function onchainTokenRow(addr: string, chainId: number = DEFAULT_CHAIN_ID): Promise<TokenRow | null> {
  const c = requireActiveChain(chainId);
  const pc = serverClientFor(chainId);
  const token = addr as Hex;
  try {
    const curve = (await pc.readContract({ address: c.contracts.factory, abi: factoryAbi, functionName: "curveOf", args: [token] })) as Hex;
    if (!curve || curve === ZERO) return null;
    const [cfg, name, symbol, metadataURI, graduated, progressBps, vS, vT, poolId] = await Promise.all([
      pc.readContract({ address: c.contracts.factory, abi: factoryAbi, functionName: "tokenConfig", args: [token] }) as Promise<any>,
      pc.readContract({ address: token, abi: tokenAbi, functionName: "name" }) as Promise<string>,
      pc.readContract({ address: token, abi: tokenAbi, functionName: "symbol" }) as Promise<string>,
      pc.readContract({ address: token, abi: tokenAbi, functionName: "metadataURI" }).catch(() => null) as Promise<string | null>,
      pc.readContract({ address: curve, abi: curveAbi, functionName: "graduated" }) as Promise<boolean>,
      pc.readContract({ address: curve, abi: curveAbi, functionName: "progressBps" }) as Promise<bigint>,
      pc.readContract({ address: curve, abi: curveAbi, functionName: "vS" }) as Promise<bigint>,
      pc.readContract({ address: curve, abi: curveAbi, functionName: "vT" }) as Promise<bigint>,
      pc.readContract({ address: c.contracts.factory, abi: factoryAbi, functionName: "poolIdOf", args: [token] }).catch(() => null) as Promise<Hex | null>,
    ]);
    const sdec = Number(cfg.stockDecimals);
    // price in whole pair-asset per whole token
    let priceStock = vT > 0n ? (Number(vS) / Number(vT)) * 10 ** (18 - sdec) : 0;
    if (graduated && poolId && c.extra.v4StateView) {
      try {
        const [sqrtP] = (await pc.readContract({ address: c.extra.v4StateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] })) as readonly [bigint, number, number, number];
        const p = (Number(sqrtP) / 2 ** 96) ** 2; // currency1 per currency0 (raw)
        const tokenIs0 = BigInt(token) < BigInt(cfg.stock);
        const stockPerTokenRaw = tokenIs0 ? p : p > 0 ? 1 / p : 0;
        if (stockPerTokenRaw > 0) priceStock = stockPerTokenRaw * 10 ** (18 - sdec);
      } catch {
        /* keep curve-final price */
      }
    }
    let stockUsd: number | null = null;
    try {
      const [px] = (await pc.readContract({ address: c.contracts.priceReader, abi: priceReaderAbi, functionName: "stockUsd", args: [cfg.stock] })) as readonly [bigint, number];
      stockUsd = Number(px) / 1e18;
    } catch {
      stockUsd = null;
    }
    const lc = (a: string) => a.toLowerCase() as Hex;
    return {
      address: lc(token),
      curve: lc(curve),
      name,
      symbol,
      metadataURI: metadataURI ?? null,
      creator: lc(cfg.creator),
      stock: lc(cfg.stock),
      stockDecimals: sdec,
      feeBps: Number(cfg.creatorFeeBps),
      mode: Number(cfg.mode),
      feeRecipient: null,
      startPriceX: "0",
      launchedAt: Number(cfg.launchedAt),
      launchBlock: 0,
      graduated,
      graduatedAt: null,
      poolId: graduated && poolId ? lc(poolId) : null,
      positionId: null,
      vS: vS.toString(),
      vT: vT.toString(),
      vT0: String(cfg.vT0),
      vTStop: String(cfg.vTStop),
      progressBps: Number(progressBps),
      lastPriceStock: priceStock,
      lastPriceUsd: stockUsd === null ? null : priceStock * stockUsd,
      volumeStock: 0,
      volumeUsd: 0,
      tradeCount: 0,
      lastTradeAt: null,
      chainId,
    } as TokenRow;
  } catch {
    return null;
  }
}

export type TokenDetail = {
  ui: UiToken;
  raw: TokenRow;
  holderCount: number;
  /** real rolling 24h volume (sum of 1h candles in the last 24h); null when unknown */
  volume24hUsd: number | null;
  liquidityUsd: number | null; // v8 "Liquidity" stat — on-chain reserve × PriceReader (null = unpriced)
  candles: { o: number; h: number; l: number; c: number; v: number }[];
  trades: TradeRow[];
  holders: HolderRow[];
  description: string | null;
  links: Record<string, string> | null;
};

async function ipfsMeta(uri: string | null): Promise<{ description: string | null; links: Record<string, string> | null }> {
  if (!uri) return { description: null, links: null };
  const url = uri.startsWith("ipfs://")
    ? `https://gateway.pinata.cloud/ipfs/${uri.slice(7)}`
    : uri.startsWith("http")
      ? uri
      : null;
  if (!url) return { description: null, links: null };
  try {
    const ctrl = AbortSignal.timeout(4000);
    const res = await fetch(url, { signal: ctrl, next: { revalidate: 300 } });
    if (!res.ok) return { description: null, links: null };
    const j = (await res.json()) as { description?: string; links?: Record<string, string> };
    return { description: j.description ?? null, links: j.links ?? null };
  } catch {
    return { description: null, links: null };
  }
}

const FIXTURE = process.env.NEXT_PUBLIC_VISUAL_FIXTURE === "1";

export async function loadToken(address: string): Promise<TokenDetail | null> {
  if (FIXTURE) {
    // Visual-parity mode: serve the same AUR token v8's openToken('AUR') shows, for
    // any requested address. NEVER enabled in production.
    const { FIXTURE_TOKEN_DETAIL } = await import("@/lib/fixtureToken");
    return FIXTURE_TOKEN_DETAIL;
  }
  const addr = address.toLowerCase();
  let tok = await indexerJson<TokenRow & { holderCount?: number }>(`/token/${addr}`);
  const fromIndexer = !!(tok && (tok as any).address);
  // Fallback: the indexer doesn't know this token yet (fresh launch / indexer down) → chain.
  if (!fromIndexer) tok = await onchainTokenRow(addr);
  if (!tok || !(tok as any).address) return null;

  const [candlesResp, tradesResp, holdersResp] = !fromIndexer ? [null, null, null] : await Promise.all([
    indexerJson<{ candles: CandleRow[] }>(`/candles?token=${addr}&interval=1h&limit=168`),
    indexerJson<{ trades: TradeRow[] }>(`/trades?token=${addr}&limit=50`),
    indexerJson<{ holders: HolderRow[]; count: number }>(`/holders?token=${addr}&limit=50`),
  ]);
  const candleRows = candlesResp?.candles ?? [];
  const [meta, liquidityUsd] = await Promise.all([
    ipfsMeta(tok.metadataURI),
    liquidityUsdOnchain(tok, (tok as any).chainId ?? DEFAULT_CHAIN_ID),
  ]);

  return {
    ui: mapToken(tok, { candles: candleRows }),
    raw: tok,
    holderCount: (tok as any).holderCount ?? holdersResp?.count ?? (holdersResp?.holders?.length ?? 0),
    liquidityUsd,
    volume24hUsd: fromIndexer
      ? candleRows
          .filter((r) => r.bucketTs >= Math.floor(Date.now() / 1000) - 86400)
          .reduce((a, r) => a + (r.volumeUsd || 0), 0)
      : null,
    candles: mapCandles(candleRows),
    trades: tradesResp?.trades ?? [],
    holders: holdersResp?.holders ?? [],
    description: meta.description,
    links: meta.links,
  };
}
