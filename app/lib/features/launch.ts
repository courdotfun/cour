// Launch a new COUR token via factory.createToken(CreateParams). Anyone may launch while launches are open
// (Factory.launchesPaused() — the owner opens them); there is no allowlist.
import { erc20Abi, factoryAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { DEFAULT_CHAIN_ID, requireActiveChain } from "../chains/registry";
import { erc20Allowance } from "../data/onchain";
import type { Hex } from "../data/types";

export interface CreateParams {
  name: string;
  symbol: string;
  metadataURI: string;
  /** quote asset the token is paired with (WHYPE for HYPE) */
  quote: Hex;
  creatorFeeBps: number; // 100..1000 (1%..10%)
  creatorMode: number; // 0 CREATOR · 1 HOLDERS · 2 BUYBACK · 3 BUYBACK_BURN
  feeRecipient: Hex; // zero = the launching wallet
  /** optional initial buy in raw quote units (no anti-snipe tax, creator fee applies, ≤ 50 % of supply) */
  initialBuyQuote: bigint;
  minInitialTokens: bigint;
  /** ONLY for quote assets without a USD price: start market cap in raw quote units; 0 for USD-priced quotes */
  startMcQuote: bigint;
  salt: Hex; // bytes32
}

export function randomSalt(): Hex {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return ("0x" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")) as Hex;
}

export const CREATOR_MODE = { CREATOR: 0, HOLDERS: 1, BUYBACK: 2, BUYBACK_BURN: 3 } as const; // src/types/CreatorMode.sol

/** COURFactory.CreateParams exactly as createToken sends it (field order = the contract struct). */
export function buildCreateTuple(params: CreateParams) {
  if (!Number.isInteger(params.creatorMode) || params.creatorMode < 0 || params.creatorMode > 3) throw new Error("Choose a fee mode.");
  if (!Number.isInteger(params.creatorFeeBps) || params.creatorFeeBps < 100 || params.creatorFeeBps > 1000) throw new Error("Creator fee must be 1–10%.");
  return {
    name: params.name,
    symbol: params.symbol,
    metadataURI: params.metadataURI,
    quote: params.quote,
    creatorFeeBps: params.creatorFeeBps,
    creatorMode: params.creatorMode,
    feeRecipient: params.feeRecipient,
    initialBuyQuote: params.initialBuyQuote,
    minInitialTokens: params.minInitialTokens,
    startMcQuote: params.startMcQuote,
    salt: params.salt,
  };
}

export interface LaunchResult {
  txHash: Hex;
  token: Hex;
  poolId: Hex;
}

/** Quote the Factory pulls from the launching wallet: the initial buy, or the 0.01-unit probe (10^decimals / 100),
 *  returned in the same transaction, when there is no initial buy (COURFactory._probe). */
export async function launchQuotePull(quote: Hex, initialBuyQuote: bigint, chainId: number = DEFAULT_CHAIN_ID): Promise<bigint> {
  if (initialBuyQuote > 0n) return initialBuyQuote;
  const dec = Number(await publicClientFor(chainId).readContract({ address: quote, abi: erc20Abi, functionName: "decimals" }));
  return 10n ** BigInt(dec) / 100n;
}

/** Factory.launchesPaused() — public launches are open only when this is false. */
export async function launchesPaused(chainId: number = DEFAULT_CHAIN_ID): Promise<boolean> {
  const { contracts } = requireActiveChain(chainId);
  return (await publicClientFor(chainId).readContract({ address: contracts.factory, abi: factoryAbi, functionName: "launchesPaused" })) as boolean;
}

export async function createToken(params: CreateParams, chainId: number = DEFAULT_CHAIN_ID, onPhase?: (p: string) => void): Promise<LaunchResult> {
  const { contracts } = requireActiveChain(chainId);
  const publicClient = publicClientFor(chainId);
  // Network guard: wallet on chainId + session signed on chainId (prompts if not).
  const { address } = await guardAction({ chainId, to: contracts.factory, label: "Launch token" });

  // The Factory pulls quote from the launching wallet: the initial buy, or — without one — a 0.01-unit probe that it
  // returns in the same transaction (COURFactory._probe: proves the quote moves 1:1). Either way it needs an
  // allowance and that balance.
  const pull = await launchQuotePull(params.quote, params.initialBuyQuote, chainId);
  const have = (await publicClient.readContract({ address: params.quote, abi: erc20Abi, functionName: "balanceOf", args: [address] })) as bigint;
  if (have < pull) throw new Error("Your wallet needs at least the launch amount of the quote asset (0.01 when there is no initial buy — it is returned in the same transaction).");
  {
    const current = await erc20Allowance(params.quote, address, contracts.factory, chainId);
    if (current < pull) {
      await guardAction({ chainId, to: params.quote, label: "Approve quote asset" });
      onPhase?.("approve");
      const ah = await requireWalletClient().writeContract({
        address: params.quote,
        abi: erc20Abi,
        functionName: "approve",
        args: [contracts.factory, pull],
        account: address,
        chain: null,
      });
      const r = await publicClient.waitForTransactionReceipt({ hash: ah });
      if (r.status !== "success") throw new Error("Approval reverted");
    }
  }

  await guardAction({ chainId, to: contracts.factory, label: "Launch token" });
  const launchFee = (await publicClient.readContract({ address: contracts.factory, abi: factoryAbi, functionName: "launchFee" })) as bigint;
  const tuple = buildCreateTuple(params);

  // Simulate first: surfaces the returned (token, poolId) and any revert (paused, fee bounds, quote rules) before
  // the wallet prompt.
  const { result } = await publicClient.simulateContract({
    address: contracts.factory,
    abi: factoryAbi,
    functionName: "createToken",
    args: [tuple],
    value: launchFee,
    account: address,
  });
  const [token, poolId] = result as [Hex, Hex];
  // the launch (pool init + curve position) does not touch the TWAP-write path, but an initial buy swaps: buffer it
  const est = await publicClient.estimateContractGas({ address: contracts.factory, abi: factoryAbi, functionName: "createToken", args: [tuple], value: launchFee, account: address });

  onPhase?.("confirm");
  const hash = await requireWalletClient().writeContract({
    address: contracts.factory,
    abi: factoryAbi,
    functionName: "createToken",
    args: [tuple],
    value: launchFee,
    gas: (est * 3n) / 2n,
    account: address,
    chain: null,
  });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw Object.assign(new Error("Launch reverted"), { hash });
  return { txHash: hash, token, poolId };
}

// ---- IPFS upload (via our server function, /api/upload) --------------------
// The Pinata JWT lives ONLY on the server (see frontend/api/upload.ts); it is
// never exposed to the browser. Uploads are always attempted and failures are
// surfaced honestly by the caller.

export interface TokenMeta {
  name: string;
  symbol: string;
  description?: string;
  image?: string; // ipfs://<cid>
  links?: Record<string, string>;
}

export function pinataConfigured(): boolean {
  // Upload is handled server-side; the endpoint is always available. If the
  // server is missing PINATA_JWT it returns a clean error the caller handles.
  return true;
}

async function postUpload(init: RequestInit): Promise<string> {
  const res = await fetch("/api/upload", init);
  if (!res.ok) {
    let msg = `Upload failed (${res.status})`;
    try {
      const j = (await res.json()) as { message?: string };
      if (j?.message) msg = j.message;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  const data = (await res.json()) as { cid: string };
  if (!data?.cid) throw new Error("Upload failed: no CID returned");
  return `ipfs://${data.cid}`;
}

/** Upload a logo image → returns ipfs://<imageCid>. */
export async function uploadImageToIpfs(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  return postUpload({ method: "POST", body: form });
}

/** Upload a token metadata JSON → returns ipfs://<metadataCid> for metadataURI. */
export async function uploadMetadata(meta: TokenMeta): Promise<string> {
  return postUpload({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(meta),
  });
}
