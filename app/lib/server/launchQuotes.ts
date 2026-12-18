import "server-only";
import { createPublicClient, http } from "viem";
import { priceReaderAbi } from "@/lib/chain/abi";
import { DEFAULT_CHAIN_ID, launchablePairAssets, requireActiveChain } from "@/lib/chains/registry";

let pqCache: { at: number; v: string[] } | null = null;
let pqClient: ReturnType<typeof createPublicClient> | null = null;

/** Pair assets the Factory prices in USD right now (COURPriceReader.tryUsd) — lowercase addresses. A launch with one
 *  starts at the contract's USD start market cap; any other pair asset needs the creator's start market cap.
 *  Read with a dedicated UNBATCHED client: the shared clients merge concurrent reads into one large JSON-RPC batch,
 *  which the public RPC can refuse. A read that errors is never cached as "unpriced": the last good answer is kept,
 *  and with none, null is returned (unknown — never shown as "no USD price"). Shared by /v8doc and /api/launch-status. */
export async function pricedLaunchQuotes(): Promise<string[] | null> {
  if (pqCache && Date.now() - pqCache.at < 60_000) return pqCache.v;
  const c = requireActiveChain(DEFAULT_CHAIN_ID);
  pqClient ??= createPublicClient({ transport: http(process.env[`RPC_URL_${DEFAULT_CHAIN_ID}`] || c.rpcUrl, { retryCount: 2, timeout: 10_000 }) });
  const v: string[] = [];
  try {
    for (const a of launchablePairAssets(DEFAULT_CHAIN_ID)) {
      const [ok, px] = (await pqClient.readContract({ address: c.contracts.priceReader, abi: priceReaderAbi, functionName: "tryUsd", args: [a.address] })) as readonly [boolean, bigint, bigint];
      if (ok && px > 0n) v.push(a.address.toLowerCase());
    }
  } catch {
    return pqCache?.v ?? null;
  }
  pqCache = { at: Date.now(), v };
  return v;
}
