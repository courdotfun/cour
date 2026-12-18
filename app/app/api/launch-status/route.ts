import { DEFAULT_CHAIN_ID, requireActiveChain } from "@/lib/chains/registry";
import { NextResponse } from "next/server";
import { serverClientFor } from "@/lib/server/chain";
import { factoryAbi } from "@/lib/chain/abi";
import { launchablePairAssets } from "@/lib/chains/registry";
import { pricedLaunchQuotes } from "@/lib/server/launchQuotes";

// Live launch status for the Oink chat's launch/pairing answers — read on-chain so the chatbot never
// hardcodes whether launches are open. The COUR Factory has no launch allowlist (anyone may launch while
// launches are open); `allowlistEnabled` stays in the response (always false) for existing clients.
export const dynamic = "force-dynamic";

export async function GET() {
  let launchesPaused: boolean | null = null; // null = unknown (RPC error) → clients say "unavailable"
  try {
    launchesPaused = (await serverClientFor(DEFAULT_CHAIN_ID).readContract({
      address: requireActiveChain(DEFAULT_CHAIN_ID).contracts.factory,
      abi: factoryAbi,
      functionName: "launchesPaused",
    })) as boolean;
  } catch {
    /* keep null */
  }
  // pair assets offered in the create form, and which of them have a USD price on COUR right now (null = read failed)
  const offered = launchablePairAssets(DEFAULT_CHAIN_ID);
  const priced = await pricedLaunchQuotes();
  const pairs = offered.map((a) => a.symbol);
  const usdPriced = priced === null ? null : offered.filter((a) => priced.includes(a.address.toLowerCase())).map((a) => a.symbol);
  return NextResponse.json(
    { launchesPaused, allowlistEnabled: false, pairs, usdPriced, anyErc20: true },
    { headers: { "cache-control": "public, max-age=30, stale-while-revalidate=60" } },
  );
}
