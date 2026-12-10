import { createPublicClient, defineChain, http, type Chain, type PublicClient } from "viem";
import { DEFAULT_CHAIN_ID, requireActiveChain, requireChain } from "../chains/registry";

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
    transport: http(readUrl(chainId, c.rpcUrl), { batch: { batchSize: 40, wait: 16 }, retryCount: 2, timeout: 15_000 }),
  }) as PublicClient;
  clients.set(chainId, client);
  return client;
}

// Back-compat: the default (Robinhood) chain + client used by existing single-chain code.
export const robinhoodChain = viemChain(DEFAULT_CHAIN_ID);
export const publicClient: PublicClient = publicClientFor(DEFAULT_CHAIN_ID);
export const CHAIN_ID = DEFAULT_CHAIN_ID;
