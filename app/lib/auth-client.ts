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
import { DEFAULT_CHAIN_ID, requireActiveChain } from "./chains/registry";

export interface ClientSession {
  address: string;
  chainId: number;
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
    // Network or account changed → the signed session no longer matches the wallet.
    // (A switch made by siweSignIn itself ends with a matching session — keep that one;
    // comparing instead of always clearing avoids a logout racing the new sign-in.)
    if (cached === null || signing) return;
    if (cached && address && cached.address === address.toLowerCase() && cached.chainId === chainId) return;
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

async function signIn(chainId: number): Promise<string> {
  const chain = requireActiveChain(chainId);
  const { provider, address } = await walletProvider();
  await ensureChain(chain.id);
  const { SiweMessage } = await import("siwe");
  const nonceRes = await fetch("/api/auth/nonce", { cache: "no-store" });
  const { nonce } = await nonceRes.json();
  const message = new SiweMessage({
    domain: window.location.host,
    address,
    statement: `Sign in to COUR on ${chain.name}.`,
    uri: window.location.origin,
    version: "1",
    chainId: chain.id,
    nonce,
  }).prepareMessage();
  const signature: string = await provider.request({ method: "personal_sign", params: [message, address] });
  const verify = await fetch("/api/auth/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message, signature }),
  });
  if (!verify.ok) throw new Error("Sign-in failed");
  const j = await verify.json();
  setCached({ address: String(j.address).toLowerCase(), chainId: Number(j.chainId) });
  return j.address;
}

/** Current server session (cached; refreshed after any identity change). */
export async function getClientSession(): Promise<ClientSession | null> {
  if (cached !== undefined) return cached;
  try {
    const r = await fetch("/api/auth/me", { cache: "no-store" });
    const j = await r.json();
    setCached(j.address ? { address: String(j.address).toLowerCase(), chainId: Number(j.chainId) } : null);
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
