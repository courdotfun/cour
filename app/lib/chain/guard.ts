"use client";

// Network guard — runs before EVERY on-chain action (launch, buy/sell, approve, claim,
// send). Enforces walletChainId == sessionChainId == target chainId:
//   1. wallet connected
//   2. target chain is a live COUR chain (registry), else BLOCK
//   3. wallet's LIVE chain == target, else prompt switch/add and re-verify (BLOCK on fail)
//   4. signed session for (this wallet, target chain), else prompt SIWE re-sign
// Returns what the tx UI shows: network badge + the exact contract being called.
import { getWallet, ensureChain, walletChainId, connect } from "./wallet";
import { getClientSession, siweSignIn } from "../auth-client";
import { requireActiveChain, type ChainConfig, type CourContracts } from "../chains/registry";

export class NetworkGuardError extends Error {
  constructor(
    message: string,
    public code: "no_wallet" | "chain_inactive" | "wrong_network" | "not_signed",
  ) {
    super(message);
  }
}

export interface GuardedTarget {
  chain: ChainConfig & { contracts: CourContracts };
  address: `0x${string}`;
  /** contract the wallet will be asked to call */
  to: `0x${string}`;
  label: string;
}

/** Listeners for the tx UI (network badge + target contract), e.g. TxTarget component. */
const targetListeners = new Set<(t: GuardedTarget | null) => void>();
export function onTxTarget(cb: (t: GuardedTarget | null) => void): () => void {
  targetListeners.add(cb);
  return () => targetListeners.delete(cb);
}
export function clearTxTarget() {
  for (const l of targetListeners) l(null);
}

export async function guardAction(opts: {
  chainId: number;
  to: `0x${string}` | ((c: CourContracts) => `0x${string}`);
  label: string;
}): Promise<GuardedTarget> {
  // 2. chain must be live (check before prompting anything)
  let chain;
  try {
    chain = requireActiveChain(opts.chainId);
  } catch (e) {
    throw new NetworkGuardError((e as Error).message, "chain_inactive");
  }
  // 1. wallet
  let w = getWallet();
  if (!w.address || !w.provider) {
    const eth = typeof window !== "undefined" ? (window as any).ethereum : null;
    if (!eth) throw new NetworkGuardError("Connect a wallet first", "no_wallet");
    w = await connect(eth);
  }
  const address = w.address!;
  // 3. live wallet network
  if ((await walletChainId()) !== chain.id) {
    try {
      await ensureChain(chain.id);
    } catch {
      throw new NetworkGuardError(`Switch your wallet to ${chain.name} to continue.`, "wrong_network");
    }
  }
  // 4. signed session bound to (wallet, chain)
  const s = await getClientSession();
  if (!s || s.chainId !== chain.id || s.address !== address.toLowerCase()) {
    try {
      await siweSignIn(chain.id);
    } catch {
      throw new NetworkGuardError(`Sign in on ${chain.name} to continue.`, "not_signed");
    }
  }
  // Re-check after the prompts: the user may have switched again meanwhile.
  if ((await walletChainId()) !== chain.id) {
    throw new NetworkGuardError(`Your wallet left ${chain.name}. Switch back and try again.`, "wrong_network");
  }
  const to = typeof opts.to === "function" ? opts.to(chain.contracts) : opts.to;
  const target: GuardedTarget = { chain, address, to, label: opts.label };
  for (const l of targetListeners) l(target);
  return target;
}
