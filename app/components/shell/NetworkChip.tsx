"use client";
// Header network chip + menu (v8 #netChip / .net-menu markup and classes, verbatim CSS in
// public/v8.css). Driven by the chain registry — no hardcoded chains here.
//  • Active chains are selectable. Selecting one REQUIRES signing: the wallet is switched
//    (wallet_switchEthereumChain / addEthereumChain) and a SIWE message for that chainId
//    is signed; the session is bound to (wallet, chainId).
//  • Prepared-but-inactive chains (Elysium) are shown honestly as "Coming soon" and
//    cannot be selected.
import { useEffect, useRef, useState } from "react";
import { CHAINS, DEFAULT_CHAIN_ID, getChain, type ChainConfig } from "@/lib/chains/registry";
import { getWallet, onWalletChange } from "@/lib/chain/wallet";
import { getClientSession, onSessionChange, siweSignIn } from "@/lib/auth-client";
import { NET_LOGO_ROBINHOOD } from "./netLogo";

const LOGO: Record<string, string> = { robinhood: NET_LOGO_ROBINHOOD };
// v8 NETS[k].col fallback dots for chains without a logo asset.
const DOT: Record<string, string> = { elysium: "#a98bff" };

function NetIcon({ c, id }: { c: ChainConfig; id?: string }) {
  const html = LOGO[c.key];
  return html ? (
    <span className="net-ic" id={id} data-k={c.key} dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span className="net-ic" id={id} data-k={c.key}>
      <i className="net-dot" style={{ background: DOT[c.key] ?? "var(--muted)" }} />
    </span>
  );
}

export function NetworkChip() {
  const [open, setOpen] = useState(false);
  const [walletChain, setWalletChain] = useState<number | null>(null);
  const [sessionChain, setSessionChain] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const current = getChain(DEFAULT_CHAIN_ID)!; // the app's network (only active chain today)

  useEffect(() => onWalletChange((s) => setWalletChain(s.chainId)), []);
  useEffect(() => {
    getClientSession().then((s) => setSessionChain(s?.chainId ?? null));
    return onSessionChange((s) => setSessionChain(s?.chainId ?? null));
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("click", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function choose(c: ChainConfig) {
    setErr(null);
    if (!c.active || !c.contracts) return; // Coming soon — never selectable
    // Nothing to do without a wallet: the chip only reflects the app network.
    if (!getWallet().address) {
      setOpen(false);
      return;
    }
    try {
      await siweSignIn(c.id); // switch wallet network + sign for this chainId
      setOpen(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message.slice(0, 90) : "Network switch failed");
    }
  }

  // Wallet connected but on another network than the app → flag it on the chip.
  const mismatch = walletChain != null && walletChain !== current.id;
  const title = mismatch
    ? `Your wallet is on another network — select ${current.name} to switch`
    : sessionChain === current.id
      ? `Signed in on ${current.name}`
      : current.name;

  return (
    <div
      ref={ref}
      className="chain"
      id="netChip"
      data-netbtn=""
      role="button"
      tabIndex={0}
      aria-haspopup="menu"
      aria-expanded={open}
      title={title}
      style={{ position: "relative" }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest(".net-menu")) return;
        setOpen((o) => !o);
      }}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
          e.preventDefault();
          setOpen((o) => !o);
        }
      }}
    >
      <NetIcon c={current} id="netIc" />
      <span data-net>{current.name}</span>
      {mismatch ? <b className="net-dd" aria-label="wrong network">!</b> : <b className="net-dd">▾</b>}
      <div className={`net-menu${open ? " show" : ""}`} role="menu">
        <div className="net-h">Network</div>
        {CHAINS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="menuitem"
            data-k={c.key}
            className={`net-o${c.id === current.id ? " on" : ""}`}
            aria-disabled={!c.active}
            style={!c.active ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
            onClick={() => choose(c)}
          >
            <NetIcon c={c} />
            <span>
              {c.name}
              <small>{c.active ? (mismatch && c.id === current.id ? "Switch wallet & sign in" : c.tagline) : "Coming soon"}</small>
            </span>
            <span className="ck">{c.id === current.id ? "✓" : ""}</span>
          </button>
        ))}
        {err && <div className="net-h" style={{ textTransform: "none", letterSpacing: 0 }}>{err}</div>}
      </div>
    </div>
  );
}
