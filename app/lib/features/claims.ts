// Fee claims + buyback execution via COURFeeVault.
//  - claim(token)        creator fees (CREATOR mode)
//  - claimHolder(token)  holder dividends (HOLDERS mode)
//  - executeBuyback(..)  modes 2/3, guarded by min $50 / TWAP on-chain
//  - claimPlatform(stock) owner only (admin dashboard)
// Multi-chain: each call targets the token's chain and runs the network guard first.
import { feeVaultAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { DEFAULT_CHAIN_ID, requireActiveChain } from "../chains/registry";
import type { Hex } from "../data/types";

async function send(chainId: number, label: string, functionName: string, args: readonly unknown[]): Promise<Hex> {
  const { contracts } = requireActiveChain(chainId);
  const { address } = await guardAction({ chainId, to: contracts.feeVault, label });
  const wc = requireWalletClient();
  const hash = await wc.writeContract({
    address: contracts.feeVault,
    abi: feeVaultAbi,
    functionName: functionName as any,
    args: args as any,
    account: address,
    chain: null,
  });
  await publicClientFor(chainId).waitForTransactionReceipt({ hash });
  return hash;
}

export const claimCreator = (token: Hex, chainId = DEFAULT_CHAIN_ID) => send(chainId, "Claim creator fees", "claim", [token]);
export const claimHolder = (token: Hex, chainId = DEFAULT_CHAIN_ID) => send(chainId, "Claim holder rewards", "claimHolder", [token]);
export const claimPlatform = (stock: Hex, chainId = DEFAULT_CHAIN_ID) => send(chainId, "Claim platform fees", "claimPlatform", [stock]);

// maxStockIn caps the buyback spend; minTokensOut is slippage protection.
export const executeBuyback = (token: Hex, maxStockIn: bigint, minTokensOut: bigint, chainId = DEFAULT_CHAIN_ID) =>
  send(chainId, "Execute buyback", "executeBuyback", [token, maxStockIn, minTokensOut]);
