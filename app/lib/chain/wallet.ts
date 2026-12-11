import {
  createWalletClient,
  custom,
  type WalletClient,
  type EIP1193Provider,
} from "viem";
import { viemChain } from "./client";
import { getAddress } from "viem";
/** EIP-55 checksum (SIWE rejects lowercase addresses: "invalid EIP-55 address"). */
function checksum(a: string): `0x${string}` {
  return getAddress(a);
}
import { DEFAULT_CHAIN_ID, requireChain } from "../chains/registry";

// --- EIP-6963 multi-injected provider discovery -----------------------------
export interface EIP6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}
export interface EIP6963ProviderDetail {
  info: EIP6963ProviderInfo;
  provider: EIP1193Provider;
}

const discovered = new Map<string, EIP6963ProviderDetail>();
const listeners = new Set<(providers: EIP6963ProviderDetail[]) => void>();

function emit() {
  const list = [...discovered.values()];
  for (const l of listeners) l(list);
}

if (typeof window !== "undefined") {
  window.addEventListener("eip6963:announceProvider", (event: Event) => {
    const detail = (event as CustomEvent<EIP6963ProviderDetail>).detail;
    if (detail?.info?.uuid) {
      discovered.set(detail.info.uuid, detail);
      emit();
    }
  });
  // Ask already-loaded wallets to announce themselves.
  window.dispatchEvent(new Event("eip6963:requestProvider"));
}

export function listProviders(): EIP6963ProviderDetail[] {
  const list = [...discovered.values()];
  // Legacy fallback: a lone window.ethereum that never announced (EIP-6963).
  const eth = (window as any).ethereum as EIP1193Provider | undefined;
  if (eth && !list.some((p) => p.provider === eth)) {
    list.push({
      info: {
        uuid: "legacy-window-ethereum",
        name: (eth as any).isMetaMask ? "MetaMask" : "Injected Wallet",
        icon: "",
        rdns: "legacy",
      },
      provider: eth,
    });
  }
  return list;
}

export function onProviders(cb: (p: EIP6963ProviderDetail[]) => void): () => void {
  listeners.add(cb);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  cb(listProviders());
  return () => listeners.delete(cb);
}

// --- Connection state -------------------------------------------------------
export interface WalletState {
  address: `0x${string}` | null;
  chainId: number | null;
  provider: EIP1193Provider | null;
  walletClient: WalletClient | null;
}

const state: WalletState = {
  address: null,
  chainId: null,
  provider: null,
  walletClient: null,
};

const stateListeners = new Set<(s: WalletState) => void>();
function emitState() {
  for (const l of stateListeners) l({ ...state });
}
export function onWalletChange(cb: (s: WalletState) => void): () => void {
  stateListeners.add(cb);
  cb({ ...state });
  return () => stateListeners.delete(cb);
}
export function getWallet(): WalletState {
  return { ...state };
}

// Identity-change listeners (network or account changed in the wallet). The auth layer
// subscribes to invalidate the signed session, which is bound to (wallet, chainId).
type IdentityChange = { kind: "chain" | "account"; address: `0x${string}` | null; chainId: number | null };
const identityListeners = new Set<(c: IdentityChange) => void>();
export function onIdentityChange(cb: (c: IdentityChange) => void): () => void {
  identityListeners.add(cb);
  return () => identityListeners.delete(cb);
}
function emitIdentity(kind: IdentityChange["kind"]) {
  for (const l of identityListeners) l({ kind, address: state.address, chainId: state.chainId });
}

const bound = new WeakSet<object>();
function bindProviderEvents(provider: EIP1193Provider) {
  if (bound.has(provider)) return;
  bound.add(provider);
  provider.on?.("accountsChanged", (accounts: unknown) => {
    const a0 = (accounts as string[])[0];
    const a = a0 ? checksum(a0) : undefined; // wallets (Bitget, Trust…) often return lowercase
    state.address = a ?? null;
    if (a && state.provider) state.walletClient = makeWalletClient(state.provider, a, state.chainId);
    if (!a) {
      state.walletClient = null;
      state.provider = null;
    }
    emitState();
    emitIdentity("account");
  });
  provider.on?.("chainChanged", (cid: unknown) => {
    state.chainId = Number(cid as string);
    if (state.provider && state.address) state.walletClient = makeWalletClient(state.provider, state.address, state.chainId);
    emitState();
    emitIdentity("chain");
  });
}

