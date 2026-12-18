// Small on-chain read helpers shared by the client features and server routes. Every value is a contract read —
// never estimated; a value that cannot be read is `null`, never a guess.
import { erc20Abi, priceReaderAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { DEFAULT_CHAIN_ID, requireActiveChain } from "../chains/registry";
import type { Hex } from "./types";

export async function erc20Allowance(token: Hex, owner: Hex, spender: Hex, chainId: number = DEFAULT_CHAIN_ID): Promise<bigint> {
  return (await publicClientFor(chainId).readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [owner, spender] })) as bigint;
}

export async function erc20Balance(token: Hex, owner: Hex, chainId: number = DEFAULT_CHAIN_ID): Promise<bigint> {
  return (await publicClientFor(chainId).readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] })) as bigint;
}

/**
 * USD per WHOLE unit of a quote asset from COURPriceReader.tryUsd (the price source the Factory uses at launch;
 * USDC = $1). null = the asset has no USD route or its guard fails right now (the UI then shows quote units only).
 */
export async function quoteUsd(asset: Hex, chainId: number = DEFAULT_CHAIN_ID): Promise<number | null> {
  try {
    const { contracts } = requireActiveChain(chainId);
    const [ok, priceX18] = (await publicClientFor(chainId).readContract({
      address: contracts.priceReader,
      abi: priceReaderAbi,
      functionName: "tryUsd",
      args: [asset],
    })) as readonly [boolean, bigint, bigint];
    return ok && priceX18 > 0n ? Number(priceX18) / 1e18 : null;
  } catch {
    return null;
  }
}
