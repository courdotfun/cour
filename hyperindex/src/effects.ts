// External reads (eth_call) for handlers, via the Envio Effect API.
//
// HyperSync serves logs/blocks only, so on-chain STATE reads go over RPC (`ENVIO_RPC_URL_<chainId>`, public RPC as
// fallback). Effects are memoized per batch (handlers run twice under preload optimization); the immutable ones
// are persisted (`cache: true`) so a restart never re-reads them. A failed read is never cached.
import { createEffect, S } from "envio";
import { createPublicClient, http, fallback, parseAbi, type PublicClient } from "viem";

import { COURHookAbi } from "./abis/COURHook";
import { COURTokenAbi } from "./abis/COURToken";
import { COURPriceReaderAbi } from "./abis/COURPriceReader";
import { chainCfg } from "./chains";

const clients = new Map<number, PublicClient | null>();
const erc20DecimalsAbi = parseAbi(["function decimals() view returns (uint8)"]);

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

const noCache = (context: any) => {
  context.cache = false;
};

// ------------------------------------------------------------ pool + curve config (immutable after launch)
export const poolConfig = createEffect(
  {
    name: "poolConfig",
    input: S.string, // token address
    output: S.nullable(
      S.schema({
        tokenIsZero: S.boolean,
        sqrtStart: S.bigint,
        sqrtGrad: S.bigint,
        curveLiquidity: S.bigint,
        curveTokens: S.bigint,
      }),
    ),
    rateLimit: { calls: 20, per: "second" },
    cache: true,
  },
  async ({ input, context }) => {
    const chainId = (context as any).chain.id as number;
    const c = client(chainId);
    if (!c) return noCache(context), null;
    try {
      const s: any = await (c as any).readContract({
        abi: COURHookAbi,
        address: chainCfg(chainId).hook,
        functionName: "poolState",
        args: [input as `0x${string}`],
      });
      return {
        tokenIsZero: Boolean(s.tokenIsZero),
        sqrtStart: BigInt(s.sqrtStart),
        sqrtGrad: BigInt(s.sqrtGrad),
        curveLiquidity: BigInt(s.liquidity),
        curveTokens: BigInt(s.curveTokens),
      };
    } catch (e) {
      context.log.warn(`poolConfig(${input}) failed`, { err: String(e) });
      return noCache(context), null;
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
    if (!c) return noCache(context), { name: null, symbol: null };
    try {
      const [name, symbol] = (await Promise.all([
        (c as any).readContract({ abi: COURTokenAbi, address: input as `0x${string}`, functionName: "name" }),
        (c as any).readContract({ abi: COURTokenAbi, address: input as `0x${string}`, functionName: "symbol" }),
      ])) as [string, string];
      return { name, symbol };
    } catch (e) {
      context.log.warn(`tokenMeta(${input}) failed`, { err: String(e) });
      return noCache(context), { name: null, symbol: null };
    }
  },
);

// ------------------------------------------------------------ quote decimals (immutable)
export const quoteDecimals = createEffect(
  {
    name: "quoteDecimals",
    input: S.string, // quote asset address
    output: S.nullable(S.number),
    rateLimit: { calls: 20, per: "second" },
    cache: true,
  },
  async ({ input, context }) => {
    const c = client((context as any).chain.id);
    if (!c) return noCache(context), null;
    try {
      return Number(await (c as any).readContract({ abi: erc20DecimalsAbi, address: input as `0x${string}`, functionName: "decimals" }));
    } catch (e) {
      context.log.warn(`quoteDecimals(${input}) failed`, { err: String(e) });
      return noCache(context), null;
    }
  },
);

// ------------------------------------------------------------ quote USD price (PriceReader.tryUsd)
// USD per whole quote ×1e18, keyed by (quote, minute bucket of the trade). Realtime trades get that minute's price;
// backfilled trades share key 0 = price at indexing time (documented approximation — the quote-denominated price is
// exact). null = the quote has no USD route (unpriced quote) or the guard failed: values stay in the quote asset.
export const quoteUsd = createEffect(
  {
    name: "quoteUsd",
    input: S.schema({ quote: S.string, minute: S.number }),
    output: S.nullable(S.bigint),
    rateLimit: { calls: 10, per: "second" },
    cache: true,
  },
  async ({ input, context }) => {
    const chainId = (context as any).chain.id as number;
    const c = client(chainId);
    if (!c) return noCache(context), null;
    try {
      const [ok, priceX18] = (await (c as any).readContract({
        abi: COURPriceReaderAbi,
        address: chainCfg(chainId).priceReader,
        functionName: "tryUsd",
        args: [input.quote as `0x${string}`],
      })) as readonly [boolean, bigint, bigint];
      if (input.minute === 0) noCache(context); // "current price" key — never persisted
      if (!ok || priceX18 === 0n) return noCache(context), null;
      return priceX18;
    } catch {
      return noCache(context), null;
    }
  },
);
