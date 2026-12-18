import "server-only";
import { indexerJson } from "./indexer";
import { mapToken, mapCandles, type UiToken } from "@/lib/live/map";
import type { TokenRow, TradeRow, HolderRow, CandleRow } from "@/lib/data/types";
import { erc20Abi, factoryAbi, feeVaultAbi, hookAbi, tokenAbi } from "@/lib/chain/abi";
import { DEFAULT_CHAIN_ID, requireActiveChain, type Hex } from "@/lib/chains/registry";
import { quoteUsd } from "@/lib/data/onchain";
import { serverClientFor } from "./chain";
import { noteReadError } from "./readErrors";
import { cleanMeta } from "@/lib/util/tokenMeta";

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
const PHASE_POOL = 2; // COURHook.Phase: NONE 0, CURVE 1, POOL 2

/**
 * Liquidity in USD, read on-chain: the quote held by the COUR position — the curve before graduation, the locked
 * full-range LP after (COURHook.poolQuoteReserve; ×2 after graduation: a full-range position holds ≈ equal value on
 * both sides) — valued with PriceReader.tryUsd. Third-party liquidity is not counted. null when unpriced.
 */
async function liquidityUsdOnchain(row: TokenRow, chainId: number): Promise<number | null> {
  try {
    const c = requireActiveChain(chainId);
    const pc = serverClientFor(chainId);
    const [reserve, px] = await Promise.all([
      pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "poolQuoteReserve", args: [row.address as Hex] }) as Promise<bigint>,
      quoteUsd(row.stock as Hex, chainId),
    ]);
    if (px === null) return null;
    const whole = Number(reserve) / 10 ** row.stockDecimals;
    return whole * px * (row.graduated ? 2 : 1);
  } catch (e) {
    noteReadError(`liquidity ${row.address}`, e);
    return null;
  }
}

/**
 * Build the token row straight from the chain when the indexer doesn't have it yet (fresh launch inside the
 * indexer's lag window, or indexer down). Only tokens launched by the COUR Factory exist here (COURHook.poolState
 * phase != NONE) — any other address is null → "not found". Aggregates the chain can't answer (volume, trade count,
 * history) are 0 / empty.
 */
export async function onchainTokenRow(addr: string, chainId: number = DEFAULT_CHAIN_ID): Promise<TokenRow | null> {
  const c = requireActiveChain(chainId);
  const pc = serverClientFor(chainId);
  const token = addr as Hex;
  // "not a COUR token" (phase NONE) → null → not found; a failed READ throws (never shown as "not found")
  const s = (await pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "poolState", args: [token] }).catch((e) => {
    noteReadError(`token ${token}`, e);
    throw e;
  })) as any;
  if (!s || Number(s.phase) === 0) return null;
  try {
    const [td, name, symbol, metadataURI, progressBps, poolKeyId] = await Promise.all([
      pc.readContract({ address: c.contracts.feeVault, abi: feeVaultAbi, functionName: "tokenData", args: [token] }) as Promise<any>,
      pc.readContract({ address: token, abi: tokenAbi, functionName: "name" }) as Promise<string>,
      pc.readContract({ address: token, abi: tokenAbi, functionName: "symbol" }) as Promise<string>,
      pc.readContract({ address: token, abi: tokenAbi, functionName: "metadataURI" }).catch(() => null) as Promise<string | null>,
      pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "progressBps", args: [token] }) as Promise<bigint>,
      pc.readContract({ address: c.contracts.factory, abi: factoryAbi, functionName: "poolIdOf", args: [token] }) as Promise<Hex>,
    ]);
    const quote = (td.quote as string).toLowerCase() as Hex;
    const sdec = Number(await pc.readContract({ address: quote, abi: erc20Abi, functionName: "decimals" }));
    const [sqrtP] = (await pc.readContract({ address: c.contracts.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolKeyId] })) as readonly [bigint, number, number, number];
    const p = (Number(sqrtP) / 2 ** 96) ** 2; // currency1 per currency0 (raw)
    const quotePerTokenRaw = s.tokenIsZero ? p : p > 0 ? 1 / p : 0;
    const priceStock = quotePerTokenRaw * 10 ** (18 - sdec);
    const usd = await quoteUsd(quote, chainId).catch((e) => {
      noteReadError(`USD price ${quote}`, e);
      return null;
    });
    const lc = (a: string) => a.toLowerCase() as Hex;
    return {
      address: lc(token),
      name,
      symbol,
      metadataURI: metadataURI ?? null,
      creator: lc(td.creator),
      stock: quote,
      stockDecimals: sdec,
      feeBps: Number(s.feeBps),
      mode: Number(td.mode),
      feeRecipient: lc(td.feeRecipient),
      listed: true, // the listing filter (excluded tokens) is applied where lists are built
      launchedAt: Number(s.launchedAt),
      launchBlock: 0,
      poolId: lc(poolKeyId),
      tokenIsZero: Boolean(s.tokenIsZero),
      usdPriced: usd !== null,
      graduated: Number(s.phase) === PHASE_POOL,
      graduatedAt: null,
      lastSqrtPriceX96: sqrtP.toString(),
      progressBps: Number(progressBps),
      lastPriceStock: priceStock,
      lastPriceUsd: usd === null ? null : priceStock * usd,
      volumeStock: 0,
      volumeUsd: 0,
      tradeCount: 0,
      lastTradeAt: null,
      chainId,
    };
  } catch (e) {
    noteReadError(`token ${token}`, e);
    throw e;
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

// Token metadata (description + links) from the token's metadataURI. Anyone can launch with any metadataURI, so the
// JSON is treated as untrusted: description ≤ 600 chars, links only https:// on the known keys, ≤ 200 chars each.
// Our own Pinata gateway first (no public rate limit), public gateways as a fallback.
async function ipfsMeta(uri: string | null): Promise<{ description: string | null; links: Record<string, string> | null }> {
  if (!uri) return { description: null, links: null };
  const own = (process.env.PINATA_GATEWAY || "").replace(/\/$/, "");
  const cid = uri.startsWith("ipfs://") ? uri.slice(7).replace(/^ipfs\//, "") : null;
  const urls = cid ? [...(own ? [`${own}/ipfs/${cid}`] : []), `https://gateway.pinata.cloud/ipfs/${cid}`, `https://ipfs.io/ipfs/${cid}`] : uri.startsWith("https://") ? [uri] : [];
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000), next: { revalidate: 300 } });
      if (!res.ok) continue;
      return cleanMeta(await res.json());
    } catch {
      /* next gateway */
    }
  }
  return { description: null, links: null };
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
