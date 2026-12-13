import { DEFAULT_CHAIN_ID, requireActiveChain } from "@/lib/chains/registry";
import { NextResponse } from "next/server";
import { serverClientFor } from "@/lib/server/chain";
import { deployment } from "@/lib/chain/deployment";
import factoryAbiJson from "@/lib/chain/abi/COURFactory.json";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import type { Abi, Hex } from "viem";

const factoryAbi = factoryAbiJson as Abi;

// Live launch gating for the Oink chat's launch/pairing answers — read on-chain so
// the chatbot never hardcodes invite-only status or the pairable-stock set.
export const dynamic = "force-dynamic";

export async function GET() {
  let allowlistEnabled = true; // safe default (gated) on any RPC error
  try {
    allowlistEnabled = (await serverClientFor(DEFAULT_CHAIN_ID).readContract({
      address: requireActiveChain(DEFAULT_CHAIN_ID).contracts.factory,
      abi: factoryAbi,
      functionName: "launchAllowlistEnabled",
    })) as boolean;
  } catch {
    /* keep default */
  }
  // Pairable stocks = registry symbols (each is a real, on-chain stock token with a
  // liquid v3 pool). The stricter per-wallet launch allowlist is enforced on-chain.
  const pairs = STOCK_REGISTRY.map((s) => s.sym);
  return NextResponse.json(
    { allowlistEnabled, pairs },
    { headers: { "cache-control": "public, max-age=30, stale-while-revalidate=60" } },
  );
}
