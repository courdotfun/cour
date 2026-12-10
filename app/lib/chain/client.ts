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

/** Read-only client for an ACTIVE chain (throws for chains COUR isn't live on). */
const clients = new Map<number, PublicClient>();
export function publicClientFor(chainId: number): PublicClient {
  const hit = clients.get(chainId);
  if (hit) return hit;
  const c = requireActiveChain(chainId);
  const client = createPublicClient({ chain: viemChain(chainId), transport: http(c.rpcUrl, { batch: true }) }) as PublicClient;
  clients.set(chainId, client);
  return client;
}

// Back-compat: the default (Robinhood) chain + client used by existing single-chain code.
export const robinhoodChain = viemChain(DEFAULT_CHAIN_ID);
export const publicClient: PublicClient = publicClientFor(DEFAULT_CHAIN_ID);
export const CHAIN_ID = DEFAULT_CHAIN_ID;
