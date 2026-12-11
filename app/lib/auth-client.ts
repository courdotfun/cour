"use client";

// Sign-In with Ethereum (EIP-4361) against /api/auth/*, bound to (wallet, chainId).
//
// Network rules (multi-chain):
//  • A session is valid only for the network it was signed on.
//  • Switching network in the wallet (`chainChanged`) or account (`accountsChanged`)
//    invalidates the session immediately — the next action must re-sign.
//  • guardAction() (lib/chain/guard.ts) checks walletChainId == sessionChainId ==
//    target chainId before EVERY action and re-signs when they differ.
// siwe is lazy-imported to keep it off the initial bundle.
import { connect, ensureChain, getWallet, onIdentityChange } from "./chain/wallet";
import { DEFAULT_CHAIN_ID, requireChain } from "./chains/registry";
import { getAddress, toHex } from "viem";

export interface ClientSession {
  address: string;
  chainId: number;
  /** networks this address approved with a signature (session = 7 days, httpOnly cookie) */
  chains: number[];
}

let cached: ClientSession | null | undefined; // undefined = unknown (ask the server)
let signing = false;
const listeners = new Set<(s: ClientSession | null) => void>();
function setCached(s: ClientSession | null) {
  cached = s;
  for (const l of listeners) l(s);
}
export function onSessionChange(cb: (s: ClientSession | null) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

if (typeof window !== "undefined") {
  onIdentityChange(({ address, chainId }) => {
    // Account changed → the signed session belongs to someone else: end it.
    // Network changed → keep it; approveConnection() asks a signature only for a network
    // this address has not approved yet (session.chains).
    void chainId;
    if (cached === null || signing) return;
    if (cached && address && cached.address === address.toLowerCase()) return;
    setCached(null);
    fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  });
}

async function walletProvider(): Promise<{ provider: any; address: string }> {
  let w = getWallet();
  if (!w.provider || !w.address) {
    const eth = (window as any).ethereum;
    if (!eth) throw new Error("No wallet found");
    w = await connect(eth);
  }
  return { provider: w.provider, address: w.address! };
}

/** Sign in on `chainId` (switches the wallet to it first). Returns the address. */
export async function siweSignIn(chainId: number = DEFAULT_CHAIN_ID): Promise<string> {
  signing = true;
  try {
    return await signIn(chainId);
  } finally {
    signing = false;
  }
}

/** A wallet error the UI can explain. code 4001 = the user rejected it in the wallet. */
export class SignError extends Error {
  constructor(message: string, public code?: number, public step?: string) {
    super(message);
  }
}
const rejected = (e: any) => e?.code === 4001 || /reject|denied|cancel/i.test(String(e?.message ?? e));

async function signIn(chainId: number): Promise<string> {
  const chain = requireChain(chainId);
  const { provider, address: raw } = await walletProvider();
  const address = getAddress(raw); // EIP-55 — siwe throws on lowercase (Bitget/Trust return lowercase)
  // the message's chain = the wallet's ACTIVE chain: switch first, then re-read it
  await ensureChain(chain.id);
  const live = Number(await provider.request({ method: "eth_chainId" }));
  if (live !== chain.id) throw new SignError(`Switch your wallet to ${chain.name} and try again.`, undefined, "chain");
  const { SiweMessage } = await import("siwe");
  const nonceRes = await fetch("/api/auth/nonce", { cache: "no-store", credentials: "same-origin" });
  if (!nonceRes.ok) throw new SignError("Couldn't start the approval. Please try again.", undefined, "nonce");
  const { nonce, token } = (await nonceRes.json()) as { nonce: string; token?: string };
  // EIP-4361: domain + uri = THIS page's origin (cour.fun, www, or the preview host)
  const now = new Date();
  const message = new SiweMessage({
    domain: window.location.host,
    address,
    statement: `Approve connecting this wallet to ${window.location.host} on ${chain.name}. This is free: it is not a transaction and costs no gas. It also lets you edit your profile, follow and post updates for 7 days.`,
    uri: window.location.origin,
    version: "1",
    chainId: chain.id,
    nonce,
    issuedAt: now.toISOString(),
    expirationTime: new Date(now.getTime() + 7 * 86400_000).toISOString(),
  }).prepareMessage();
  // personal_sign [message, address]; message as 0x-hex UTF-8 (what most wallets expect), and
  // a plain-string retry for wallets that refuse hex. A user rejection is never retried.
  let signature: string;
  try {
    signature = await provider.request({ method: "personal_sign", params: [toHex(message), address] });
  } catch (e: any) {
    if (rejected(e)) throw new SignError("You cancelled the signature.", 4001, "sign");
    try {
      signature = await provider.request({ method: "personal_sign", params: [message, address] });
    } catch (e2: any) {
      if (rejected(e2)) throw new SignError("You cancelled the signature.", 4001, "sign");
      throw new SignError("Your wallet couldn't sign the approval. Try again or use another wallet.", e2?.code, "sign");
    }
  }
  const verify = await fetch("/api/auth/verify", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message, signature, token }),
  });
  if (!verify.ok) {
    const why = await verify.json().catch(() => ({}));
    throw new SignError("The approval couldn't be checked (" + (why.error || verify.status) + "). Please try again.", undefined, "verify");
  }
  const j = await verify.json();
  const prev = cached && cached.address === String(j.address).toLowerCase() ? cached.chains : [];
  setCached({ address: String(j.address).toLowerCase(), chainId: Number(j.chainId), chains: [...new Set([...prev, Number(j.chainId)])] });
  return j.address;
}

/** Connect approval: switch the wallet to `chainId`, then ask ONE signature unless this
 *  address already approved this network within the 7-day session. */
export async function approveConnection(chainId: number = DEFAULT_CHAIN_ID): Promise<ClientSession> {
  const { address } = await walletProvider();
  await ensureChain(chainId);
  cached = undefined; // always ask the server (cookie is the source of truth)
  const s = await getClientSession();
  if (s && s.address === address.toLowerCase() && s.chains.includes(chainId)) return s;
  await siweSignIn(chainId);
  return (await getClientSession())!;
}

/** Current server session (cached; refreshed after any identity change). */
export async function getClientSession(): Promise<ClientSession | null> {
  if (cached !== undefined) return cached;
  try {
    const r = await fetch("/api/auth/me", { cache: "no-store" });
    const j = await r.json();
    setCached(j.address ? { address: String(j.address).toLowerCase(), chainId: Number(j.chainId), chains: (j.chains || [j.chainId]).map(Number) } : null);
  } catch {
    setCached(null);
  }
  return cached ?? null;
}

/** Back-compat: address of the current session (any chain), or null. */
export async function currentSession(): Promise<string | null> {
  return (await getClientSession())?.address ?? null;
}

export async function signOut(): Promise<void> {
  setCached(null);
  await fetch("/api/auth/logout", { method: "POST" });
}
