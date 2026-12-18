import "server-only";
import { getChain } from "@/lib/chains/registry";
import { serverClientFor } from "./chain";
import { noteReadError } from "./readErrors";

const poolAbi = [
  { type: "function", name: "slot0", stateMutability: "view", inputs: [], outputs: [{ type: "uint160" }, { type: "int24" }, { type: "uint16" }, { type: "uint16" }, { type: "uint16" }, { type: "uint8" }, { type: "bool" }] },
  { type: "function", name: "token0", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
] as const;

/** Native coin USD price (spot) from the chain's wrapped-native / 6-dec stable v3 pool
 *  (registry extra.nativeUsdPool). null when unavailable — never a guess. */
export async function nativeUsd(chainId: number): Promise<number | null> {
  const c = getChain(chainId);
  const pool = c?.extra.nativeUsdPool, weth = c?.extra.weth;
  if (!pool || !weth) return null;
  try {
    const pc = serverClientFor(chainId);
    const [s0, t0] = await Promise.all([
      pc.readContract({ address: pool, abi: poolAbi, functionName: "slot0" }),
      pc.readContract({ address: pool, abi: poolAbi, functionName: "token0" }),
    ]);
    const p = (Number(s0[0]) / 2 ** 96) ** 2; // token1 raw per token0 raw
    const wethIs0 = String(t0).toLowerCase() === weth.toLowerCase();
    return wethIs0 ? p * 1e12 : p > 0 ? 1e12 / p : null;
  } catch (e) {
    noteReadError(`native USD price (chain ${chainId})`, e);
    return null;
  }
}
