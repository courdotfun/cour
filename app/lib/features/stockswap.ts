// Buy / sell the underlying STOCK tokens (NVDA, ...) with ETH or USDG via
// Uniswap SwapRouter02 exactInputSingle. Used by the stock pages and by the
// Launch flow when a user only holds ETH and needs stock for the initial buy.
import { erc20Abi, swapRouter02Abi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { DEFAULT_CHAIN_ID, requireActiveChain } from "../chains/registry";
import { erc20Allowance } from "../data/onchain";
import type { Hex } from "../data/types";

/** Uniswap SwapRouter02 + WETH for `chainId` (registry `extra`). */
function swapAddrs(chainId: number): { router: Hex; weth: Hex } {
  const c = requireActiveChain(chainId);
  if (!c.extra.v3SwapRouter02 || !c.extra.weth) throw new Error(`Swaps are not available on ${c.name}`);
  return { router: c.extra.v3SwapRouter02, weth: c.extra.weth };
}
const DEFAULT_FEE = 3000; // 0.3% pool tier; adjust per-pool as needed.

function deadlineUnused() {
  // SwapRouter02 dropped the deadline arg from exactInputSingle params.
}

export interface StockSwapResult {
  txHash: Hex;
  amountOut: bigint;
}

// ETH -> stock (via WETH). amountOutMin from a caller-supplied quote + slippage.
export async function swapEthForStock(
  stock: Hex,
  ethIn: bigint,
  amountOutMin: bigint,
  fee = DEFAULT_FEE,
  chainId: number = DEFAULT_CHAIN_ID,
): Promise<StockSwapResult> {
  const { router: ROUTER, weth } = swapAddrs(chainId);
  const publicClient = publicClientFor(chainId);
  const { address } = await guardAction({ chainId, to: ROUTER, label: "Swap ETH for pair asset" });
  const wc = requireWalletClient();
  const hash = await wc.writeContract({
    address: ROUTER,
    abi: swapRouter02Abi,
    functionName: "exactInputSingle",
    args: [
      {
        tokenIn: weth,
        tokenOut: stock,
        fee,
        recipient: address,
        amountIn: ethIn,
        amountOutMinimum: amountOutMin,
        sqrtPriceLimitX96: 0n,
      },
    ],
    value: ethIn,
    account: address,
    chain: null,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  void receipt;
  return { txHash: hash, amountOut: amountOutMin };
}

// ERC20 -> stock (e.g. USDG -> NVDA). Approves the router if needed.
export async function swapTokenForStock(
  tokenIn: Hex,
  stock: Hex,
  amountIn: bigint,
  amountOutMin: bigint,
  fee = DEFAULT_FEE,
  chainId: number = DEFAULT_CHAIN_ID,
): Promise<StockSwapResult> {
  const { router: ROUTER } = swapAddrs(chainId);
  const publicClient = publicClientFor(chainId);
  const g = await guardAction({ chainId, to: tokenIn, label: "Approve token" });
  const address = g.address;
  const current = await erc20Allowance(tokenIn, address, ROUTER, chainId);
  if (current < amountIn) {
    const wc0 = requireWalletClient();
    const ah = await wc0.writeContract({
      address: tokenIn,
      abi: erc20Abi,
      functionName: "approve",
      args: [ROUTER, amountIn],
      account: address,
      chain: null,
    });
    await publicClient.waitForTransactionReceipt({ hash: ah });
  }
  await guardAction({ chainId, to: ROUTER, label: "Swap for pair asset" });
  const wc = requireWalletClient();
  const hash = await wc.writeContract({
    address: ROUTER,
    abi: swapRouter02Abi,
    functionName: "exactInputSingle",
    args: [
      {
        tokenIn,
        tokenOut: stock,
        fee,
        recipient: address,
        amountIn,
        amountOutMinimum: amountOutMin,
        sqrtPriceLimitX96: 0n,
      },
    ],
    account: address,
    chain: null,
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return { txHash: hash, amountOut: amountOutMin };
}
