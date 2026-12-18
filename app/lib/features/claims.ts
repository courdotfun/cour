// Fee claims + buyback via COURFeeVault (all values read on-chain):
//  - claim(token)            creator-side fees, CREATOR mode, caller must be the fee recipient
//  - claimHolder(token)      holder rewards, HOLDERS mode, pending = pendingHolder(token, me) (incl. the fees that
//                            are shared one block later)
//  - executeBuyback(token,…) BUYBACK / BUYBACK_BURN modes, caller must be the fee recipient; guarded on-chain:
//                            amount ≥ min(minBuyback, cap), ≤ cap = 2 % of the quote reserve of the COUR position,
//                            ≥ 300 s of TWAP history, spot within 296 ticks (+3.00 % / −2.92 %) of the TWAP
//  - claimPlatform(quote)    treasury side (not exposed in the UI)
// Every write is simulated first so a revert is explained BEFORE the wallet prompt, and every write runs the
// network guard (wallet chain == session chain == token chain).
import { BaseError, ContractFunctionRevertedError } from "viem";
import { feeVaultAbi, hookAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { requireActiveChain } from "../chains/registry";
import { quoteUsd } from "../data/onchain";
import type { Hex } from "../data/types";
import type { OnPhase } from "./trade";
import { legOut, loadMarket, type TokenMarket } from "./quote";

export const MODE = { CREATOR: 0, HOLDERS: 1, BUYBACK: 2, BUYBACK_BURN: 3 } as const;
const BUYBACK_MAX_POOL_BPS = 200n; // Constants.BUYBACK_MAX_POOL_BPS (2 %)
const MAX_DEVIATION_TICKS = 296; // Constants.BUYBACK_MAX_DEVIATION_TICKS

export interface FeeState {
  market: TokenMarket;
  feeRecipient: Hex;
  /** CREATOR mode: claimable by the fee recipient (quote raw units) */
  creatorOwed: bigint;
  /** BUYBACK modes: quote accrued for buybacks */
  buybackOwed: bigint;
  /** HOLDERS mode: claimable by `account` */
  holderPending: bigint;
  /** BUYBACK modes: largest amount one executeBuyback may spend now = min(buybackOwed, cap) */
  buybackMaxIn: bigint;
  /** BUYBACK modes: smallest amount allowed now = min(minBuyback, cap) */
  buybackMinIn: bigint;
  buybackUsd: number | null;
  stockUsd: number | null;
  /** the quote's USD price READ failed (RPC error) — distinct from "no USD price" */
  stockUsdError: boolean;
  /** BUYBACK modes: ≥ 300 s of TWAP history */
  twapReady: boolean | null;
  /** BUYBACK modes: spot within the TWAP band right now */
  priceInBand: boolean | null;
}

export async function loadFeeState(chainId: number, token: Hex, account: Hex | null): Promise<FeeState> {
  const { contracts } = requireActiveChain(chainId);
  const pc = publicClientFor(chainId);
  const market = await loadMarket(chainId, token);
  const [td, holderPending, usdRead] = await Promise.all([
    pc.readContract({ address: contracts.feeVault, abi: feeVaultAbi, functionName: "tokenData", args: [token] }) as Promise<any>,
    account && market.mode === MODE.HOLDERS
      ? (pc.readContract({ address: contracts.feeVault, abi: feeVaultAbi, functionName: "pendingHolder", args: [token, account] }) as Promise<bigint>)
      : Promise.resolve(0n),
    quoteUsd(market.stock, chainId).then(
      (v) => ({ v, err: false }),
      () => ({ v: null as number | null, err: true }),
    ),
  ]);
  const stockUsd = usdRead.v;
  const creatorOwed = BigInt(td.creatorOwed);
  const buybackOwed = BigInt(td.buybackOwed);

  let buybackMaxIn = 0n;
  let buybackMinIn = 0n;
  let twapReady: boolean | null = null;
  let priceInBand: boolean | null = null;
  if (market.mode === MODE.BUYBACK || market.mode === MODE.BUYBACK_BURN) {
    const [reserve, ready, ticks] = (await Promise.all([
      pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "poolQuoteReserve", args: [token] }),
      pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "twapWindowFull", args: [token] }),
      pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "tickInfo", args: [token] }),
    ])) as [bigint, boolean, readonly [number, number]];
    const cap = (reserve * BUYBACK_MAX_POOL_BPS) / 10000n;
    const minBuyback = BigInt(td.minBuyback);
    buybackMaxIn = buybackOwed < cap ? buybackOwed : cap;
    buybackMinIn = minBuyback < cap ? minBuyback : cap;
    twapReady = ready;
    priceInBand = Math.abs(Number(ticks[0]) - Number(ticks[1])) <= MAX_DEVIATION_TICKS;
  }
  const whole = (raw: bigint) => Number(raw) / 10 ** market.stockDecimals;
  return {
    market,
    feeRecipient: (td.feeRecipient as string).toLowerCase() as Hex,
    creatorOwed,
    buybackOwed,
    holderPending,
    buybackMaxIn,
    buybackMinIn,
    buybackUsd: stockUsd === null ? null : whole(buybackMaxIn) * stockUsd,
    stockUsd,
    stockUsdError: usdRead.err,
    twapReady,
    priceInBand,
  };
}

