import { createPublicClient, defineChain, http, type Chain, type PublicClient } from "viem";
import { DEFAULT_CHAIN_ID, requireActiveChain, requireChain } from "../chains/registry";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;

/**
 * RPC batching limits, measured on the public Elysium RPC (2026-12-19): JSON-RPC batches of 5–10 calls always pass;
 * 20 calls → 25 % fail, 40 → 75 %, 80 → 79 % (error -32017). Larger batches made reads fail SILENTLY (callers saw
 * "no price"). So: JSON-RPC batches ≤ 8 calls, and contract reads aggregated through Multicall3 (one eth_call).
 */
export const SAFE_TRANSPORT_BATCH = { batchSize: 8, wait: 16 } as const;
export const SAFE_CLIENT_BATCH = { multicall: { batchSize: 2048, wait: 16 } } as const;

/** viem Chain definition for any registry chain. */
const chainDefs = new Map<number, Chain>();
export function viemChain(chainId: number): Chain {
  const hit = chainDefs.get(chainId);
  if (hit) return hit;
  const c = requireChain(chainId);
  const def = defineChain({
    id: c.id,
    name: c.name,
    nativeCurrency: c.nativeCurrency,
    rpcUrls: { default: { http: c.rpcUrl ? [c.rpcUrl] : [] }, public: { http: c.rpcUrl ? [c.rpcUrl] : [] } },
    blockExplorers: c.explorer.url ? { default: { name: c.explorer.name, url: c.explorer.url } } : undefined,
    // canonical Multicall3 (code checked on Elysium): contract reads are aggregated into one eth_call
    contracts: { multicall3: { address: MULTICALL3 } },
  });
  chainDefs.set(chainId, def);
  return def;
}

/** Where reads go: the same-origin proxy in the browser, a server-side RPC on the server. */
function readUrl(chainId: number, publicRpc: string): string {
  if (typeof window !== "undefined") return `${window.location.origin}/api/rpc?chain=${chainId}`;
  return process.env[`RPC_URL_${chainId}`] || (chainId === 4663 ? process.env.RPC_URL : undefined) || publicRpc;
}

/** Read-only client for an ACTIVE chain (throws for chains COUR isn't live on). */
const clients = new Map<number, PublicClient>();
export function publicClientFor(chainId: number): PublicClient {
  const hit = clients.get(chainId);
  if (hit) return hit;
  const c = requireActiveChain(chainId);
  const client = createPublicClient({
    chain: viemChain(chainId),
    transport: http(readUrl(chainId, c.rpcUrl), { batch: SAFE_TRANSPORT_BATCH, retryCount: 2, timeout: 15_000 }),
    batch: SAFE_CLIENT_BATCH,
  }) as PublicClient;
  clients.set(chainId, client);
  return client;
}

// Back-compat: the default chain + client used by existing single-chain code.
export const robinhoodChain = viemChain(DEFAULT_CHAIN_ID);
export const publicClient: PublicClient = publicClientFor(DEFAULT_CHAIN_ID);
export const CHAIN_ID = DEFAULT_CHAIN_ID;
