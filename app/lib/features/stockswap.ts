// Stock tokens (pair assets such as NVDA) bought / sold with the native coin through the
// chain's Uniswap v3 SwapRouter02 — the same route COURRouter.buyWithETH uses on-chain:
// path = COURRouter.ethInPath(stock) (WETH → … → stock). Sell = that path reversed, then
// unwrapWETH9 so the wallet receives native ETH. Quotes: v3 QuoterV2.quoteExactInput.
import { encodeFunctionData, concat, pad, toHex } from "viem";
import { routerAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { requireActiveChain } from "../chains/registry";
import type { Hex } from "../data/types";
import { decodeV3Path, v3QuoterAbi } from "./quote";
import { ensureAllowance, waitOk, deadlineFrom, DEFAULT_DEADLINE_SECS, type OnPhase } from "./trade";
import { userError } from "../ui/errors";

const swapRouter02Abi = [
  {
    type: "function", name: "exactInput", stateMutability: "payable",
    inputs: [{ name: "params", type: "tuple", components: [
      { name: "path", type: "bytes" }, { name: "recipient", type: "address" },
      { name: "amountIn", type: "uint256" }, { name: "amountOutMinimum", type: "uint256" },
    ] }],
    outputs: [{ name: "amountOut", type: "uint256" }],
  },
  { type: "function", name: "unwrapWETH9", stateMutability: "payable", inputs: [{ name: "amountMinimum", type: "uint256" }, { name: "recipient", type: "address" }], outputs: [] },
  { type: "function", name: "multicall", stateMutability: "payable", inputs: [{ name: "deadline", type: "uint256" }, { name: "data", type: "bytes[]" }], outputs: [{ name: "results", type: "bytes[]" }] },
] as const;

/** SwapRouter02 "this contract" sentinel recipient (Constants.ADDRESS_THIS). */
const ADDRESS_THIS = "0x0000000000000000000000000000000000000002" as Hex;

export type StockSide = "buy" | "sell";

async function buyPath(chainId: number, stock: Hex): Promise<Hex> {
  const c = requireActiveChain(chainId);
  const p = (await publicClientFor(chainId).readContract({ address: c.contracts.router, abi: routerAbi, functionName: "ethInPath", args: [stock] })) as Hex;
  if (!p || p === "0x") throw userError("This stock token can't be swapped with ETH right now.");
  return p;
}

function reversePath(path: Hex): Hex {
  const { tokens, fees } = decodeV3Path(path);
  const t = [...tokens].reverse(), f = [...fees].reverse();
  const parts: Hex[] = [t[0]];
  for (let i = 0; i < f.length; i++) parts.push(pad(toHex(f[i]), { size: 3 }), t[i + 1]);
  return concat(parts);
}

export async function stockPath(chainId: number, stock: Hex, side: StockSide): Promise<Hex> {
  const p = await buyPath(chainId, stock);
  return side === "buy" ? p : reversePath(p);
}

/** Exact-input quote: buy = native in → stock out; sell = stock in → native out. */
export async function quoteStock(chainId: number, stock: Hex, side: StockSide, amountIn: bigint): Promise<bigint> {
  const c = requireActiveChain(chainId);
  if (!c.extra.v3QuoterV2) throw userError("Stock swaps aren't available on this network yet.");
  const path = await stockPath(chainId, stock, side);
  const { result } = await publicClientFor(chainId).simulateContract({ address: c.extra.v3QuoterV2, abi: v3QuoterAbi, functionName: "quoteExactInput", args: [path, amountIn] });
  return (result as readonly [bigint, ...unknown[]])[0];
}

export async function swapStock(a: { chainId: number; stock: Hex; side: StockSide; amountIn: bigint; minOut: bigint; deadlineSecs?: number; onPhase?: OnPhase }): Promise<Hex> {
  const c = requireActiveChain(a.chainId);
  const router = c.extra.v3SwapRouter02;
  if (!router) throw userError("Stock swaps aren't available on this network yet.");
  const path = await stockPath(a.chainId, a.stock, a.side);
  const g = await guardAction({ chainId: a.chainId, to: router, label: a.side === "buy" ? "Buy" : "Sell" });
  if (a.side === "sell") await ensureAllowance(a.chainId, a.stock, g.address, router, a.amountIn, a.onPhase);
  const deadline = deadlineFrom(a.deadlineSecs ?? DEFAULT_DEADLINE_SECS);
  const calls: Hex[] =
    a.side === "buy"
      ? [encodeFunctionData({ abi: swapRouter02Abi, functionName: "exactInput", args: [{ path, recipient: g.address, amountIn: a.amountIn, amountOutMinimum: a.minOut }] })]
      : [
          encodeFunctionData({ abi: swapRouter02Abi, functionName: "exactInput", args: [{ path, recipient: ADDRESS_THIS, amountIn: a.amountIn, amountOutMinimum: a.minOut }] }),
          encodeFunctionData({ abi: swapRouter02Abi, functionName: "unwrapWETH9", args: [a.minOut, g.address] }),
        ];
  const value = a.side === "buy" ? a.amountIn : 0n;
  // simulate first: a revert becomes a friendly message without spending gas
  await publicClientFor(a.chainId).simulateContract({ address: router, abi: swapRouter02Abi, functionName: "multicall", args: [deadline, calls], value, account: g.address });
  a.onPhase?.("confirm");
  const hash = await requireWalletClient().writeContract({ address: router, abi: swapRouter02Abi, functionName: "multicall", args: [deadline, calls], value, account: g.address, chain: null });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  a.onPhase?.("done", { hash });
  return hash;
}
