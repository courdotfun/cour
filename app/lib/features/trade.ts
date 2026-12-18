// Buy / sell COUR tokens through the official Uniswap Universal Router (V4_SWAP on the token's one v4 pool — the
// bonding curve before graduation and the locked LP after both live in that pool, behind COURHook). Tokens move via
// Permit2. Every action runs the network guard first (wallet chain == session chain == token chain, else switch +
// re-sign, else block). Swaps are sent with a gas buffer (see swapGasLimit).
import { erc20Abi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { requireActiveChain } from "../chains/registry";
import { erc20Allowance } from "../data/onchain";
import type { Hex } from "../data/types";
import { encodeSingleSwap, ensurePermit2, swapGasLimit } from "./permit2";
import { loadMarket } from "./quote";
import { nativeToAsset } from "./v4swap";

export type TxPhase = "approve" | "approving" | "confirm" | "pending" | "done";
export type OnPhase = (phase: TxPhase, info?: { hash?: Hex }) => void;

export const DEFAULT_DEADLINE_SECS = 20 * 60;

export function deadlineFrom(secs: number): bigint {
  return BigInt(Math.floor(Date.now() / 1000) + secs);
}

export async function waitOk(chainId: number, hash: Hex): Promise<void> {
  const r = await publicClientFor(chainId).waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw Object.assign(new Error("Transaction reverted"), { hash });
}

/** Approve `spender` for `amount` of `asset` if the current allowance is lower (plain ERC-20, e.g. the Factory). */
export async function ensureAllowance(chainId: number, asset: Hex, owner: Hex, spender: Hex, amount: bigint, on?: OnPhase): Promise<Hex | null> {
  const current = await erc20Allowance(asset, owner, spender, chainId);
  if (current >= amount) return null;
  on?.("approve");
  await guardAction({ chainId, to: asset, label: "Approve" });
  const hash = await requireWalletClient().writeContract({
    address: asset,
    abi: erc20Abi,
    functionName: "approve",
    args: [spender, amount],
    account: owner,
    chain: null,
  });
  on?.("approving", { hash });
  await waitOk(chainId, hash);
  return hash;
}

export interface TradeArgs {
  chainId: number;
  token: Hex;
  minOut: bigint;
  deadlineSecs?: number;
  onPhase?: OnPhase;
  onStep?: (label: string) => void;
}

/** One exact-input swap in the token's pool (`buy` = quote → token). */
async function swap(a: TradeArgs & { buy: boolean; amountIn: bigint }): Promise<Hex> {
  const { contracts } = requireActiveChain(a.chainId);
  const m = await loadMarket(a.chainId, a.token);
  const asset = a.buy ? m.stock : a.token;
  const label = a.buy ? "Buy" : "Sell";
  const g = await guardAction({ chainId: a.chainId, to: contracts.universalRouter, label });
  await ensurePermit2({ chainId: a.chainId, asset, owner: g.address, amount: a.amountIn, onPhase: a.onPhase, onStep: a.onStep });
  await guardAction({ chainId: a.chainId, to: contracts.universalRouter, label });
  const data = encodeSingleSwap({
    key: m.key,
    zeroForOne: a.buy ? !m.tokenIsZero : m.tokenIsZero,
    amountIn: a.amountIn,
    minOut: a.minOut,
    deadline: deadlineFrom(a.deadlineSecs ?? DEFAULT_DEADLINE_SECS),
  });
  const gas = await swapGasLimit(a.chainId, { account: g.address, to: contracts.universalRouter, data });
  a.onStep?.(label);
  a.onPhase?.("confirm");
  const hash = await requireWalletClient().sendTransaction({ to: contracts.universalRouter, data, value: 0n, gas, account: g.address, chain: null });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  a.onPhase?.("done", { hash });
  return hash;
}

/** Buy with the token's quote asset. */
export async function buy(a: TradeArgs & { stock: Hex; stockIn: bigint }): Promise<Hex> {
  return swap({ ...a, buy: true, amountIn: a.stockIn });
}

/**
 * Buy with native HYPE: (1) HYPE → the quote asset (WHYPE.deposit, or a Universal Router swap on the quote's v4
 * route with its own minimum), (2) buy with the amount actually received. Two transactions.
 * `quoteMinOut` = minimum quote asset from step 1; `minOut` = minimum tokens from step 2 for the QUOTED quote amount —
 * scaled down if step 1 delivered less (still above `quoteMinOut`).
 */
export async function buyWithETH(a: TradeArgs & { ethIn: bigint; quoteIn: bigint; quoteMinOut?: bigint }): Promise<Hex> {
  const m = await loadMarket(a.chainId, a.token);
  const quoteMinOut = a.quoteMinOut ?? a.quoteIn;
  const { received } = await nativeToAsset({ chainId: a.chainId, asset: m.stock, amountIn: a.ethIn, minOut: quoteMinOut, onPhase: a.onPhase });
  const minOut = received >= a.quoteIn ? a.minOut : (a.minOut * received) / a.quoteIn;
  return swap({ ...a, buy: true, amountIn: received, minOut });
}

/** Sell tokens; proceeds are paid in the token's quote asset. */
export async function sell(a: TradeArgs & { tokensIn: bigint }): Promise<Hex> {
  return swap({ ...a, buy: false, amountIn: a.tokensIn });
}
