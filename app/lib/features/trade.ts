// Buy / sell COUR curve tokens via COURRouter. Quotes are on-chain; slippage +
// deadline applied client-side; ERC-20 approve handled before buy with stock.
// Multi-chain: every action takes the token's chainId (default: Robinhood) and runs the
// network guard first (wallet chain == session chain == chainId, else prompt/block).
import { erc20Abi, routerAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { DEFAULT_CHAIN_ID, requireActiveChain } from "../chains/registry";
import { quoteBuy, quoteSell, erc20Allowance } from "../data/onchain";
import type { Hex } from "../data/types";

export interface TradeQuote {
  amountOut: bigint;
  minOut: bigint;
  slippageBps: number;
}

function applySlippage(amountOut: bigint, slippageBps: number): bigint {
  return (amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
}

function deadlineFrom(secs: number): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + secs);
}

export async function previewBuy(token: Hex, stockIn: bigint, slippageBps = 100): Promise<TradeQuote> {
  const amountOut = await quoteBuy(token, stockIn);
  return { amountOut, minOut: applySlippage(amountOut, slippageBps), slippageBps };
}

export async function previewSell(token: Hex, tokensIn: bigint, slippageBps = 100): Promise<TradeQuote> {
  const amountOut = await quoteSell(token, tokensIn);
  return { amountOut, minOut: applySlippage(amountOut, slippageBps), slippageBps };
}

// Ensure the router can pull `amount` of `stock` (pair asset) from the connected wallet.
export async function ensureAllowance(stock: Hex, amount: bigint, chainId: number = DEFAULT_CHAIN_ID): Promise<Hex | null> {
  const { contracts } = requireActiveChain(chainId);
  const { address } = await guardAction({ chainId, to: stock, label: "Approve pair asset" });
  const current = await erc20Allowance(stock, address, contracts.router, chainId);
  if (current >= amount) return null;
  const wc = requireWalletClient();
  const hash = await wc.writeContract({
    address: stock,
    abi: erc20Abi,
    functionName: "approve",
    args: [contracts.router, amount],
    account: address,
    chain: null,
  });
  await publicClientFor(chainId).waitForTransactionReceipt({ hash });
  return hash;
}

export async function buy(
  token: Hex,
  stock: Hex,
  stockIn: bigint,
  minOut: bigint,
  deadlineSecs = 1200,
  chainId: number = DEFAULT_CHAIN_ID,
): Promise<Hex> {
  const { contracts } = requireActiveChain(chainId);
  await ensureAllowance(stock, stockIn, chainId);
  const { address } = await guardAction({ chainId, to: contracts.router, label: "Buy" });
  const wc = requireWalletClient();
  const hash = await wc.writeContract({
    address: contracts.router,
    abi: routerAbi,
    functionName: "buy",
    args: [token, stockIn, minOut, deadlineFrom(deadlineSecs)],
    account: address,
    chain: null,
  });
  await publicClientFor(chainId).waitForTransactionReceipt({ hash });
  return hash;
}

export async function buyWithETH(
  token: Hex,
  ethIn: bigint,
  minOut: bigint,
  deadlineSecs = 1200,
  chainId: number = DEFAULT_CHAIN_ID,
): Promise<Hex> {
  const { contracts } = requireActiveChain(chainId);
  const { address } = await guardAction({ chainId, to: contracts.router, label: "Buy with ETH" });
  const wc = requireWalletClient();
  const hash = await wc.writeContract({
    address: contracts.router,
    abi: routerAbi,
    functionName: "buyWithETH",
    args: [token, minOut, deadlineFrom(deadlineSecs)],
    value: ethIn,
    account: address,
    chain: null,
  });
  await publicClientFor(chainId).waitForTransactionReceipt({ hash });
  return hash;
}

export async function sell(
  token: Hex,
  tokensIn: bigint,
  minOut: bigint,
  deadlineSecs = 1200,
  chainId: number = DEFAULT_CHAIN_ID,
): Promise<Hex> {
  const { contracts } = requireActiveChain(chainId);
  const publicClient = publicClientFor(chainId);
  // The COUR token must approve the router to pull tokens.
  const g = await guardAction({ chainId, to: token, label: "Approve token" });
  const current = await erc20Allowance(token, g.address, contracts.router, chainId);
  if (current < tokensIn) {
    const wc0 = requireWalletClient();
    const ah = await wc0.writeContract({
      address: token,
      abi: erc20Abi,
      functionName: "approve",
      args: [contracts.router, tokensIn],
      account: g.address,
      chain: null,
    });
    await publicClient.waitForTransactionReceipt({ hash: ah });
  }
  const { address } = await guardAction({ chainId, to: contracts.router, label: "Sell" });
  const wc = requireWalletClient();
  const hash = await wc.writeContract({
    address: contracts.router,
    abi: routerAbi,
    functionName: "sell",
    args: [token, tokensIn, minOut, deadlineFrom(deadlineSecs)],
    account: address,
    chain: null,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}