function makeWalletClient(provider: EIP1193Provider, address: `0x${string}`, chainId: number | null): WalletClient {
  // Writes always pass `chain: null`; the guard (lib/chain/guard.ts) has already verified
  // the wallet's live chain matches the action's chain before anything is signed.
  let chain;
  try {
    chain = viemChain(chainId ?? DEFAULT_CHAIN_ID);
  } catch {
    chain = viemChain(DEFAULT_CHAIN_ID);
  }
  return createWalletClient({ account: address, chain, transport: custom(provider) });
}

// Remember which wallet the user connected so a page load can restore the connection
// silently (eth_accounts never prompts). Cleared on disconnect.
const LAST_KEY = "cour-wallet-v1";

export async function connect(provider: EIP1193Provider): Promise<WalletState> {
  const accounts = (await provider.request({
    method: "eth_requestAccounts",
  })) as string[];
  const address = checksum(accounts[0]); // EIP-55: mobile wallets often return lowercase
  const chainIdHex = (await provider.request({ method: "eth_chainId" })) as string;
  state.address = address;
  state.chainId = Number(chainIdHex);
  state.provider = provider;
  state.walletClient = makeWalletClient(provider, address, state.chainId);
  bindProviderEvents(provider);
  emitState();
  try {
    const rdns = [...discovered.values()].find((d) => d.provider === provider)?.info.rdns ?? "legacy";
    localStorage.setItem(LAST_KEY, rdns);
  } catch {}
  return { ...state };
}

/** Restore a previous connection without prompting (EIP-1193 eth_accounts). */
async function restore(): Promise<void> {
  let rdns: string | null = null;
  try {
    rdns = localStorage.getItem(LAST_KEY);
  } catch {}
  if (!rdns || state.address) return;
  const provider =
    [...discovered.values()].find((d) => d.info.rdns === rdns)?.provider ?? ((window as any).ethereum as EIP1193Provider | undefined);
  if (!provider) return;
  try {
    const accounts = (await provider.request({ method: "eth_accounts" })) as string[];
    if (!accounts?.[0] || state.address) return;
    const address = checksum(accounts[0]);
    state.address = address;
    state.chainId = Number((await provider.request({ method: "eth_chainId" })) as string);
    state.provider = provider;
    state.walletClient = makeWalletClient(provider, address, state.chainId);
    bindProviderEvents(provider);
    emitState();
  } catch {
    /* wallet locked / revoked — stay disconnected */
  }
}
if (typeof window !== "undefined") setTimeout(() => void restore(), 0);

export function disconnect() {
  try {
    localStorage.removeItem(LAST_KEY);
  } catch {}
  state.address = null;
  state.walletClient = null;
  state.provider = null;
  state.chainId = null;
  emitState();
}

/** The wallet's LIVE chain id (asks the provider; never trusts cached state). */
export async function walletChainId(): Promise<number | null> {
  const provider = state.provider;
  if (!provider) return null;
  const hex = (await provider.request({ method: "eth_chainId" })) as string;
  const id = Number(hex);
  if (id !== state.chainId) {
    state.chainId = id;
    emitState();
  }
  return id;
}

// Prompt the wallet to switch to (or add) `chainId`, then VERIFY it actually did.
export async function ensureChain(chainId: number = DEFAULT_CHAIN_ID): Promise<void> {
  const provider = state.provider;
  if (!provider) throw new Error("No wallet connected");
  const target = requireChain(chainId);
  if ((await walletChainId()) === chainId) return;
  const hexId = "0x" + chainId.toString(16);
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
  } catch (err: any) {
    // 4902 = chain not added to the wallet yet.
    if (err?.code === 4902 && target.rpcUrl) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: hexId,
            chainName: target.name,
            nativeCurrency: target.nativeCurrency,
            rpcUrls: [target.rpcUrl],
            blockExplorerUrls: target.explorer.url ? [target.explorer.url] : undefined,
          },
        ],
      });
    } else {
      throw err;
    }
  }
  if ((await walletChainId()) !== chainId) {
    throw new Error(`Your wallet is not on ${target.name}. Switch network in your wallet and try again.`);
  }
}

export function requireWalletClient(): WalletClient {
  if (!state.walletClient || !state.address) {
    throw new Error("Connect a wallet first");
  }
  return state.walletClient;
}
