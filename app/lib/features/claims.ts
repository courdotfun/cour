// Fee claims + buyback via COURFeeVault (all values read on-chain):
//  - claim(token)            creator-side fees, CREATOR mode, caller must be feeRecipient
//  - claimHolder(token)      holder dividends, HOLDERS mode, pending = pendingHolder(token, me)
//  - executeBuyback(token,…) BUYBACK / BUYBACK_BURN modes, caller must be feeRecipient;
//                            guarded on-chain by min USD, 2%-of-liquidity cap and (post-grad) TWAP
//  - claimPlatform(stock)    owner only (not exposed in the UI)
// Every write is simulated first so a revert is explained BEFORE the wallet prompt, and
// every write runs the network guard (wallet chain == session chain == token chain).
import { BaseError, ContractFunctionRevertedError } from "viem";
import { erc20Abi, feeVaultAbi, hookAbi, priceReaderAbi } from "../chain/abi";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { requireActiveChain } from "../chains/registry";
import type { Hex } from "../data/types";
import type { OnPhase } from "./trade";
import { legOut, loadMarket, type TokenMarket } from "./quote";

export const MODE = { CREATOR: 0, HOLDERS: 1, BUYBACK: 2, BUYBACK_BURN: 3 } as const;
const BUYBACK_MAX_POOL_BPS = 200n; // Constants.BUYBACK_MAX_POOL_BPS (2%)

export interface FeeState {
  market: TokenMarket;
  feeRecipient: Hex;
  /** CREATOR mode: claimable by feeRecipient */
  creatorOwed: bigint;
  /** BUYBACK modes: stock accrued for buybacks */
  buybackOwed: bigint;
  /** HOLDERS mode: claimable by `account` */
  holderPending: bigint;
  /** BUYBACK modes: max stock a single executeBuyback may spend right now */
  buybackMaxIn: bigint;
  buybackUsd: number | null;
  minBuybackUsd: number;
  stockUsd: number | null;
  /** post-graduation buybacks need a full TWAP window */
  twapReady: boolean | null;
}

export async function loadFeeState(chainId: number, token: Hex, account: Hex | null): Promise<FeeState> {
  const { contracts } = requireActiveChain(chainId);
  const pc = publicClientFor(chainId);
  const market = await loadMarket(chainId, token);
  const r = (fn: string, args: readonly unknown[] = []) =>
    pc.readContract({ address: contracts.feeVault, abi: feeVaultAbi, functionName: fn as any, args: args as any });
  const [feeRecipient, creatorOwed, buybackOwed, holderPending, minUsd, priceRes] = await Promise.all([
    r("feeRecipient", [token]) as Promise<Hex>,
    r("creatorOwed", [token]) as Promise<bigint>,
    r("buybackOwed", [token]) as Promise<bigint>,
    account && market.mode === MODE.HOLDERS ? (r("pendingHolder", [token, account]) as Promise<bigint>) : Promise.resolve(0n),
    r("minBuybackUsd") as Promise<bigint>,
    pc
      .readContract({ address: contracts.priceReader, abi: priceReaderAbi, functionName: "stockUsd", args: [market.stock] })
      .catch(() => null) as Promise<readonly [bigint, number] | null>,
  ]);
  const stockUsd = priceRes ? Number(priceRes[0]) / 1e18 : null;

  let buybackMaxIn = 0n;
  let twapReady: boolean | null = null;
  if (market.mode === MODE.BUYBACK || market.mode === MODE.BUYBACK_BURN) {
    let reserve = 0n;
    if (!market.graduated) {
      reserve = (await pc.readContract({ address: market.stock, abi: erc20Abi, functionName: "balanceOf", args: [market.curve] })) as bigint;
    } else {
      [reserve, twapReady] = await Promise.all([
        pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "poolStockReserve", args: [token, market.stock] }) as Promise<bigint>,
        pc.readContract({ address: contracts.hook, abi: hookAbi, functionName: "twapWindowFull", args: [token] }) as Promise<boolean>,
      ]);
    }
    const cap = (reserve * BUYBACK_MAX_POOL_BPS) / 10000n;
    buybackMaxIn = buybackOwed < cap ? buybackOwed : cap;
  }
  const whole = (raw: bigint) => Number(raw) / 10 ** market.stockDecimals;
  return {
    market,
    feeRecipient: feeRecipient.toLowerCase() as Hex,
    creatorOwed,
    buybackOwed,
    holderPending,
    buybackMaxIn,
    buybackUsd: stockUsd === null ? null : whole(buybackMaxIn) * stockUsd,
    minBuybackUsd: Number(minUsd),
    stockUsd,
    twapReady,
  };
}

const FRIENDLY: Record<string, string> = {
  OnlyCreator: "Only this token's fee recipient can do this.",
  WrongMode: "This action isn't available for this token's fee mode.",
  BuybackTooSmall: "Buyback is below the on-chain minimum (USD value too small).",
  BuybackTooLarge: "Buyback exceeds the 2% liquidity cap — try a smaller amount.",
  TwapWindowNotReady: "Pool price history (TWAP) isn't long enough yet — try later.",
  TwapNotReady: "Pool price history (TWAP) isn't ready yet — try later.",
  PriceDeviation: "Pool price deviates >3% from its TWAP — buyback paused for safety.",
  Slippage: "Price moved — try again.",
  NothingToClaim: "Nothing to claim.",
  ZeroAmount: "Nothing to claim.",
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
  // Simulate first: surfaces OnlyCreator / WrongMode / buyback guards before the wallet prompt.
  try {
    await pc.simulateContract({ address: contracts.feeVault, abi: feeVaultAbi, functionName: functionName as any, args: args as any, account: address });
  } catch (e) {
    throw new Error(explainRevert(e));
  }
  on?.("confirm");
  const hash = await requireWalletClient().writeContract({
    address: contracts.feeVault,
    abi: feeVaultAbi,
    functionName: functionName as any,
    args: args as any,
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
export const claimPlatform = (chainId: number, stock: Hex, on?: OnPhase) => send(chainId, "Claim platform fees", "claimPlatform", [stock], on);

/** Execute a buyback of up to `maxStockIn`; minTokensOut from an on-chain quote − slippage. */
export async function executeBuyback(chainId: number, s: FeeState, slippageBps: number, on?: OnPhase): Promise<Hex> {
  const m = s.market;
  if (s.buybackMaxIn <= 0n) throw new Error("No buyback balance available.");
  // Curve / v4 quote. Both include the creator fee, which the vault does NOT pay on its own
  // buyback → the quote is a conservative (lower) bound for minTokensOut.
  const { out: quoted } = await legOut(m, "buy", s.buybackMaxIn);
  const minOut = (quoted * BigInt(10000 - slippageBps)) / 10000n;
  return send(chainId, m.mode === MODE.BUYBACK_BURN ? "Buyback & burn" : "Buyback", "executeBuyback", [m.token, s.buybackMaxIn, minOut], on);
}
