// User-facing error messages. Every UI catch goes through friendlyError(): the user sees one short
// sentence (+ a "Try again" button where retrying makes sense); the raw error goes to the console
// only (never rendered — wallet webviews produced giant raw-error blobs before).
import { BaseError, ContractFunctionRevertedError } from "viem";

export interface FriendlyError {
  message: string;
  /** show a "Try again" button */
  retry: boolean;
  kind: "rejected" | "funds" | "slippage" | "network" | "rpc" | "contract" | "unknown";
}

const CONTRACT: Record<string, string> = {
  Slippage: "Price moved more than your slippage. Try again or raise slippage.",
  Expired: "The transaction took too long and expired. Try again.",
  Graduated: "This token just graduated — refresh to trade on the pool.",
  NotAllowlisted: "Launching isn't open for this wallet yet.",
  LaunchesPaused: "Launches are paused right now.",
  StockNotAllowed: "This pair asset isn't enabled for launches.",
  ThinReferencePool: "This pair asset's price pool is too thin to launch on right now.",
  FeeOutOfRange: "Creator fee must be between 1% and 10%.",
  InitialBuyTooLarge: "Initial buy is too large (max 50% of supply, and it can't graduate the token).",
  ZeroAmount: "Enter an amount greater than zero.",
  OnlyCreator: "Only this token's fee recipient can do this.",
  WrongMode: "This action isn't available for this token's fee mode.",
  TwapNotReady: "Price history isn't ready yet — try again in a few minutes.",
  TwapWindowNotReady: "Price history isn't ready yet — try again in a few minutes.",
  BuybackTooSmall: "Buyback is below the minimum amount.",
  BuybackTooLarge: "Buyback is above the per-call limit — try a smaller amount.",
  PriceDeviation: "Price is moving too fast — buyback paused for safety. Try later.",
  PathNotConfigured: "Buying with ETH isn't available for this token — pay with the pair asset instead.",
  ExactOutputNotSupported: "This trade type isn't supported.",
};

function text(e: unknown): string {
  if (e instanceof BaseError) return `${e.shortMessage} ${e.details ?? ""} ${e.message}`;
  if (e && typeof e === "object") {
    const o = e as any;
    return `${o.shortMessage ?? ""} ${o.message ?? ""} ${o.details ?? ""} ${o.reason ?? ""} ${o.data?.message ?? ""}`;
  }
  return String(e);
}

export function friendlyError(e: unknown, context = "Transaction"): FriendlyError {
  // Detail for debugging — console only.
  console.error(`[cour] ${context} failed:`, e);
  // Errors we raise ourselves with a user-ready sentence pass through unchanged.
  if ((e as any)?.friendly && (e as any)?.message) return { message: (e as any).message, retry: true, kind: "contract" };
  const code = (e as any)?.code ?? (e as any)?.cause?.code;
  const t = text(e);

  if (code === 4001 || code === "ACTION_REJECTED" || /user (rejected|denied|cancel)|rejected the request|request rejected|cancelled by user/i.test(t))
    return { message: "You cancelled it in your wallet.", retry: true, kind: "rejected" };

  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = r?.data?.errorName;
    if (name && CONTRACT[name]) return { message: CONTRACT[name], retry: name === "Slippage" || name === "Expired" || name.startsWith("Twap"), kind: name === "Slippage" ? "slippage" : "contract" };
  }
  for (const [name, msg] of Object.entries(CONTRACT)) if (new RegExp(`\\b${name}\\b`).test(t)) return { message: msg, retry: true, kind: "contract" };

  if (/insufficient funds|exceeds balance|transfer amount exceeds|insufficient balance|gas required exceeds/i.test(t))
    return { message: "Not enough balance (including gas) for this.", retry: false, kind: "funds" };
  if ((e as any)?.code === "wrong_network" || /chain mismatch|does not match the target chain|wrong network|Switch your wallet/i.test(t))
    return { message: "Your wallet is on another network. Switch network and try again.", retry: true, kind: "network" };
  if (/HTTP request failed|Load failed|Failed to fetch|fetch failed|NetworkError|timed? ?out|ETIMEDOUT|429|rate limit|RPC unavailable|503|502/i.test(t))
    return { message: "Network is busy. Please try again.", retry: true, kind: "rpc" };
  if (/No wallet|Connect a wallet/i.test(t)) return { message: "Connect a wallet first.", retry: false, kind: "unknown" };
  return { message: `${context} didn't go through. Please try again.`, retry: true, kind: "unknown" };
}

/** An Error whose message is already user-ready (passed through by friendlyError). */
export function userError(message: string): Error {
  return Object.assign(new Error(message), { friendly: true });
}
