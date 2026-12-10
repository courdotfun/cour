// External reads (eth_call) for handlers, via the Envio Effect API.
//
// HyperSync is logs/blocks only, so on-chain STATE reads still go over RPC (Alchemy,
// `ENVIO_RPC_URL_<chainId>`), exactly as the Ponder indexer did. Effects are memoized per
// batch (handlers run twice under preload optimization) and the immutable ones are
// persisted (`cache: true`) so a restart/re-run never re-reads them.
//
// All effects are per-chain (`disable_default_cross_chain: true` in config.yaml), so
// `context.chain.id` selects the chain's RPC + addresses.
import { createEffect, S } from "envio";
import { createPublicClient, http, fallback, type PublicClient } from "viem";

import { COURCurveAbi } from "./abis/COURCurve";
import { COURTokenAbi } from "./abis/COURToken";
import { COURPriceReaderAbi } from "./abis/COURPriceReader";
import { chainCfg } from "./chains";

const clients = new Map<number, PublicClient | null>();

/** viem client for `chainId`: primary RPC from env, public RPC as fallback. */
function client(chainId: number): PublicClient | null {
  if (clients.has(chainId)) return clients.get(chainId)!;
  const cfg = chainCfg(chainId);
  const urls = [process.env[cfg.rpcEnv], cfg.publicRpc].filter((u): u is string => !!u);
  const c =
    urls.length === 0
      ? null
      : (createPublicClient({
          transport: fallback(urls.map((u) => http(u, { batch: true, retryCount: 2, timeout: 15_000 }))),
        }) as PublicClient);
  clients.set(chainId, c);
  return c;
}

// ------------------------------------------------------------ curve config (immutable)
export const curveConfig = createEffect(
  {
    name: "curveConfigV2", // V2: + stock/creator/fee/mode (new name → no stale cache rows)
    input: S.string, // curve address
    output: S.nullable(
      S.schema({
        stock: S.string,
        creator: S.string,
        creatorFeeBps: S.number,
        mode: S.number,
        stockDecimals: S.number,
        vS0: S.bigint,
        vT0: S.bigint,
        vTStop: S.bigint,
      }),
    ),
    rateLimit: { calls: 20, per: "second" },
    cache: true,
  },
  async ({ input, context }) => {
    const c = client((context as any).chain.id);
    if (!c) {
      (context as any).cache = false;
      return null;
    }
    try {
      const cfg: any = await (c as any).readContract({
        abi: COURCurveAbi,
        address: input as `0x${string}`,
        functionName: "config",
      });
      return {
        stock: String(cfg.stock).toLowerCase(),
        creator: String(cfg.creator).toLowerCase(),
        creatorFeeBps: Number(cfg.creatorFeeBps),
        mode: Number(cfg.mode),
        stockDecimals: Number(cfg.stockDecimals),
        vS0: BigInt(cfg.vS0),
        vT0: BigInt(cfg.vT0),
        vTStop: BigInt(cfg.vTStop),
      };
    } catch (e) {
      context.log.warn(`curveConfig(${input}) failed — defaults used`, { err: String(e) });
      (context as any).cache = false; // retry on a later run
      return null;
    }
  },
);

// ------------------------------------------------------------ token name/symbol (immutable)
export const tokenMeta = createEffect(
  {
    name: "tokenMeta",
    input: S.string, // token address
    output: S.schema({ name: S.nullable(S.string), symbol: S.nullable(S.string) }),
    rateLimit: { calls: 20, per: "second" },
    cache: true,
  },
  async ({ input, context }) => {
    const c = client((context as any).chain.id);
    if (!c) {
      (context as any).cache = false;
      return { name: null, symbol: null };
    }
    try {
      const [name, symbol] = (await Promise.all([
        (c as any).readContract({ abi: COURTokenAbi, address: input as `0x${string}`, functionName: "name" }),
        (c as any).readContract({ abi: COURTokenAbi, address: input as `0x${string}`, functionName: "symbol" }),
      ])) as [string, string];
      return { name, symbol };
    } catch (e) {
      context.log.warn(`tokenMeta(${input}) failed`, { err: String(e) });
      (context as any).cache = false;
      return { name: null, symbol: null };
    }
  },
);

// ------------------------------------------------------------ stock (pair asset) USD price
// PriceReader.stockUsd(stock) → 1e18-scaled USD per whole stock, read at LATEST, keyed by
// (stock, minute bucket of the trade). Same semantics as the Ponder indexer
// (indexer/src/lib.ts): realtime trades get that minute's price; historical-backfill trades
// are valued at the price at indexing time (documented approximation — the
// stock-denominated price `priceStock` is exact). Returns null when the TWAP isn't ready.
export const stockUsd = createEffect(
  {
    name: "stockUsd",
    input: S.schema({ stock: S.string, minute: S.number }),
    output: S.nullable(S.bigint),
    rateLimit: { calls: 10, per: "second" },
    cache: true,
  },
  async ({ input, context }) => {
    const chainId = (context as any).chain.id as number;
    const c = client(chainId);
    if (!c) {
      (context as any).cache = false;
      return null;
    }
    try {
      const res = (await (c as any).readContract({
        abi: COURPriceReaderAbi,
        address: chainCfg(chainId).priceReader,
        functionName: "stockUsd",
        args: [input.stock as `0x${string}`],
      })) as readonly [bigint, number];
      // minute 0 = "historical backfill" key (see usdMinuteKey) — current price, not persisted.
      if (input.minute === 0) (context as any).cache = false;
      return res[0];
    } catch {
      // TwapNotReady / StockNotAllowed / transient — don't persist, keep stock-only values.
      (context as any).cache = false;
      return null;
    }
  },
);
