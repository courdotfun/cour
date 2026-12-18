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

/** A read that FAILED (RPC error) — distinct from "no USD price". Callers must show it as an error. */
export class PriceReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PriceReadError";
  }
}

/**
 * USD per WHOLE unit of a quote asset from COURPriceReader.tryUsd (the price source the Factory uses at launch;
 * USDC = $1). null = the asset has no USD price on COUR (no route, or its guard fails) — the UI then shows quote
 * units. A failed READ throws PriceReadError: it is never turned into "no price".
 */
export async function quoteUsd(asset: Hex, chainId: number = DEFAULT_CHAIN_ID): Promise<number | null> {
  const { contracts } = requireActiveChain(chainId);
  let r: readonly [boolean, bigint, bigint];
  try {
    r = (await publicClientFor(chainId).readContract({
      address: contracts.priceReader,
      abi: priceReaderAbi,
      functionName: "tryUsd",
      args: [asset],
    })) as readonly [boolean, bigint, bigint];
  } catch (e) {
    throw new PriceReadError(`USD price of ${asset} could not be read: ${(e as { shortMessage?: string })?.shortMessage ?? String(e)}`);
  }
  return r[0] && r[1] > 0n ? Number(r[1]) / 1e18 : null;
}
