"use client";
// Creator / holder / buyback actions for one COUR token — v8 creator-fee panel markup
// (.cf-head/.cf-t/.cf-bar/.cf-i + .wl-mini.lime). Values are read on-chain (COURFeeVault):
//  • CREATOR mode: unclaimed creator fees → Claim (fee recipient only)
//  • HOLDERS mode: your pending holder rewards → Claim
//  • BUYBACK / BUYBACK_BURN: buyback balance (+ per-call cap, $ minimum, TWAP readiness)
//    → Execute buyback (fee recipient only; simulated first so guards explain themselves)
// Renders nothing when there's nothing relevant for the viewer (honest, no placeholders).
import { useCallback, useEffect, useState } from "react";
import { getWallet, onWalletChange } from "@/lib/chain/wallet";
import { explorerTxUrl, findPairAsset } from "@/lib/chains/registry";
import { MODE, claimCreator, claimHolder, executeBuyback, loadFeeState, type FeeState } from "@/lib/features/claims";
import type { TxPhase } from "@/lib/features/trade";
import { TxTarget } from "@/components/chain/TxTarget";
import { fromRaw } from "@/lib/ui/format";
import type { Hex } from "@/lib/data/types";
import { friendlyError } from "@/lib/ui/errors";

const fmt = (n: number) => (n === 0 ? "0" : n < 1e-6 ? n.toExponential(2) : Number(n.toFixed(6)).toString());
const usd = (n: number | null) => (n == null ? "—" : "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

export function FeeCard({
  chainId,
  token,
  tick,
  pairSym,
  variant = "token",
}: {
  chainId: number;
  token: Hex;
  tick: string;
  pairSym: string;
  /** token page shows everything relevant; "creator" / "holder" are the profile tab variants */
  variant?: "token" | "creator" | "holder";
}) {
  const [account, setAccount] = useState<Hex | null>(getWallet().address);
  const [s, setS] = useState<FeeState | null>(null);
  const [phase, setPhase] = useState<TxPhase | "error" | null>(null);
  const [hash, setHash] = useState<Hex | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    loadFeeState(chainId, token, account).then(setS).catch(() => setS(null));
  }, [chainId, token, account]);
  useEffect(() => onWalletChange((w) => setAccount(w.address)), []);
  useEffect(() => {
    load();
    // Refresh after any confirmed trade in the app, and every 30 s (fees accrue from others' trades).
    const onTx = () => load();
    window.addEventListener("cour:tx-done", onTx);
    const iv = setInterval(load, 30_000);
    return () => {
      window.removeEventListener("cour:tx-done", onTx);
      clearInterval(iv);
    };
  }, [load]);

  if (!s) return null;
  const m = s.market;
  const dec = m.stockDecimals;
  const pair = pairSym || findPairAsset(chainId, m.stock)?.symbol || "";
  const isRecipient = !!account && account.toLowerCase() === s.feeRecipient;
  const busy = phase !== null && phase !== "done" && phase !== "error";

  async function run(fn: () => Promise<Hex>) {
    setMsg(null);
    setHash(null);
    setPhase("confirm");
    try {
      await fn();
      load();
      window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token, chainId } }));
    } catch (e: any) {
      setPhase("error");
      setMsg(friendlyError(e, "Claim").message);
    }
  }
  const on = (p: TxPhase, i?: { hash?: Hex }) => {
    setPhase(p);
    if (i?.hash) setHash(i.hash);
  };

  let title = "";
  let amount = 0n;
  let action: { label: string; go: () => Promise<Hex>; enabled: boolean; why?: string } | null = null;
  const extra: string[] = [];

  if (m.mode === MODE.CREATOR) {
    if (variant === "holder" || !isRecipient) return null;
    title = "Unclaimed creator fees";
    amount = s.creatorOwed;
    action = { label: "Claim", go: () => claimCreator(chainId, token, on), enabled: s.creatorOwed > 0n };
    extra.push(`Creator fee ${(m.feeBps / 100).toFixed(2)}% · you get 80%`);
  } else if (m.mode === MODE.HOLDERS) {
    if (variant === "creator" || !account) return null;
    title = "Your holder rewards";
    amount = s.holderPending;
    action = { label: "Claim", go: () => claimHolder(chainId, token, on), enabled: s.holderPending > 0n };
    extra.push("80% of the creator fee is shared with holders");
  } else {
    if (variant === "holder") return null;
    if (variant === "creator" && !isRecipient) return null;
    title = m.mode === MODE.BUYBACK_BURN ? "Buyback & burn balance" : "Buyback balance";
    amount = s.buybackOwed;
    // the same guards COURFeeVault.executeBuyback enforces, in the same order
    const why =
      s.buybackOwed === 0n
        ? "Nothing accrued yet"
        : s.buybackMaxIn < s.buybackMinIn
          ? `Minimum buyback is ${fmt(fromRaw(s.buybackMinIn, dec))} ${pair}`
          : s.twapReady === false
            ? "Needs 5 minutes of pool price history (TWAP)"
            : s.priceInBand === false
              ? "Price is more than 3% away from its 5-minute average"
              : undefined;
    extra.push(`Max per buyback ${fmt(fromRaw(s.buybackMaxIn, dec))} ${pair} (${s.stockUsdError ? "USD price could not be read" : usd(s.buybackUsd)}) · min ${fmt(fromRaw(s.buybackMinIn, dec))} ${pair}`);
    if (isRecipient) action = { label: m.mode === MODE.BUYBACK_BURN ? "Buy back & burn" : "Buy back", go: () => executeBuyback(chainId, s, 100, on), enabled: !why, why };
  }

  const whole = fromRaw(amount, dec);
  const valUsd = s.stockUsd == null ? null : whole * s.stockUsd;
  const link = hash ? explorerTxUrl(chainId, hash) : "";

  return (
    <div className="tk-card" data-fee-card={variant} data-mode={m.mode}>
      <div className="cf-head">
        <div>
          <div className="cf-l">{title}{variant !== "token" ? ` · $${tick}` : ""}</div>
          <div className="cf-t" data-fee-amount="">{fmt(whole)} {pair} · {usd(valUsd)}</div>
        </div>
        {action && (
          <button className="wl-mini lime" data-fee-action="" disabled={!action.enabled || busy} title={action.why} onClick={() => run(action!.go)}>
            {busy ? "…" : action.label}
          </button>
        )}
      </div>
      <div className="cf-bar">
        <div className="cf-i">
          {extra.map((x) => <span key={x}>{x}</span>)}
          {action?.why && <span>{action.why}</span>}
        </div>
      </div>
      <TxTarget active={phase !== null} />
      {(msg || link || phase === "done") && (
        <div className="ord-hint" data-fee-status={phase ?? ""} style={{ marginTop: 6 }}>
          {phase === "done" ? "✓ Confirmed. " : phase === "error" ? "✕ " : ""}
          {msg}
          {link && <> <a href={link} target="_blank" rel="noreferrer">View on explorer ↗</a></>}
        </div>
      )}
    </div>
  );
}
