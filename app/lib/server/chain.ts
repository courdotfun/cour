import "server-only";
import { createPublicClient, http, type Hex } from "viem";
import { SAFE_CLIENT_BATCH, SAFE_TRANSPORT_BATCH, viemChain } from "@/lib/chain/client";
import { DEFAULT_CHAIN_ID, requireChain } from "@/lib/chains/registry";
import { indexerJson } from "./indexer";


const tokenCreatorAbi = [
  { type: "function", name: "creator", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;

/** Server read client for an active chain (RPC_URL_<id> overrides the registry RPC). */
const serverClients = new Map<number, ReturnType<typeof createPublicClient>>();
export function serverClientFor(chainId: number) {
  // one client per chain on RPC_URL_<id> or the registry RPC (safe batching: see lib/chain/client.ts)
  const hit = serverClients.get(chainId);
  if (hit) return hit;
  const c = requireChain(chainId); // read-only client: known chains (Elysium HYPE price before COUR is live there)
  const client = createPublicClient({
    chain: viemChain(chainId),
    transport: http(process.env[`RPC_URL_${chainId}`] ?? c.rpcUrl, { batch: SAFE_TRANSPORT_BATCH, retryCount: 2, timeout: 15_000 }),
    batch: SAFE_CLIENT_BATCH,
  });
  serverClients.set(chainId, client);
  return client;
}

/** On-chain creator of a COUR token on `chainId`. Prefers the indexer, falls back to the token contract. */
export async function getTokenCreator(token: string, chainId: number = DEFAULT_CHAIN_ID): Promise<string | null> {
  const t = await indexerJson<{ creator?: string }>(`/token/${token.toLowerCase()}?chainId=${chainId}`);
  if (t?.creator) return t.creator.toLowerCase();
  try {
    const c = await serverClientFor(chainId).readContract({
      address: token as Hex,
      abi: tokenCreatorAbi,
      functionName: "creator",
    });
    return (c as string).toLowerCase();
  } catch {
    return null;
  }
}
