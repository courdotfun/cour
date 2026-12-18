import { DEFAULT_CHAIN_ID, requireActiveChain } from "@/lib/chains/registry";
import { NextResponse } from "next/server";
import { serverClientFor } from "@/lib/server/chain";
import { factoryAbi } from "@/lib/chain/abi";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";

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
  const pairs = STOCK_REGISTRY.map((s) => s.sym);
  return NextResponse.json(
    { launchesPaused, allowlistEnabled: false, pairs },
    { headers: { "cache-control": "public, max-age=30, stale-while-revalidate=60" } },
  );
}
