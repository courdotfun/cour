// Buy / sell COUR tokens via COURRouter (curve before graduation, v4 pool after — the
// router routes it). Every action runs the network guard first (wallet chain == session
// chain == token chain, else switch + re-sign, else block). Pair-asset / token spending
// uses a plain ERC-20 approve to the router (the frozen router has no Permit2 path).
import { erc20Abi, routerAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { requireActiveChain } from "../chains/registry";
import { erc20Allowance } from "../data/onchain";
import type { Hex } from "../data/types";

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

/** Approve `spender` for `amount` of `asset` if the current allowance is lower. */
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
}

/** Buy with the pair asset (e.g. NVDA). */
export async function buy(a: TradeArgs & { stock: Hex; stockIn: bigint }): Promise<Hex> {
  const { contracts } = requireActiveChain(a.chainId);
  const g = await guardAction({ chainId: a.chainId, to: contracts.router, label: "Buy" });
  await ensureAllowance(a.chainId, a.stock, g.address, contracts.router, a.stockIn, a.onPhase);
  await guardAction({ chainId: a.chainId, to: contracts.router, label: "Buy" });
  a.onPhase?.("confirm");
  const hash = await requireWalletClient().writeContract({
    address: contracts.router,
    abi: routerAbi,
    functionName: "buy",
    args: [a.token, a.stockIn, a.minOut, deadlineFrom(a.deadlineSecs ?? DEFAULT_DEADLINE_SECS)],
    account: g.address,
    chain: null,
  });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  a.onPhase?.("done", { hash });
  return hash;
}

/** Buy with native ETH (router swaps ETH → pair asset via its configured v3 path). */
export async function buyWithETH(a: TradeArgs & { ethIn: bigint }): Promise<Hex> {
  const { contracts } = requireActiveChain(a.chainId);
  const g = await guardAction({ chainId: a.chainId, to: contracts.router, label: "Buy with ETH" });
  a.onPhase?.("confirm");
  const hash = await requireWalletClient().writeContract({
    address: contracts.router,
    abi: routerAbi,
    functionName: "buyWithETH",
    args: [a.token, a.minOut, deadlineFrom(a.deadlineSecs ?? DEFAULT_DEADLINE_SECS)],
    value: a.ethIn,
    account: g.address,
    chain: null,
  });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  a.onPhase?.("done", { hash });
  return hash;
}

/** Sell tokens; proceeds are paid in the token's pair asset. */
export async function sell(a: TradeArgs & { tokensIn: bigint }): Promise<Hex> {
  const { contracts } = requireActiveChain(a.chainId);
  const g = await guardAction({ chainId: a.chainId, to: contracts.router, label: "Sell" });
  await ensureAllowance(a.chainId, a.token, g.address, contracts.router, a.tokensIn, a.onPhase);
  await guardAction({ chainId: a.chainId, to: contracts.router, label: "Sell" });
  a.onPhase?.("confirm");
  const hash = await requireWalletClient().writeContract({
    address: contracts.router,
    abi: routerAbi,
    functionName: "sell",
    args: [a.token, a.tokensIn, a.minOut, deadlineFrom(a.deadlineSecs ?? DEFAULT_DEADLINE_SECS)],
    account: g.address,
    chain: null,
  });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  a.onPhase?.("done", { hash });
  return hash;
}