const FRIENDLY: Record<string, string> = {
  OnlyRecipient: "Only this token's fee recipient can do this.",
  WrongMode: "This action isn't available for this token's fee mode.",
  BuybackTooSmall: "Buyback is below this token's on-chain minimum.",
  BuybackTooLarge: "Buyback exceeds the 2% cap of the pool's quote reserve — try a smaller amount.",
  TwapWindowNotReady: "The pool needs at least 5 minutes of price history (TWAP) before a buyback — try later.",
  PriceDeviation: "The pool price is too far from its 5-minute average (TWAP) — buyback paused for safety.",
  Slippage: "Price moved — try again.",
};

export function explainRevert(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = r?.data?.errorName;
    if (name) return FRIENDLY[name] ?? `Reverted: ${name}`;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

async function send(chainId: number, label: string, functionName: string, args: readonly unknown[], on?: OnPhase): Promise<Hex> {
  const { contracts } = requireActiveChain(chainId);
  const { address } = await guardAction({ chainId, to: contracts.feeVault, label });
  const pc = publicClientFor(chainId);
  // Simulate first: surfaces OnlyRecipient / WrongMode / buyback guards before the wallet prompt.
  try {
    await pc.simulateContract({ address: contracts.feeVault, abi: feeVaultAbi, functionName: functionName as any, args: args as any, account: address });
  } catch (e) {
    throw new Error(explainRevert(e));
  }
  // buybacks swap through the COUR pool: same TWAP-write gas caveat as a trade → 1.5× the estimate
  const est = await pc.estimateContractGas({ address: contracts.feeVault, abi: feeVaultAbi, functionName: functionName as any, args: args as any, account: address });
  on?.("confirm");
  const hash = await requireWalletClient().writeContract({
    address: contracts.feeVault,
    abi: feeVaultAbi,
    functionName: functionName as any,
    args: args as any,
    gas: (est * 3n) / 2n,
    account: address,
    chain: null,
  });
  on?.("pending", { hash });
  const r = await pc.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error("Transaction reverted");
  on?.("done", { hash });
  return hash;
}

export const claimCreator = (chainId: number, token: Hex, on?: OnPhase) => send(chainId, "Claim creator fees", "claim", [token], on);
export const claimHolder = (chainId: number, token: Hex, on?: OnPhase) => send(chainId, "Claim holder rewards", "claimHolder", [token], on);
export const claimPlatform = (chainId: number, quote: Hex, on?: OnPhase) => send(chainId, "Claim platform fees", "claimPlatform", [quote], on);

/** Execute a buyback of up to `buybackMaxIn`; minTokensOut from an on-chain quote − slippage. */
export async function executeBuyback(chainId: number, s: FeeState, slippageBps: number, on?: OnPhase): Promise<Hex> {
  const m = s.market;
  if (s.buybackMaxIn <= 0n) throw new Error("No buyback balance available.");
  if (s.buybackMaxIn < s.buybackMinIn) throw new Error(FRIENDLY.BuybackTooSmall);
  // The V4Quoter quote includes the creator fee, which the vault's own buyback does NOT pay → it is a conservative
  // (lower) bound for minTokensOut.
  const { out: quoted } = await legOut(m, "buy", s.buybackMaxIn);
  const minOut = (quoted * BigInt(10000 - slippageBps)) / 10000n;
  return send(chainId, m.mode === MODE.BUYBACK_BURN ? "Buyback & burn" : "Buyback", "executeBuyback", [m.token, s.buybackMaxIn, minOut], on);
}
