import "server-only";
import { createPublicClient, http, type Hex } from "viem";
import { robinhoodChain, viemChain } from "@/lib/chain/client";
import { DEFAULT_CHAIN_ID, requireChain } from "@/lib/chains/registry";
import { indexerJson } from "./indexer";

const RPC =
  process.env.RPC_URL ??
  process.env.NEXT_PUBLIC_RPC_URL ??
  "https://rpc.mainnet.chain.robinhood.com";

// Server-side read client (may use a private RPC via RPC_URL).
export const serverClient = createPublicClient({
  chain: robinhoodChain,
  transport: http(RPC, { batch: true }),
});

const tokenCreatorAbi = [
  { type: "function", name: "creator", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;

/** Server read client for an active chain (RPC_URL_<id> overrides the registry RPC). */
const serverClients = new Map<number, ReturnType<typeof createPublicClient>>();
export function serverClientFor(chainId: number) {
  // serverClient is the ROBINHOOD client (RPC_URL); every other chain (incl. Elysium when it is the
  // default network) gets its own client on RPC_URL_<id> or the registry RPC
  if (chainId === 4663) return serverClient;
  const hit = serverClients.get(chainId);
  if (hit) return hit;
  const c = requireChain(chainId); // read-only client: known chains (Elysium HYPE price before COUR is live there)
  const client = createPublicClient({
    chain: viemChain(chainId),
    transport: http(process.env[`RPC_URL_${chainId}`] ?? c.rpcUrl, { batch: true }),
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
