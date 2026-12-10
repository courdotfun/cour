"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toggleTheme, nextThemeLabel } from "@/lib/theme";
import { BRAND_WM } from "./brandLogo";
import { NetworkChip } from "./NetworkChip";
import { connect as walletConnect, onWalletChange } from "@/lib/chain/wallet";
import { useBalances, fmtUsdShort } from "@/lib/useBalances";

type SearchResults = {
  tokens: { address: string; name?: string | null; symbol?: string | null }[];
  stocks: { symbol: string; address: string }[];
  users: { address: string; name: string | null }[];
};

export function Header() {
  const [themeLbl, setThemeLbl] = useState("Dark");
  const [q, setQ] = useState("");
  const [res, setRes] = useState<SearchResults | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false); // phone drawer: network / theme / sound
  const searchRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { balances } = useBalances();

  useEffect(() => setThemeLbl(nextThemeLabel()), []);
  // One wallet state for the whole app (lib/chain/wallet): connects made anywhere show here.
  useEffect(() => onWalletChange((w) => setAccount(w.address)), []);

  // ⌘K / Ctrl-K focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // debounced search → /api/search
  useEffect(() => {
    if (q.trim().length < 1) {
      setRes(null);
      return;
    }
    const ac = new AbortController();
    const id = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, { signal: ac.signal });
        setRes(await r.json());
      } catch {}
    }, 180);
    return () => {
      clearTimeout(id);
      ac.abort();
    };
  }, [q]);

  async function connect() {
    const eth = (window as any).ethereum;
    if (!eth) {
      alert("No wallet found. Install MetaMask or a compatible wallet.");
      return;
    }
    try {
      await walletConnect(eth);
    } catch {}
  }
  const short = account ? account.slice(0, 6) + "…" + account.slice(-4) : null;

  return (
    <header className={toolsOpen ? "hd-open" : undefined}>
      <div className="brand" role="link" aria-label="COUR home" onClick={() => router.push("/")} dangerouslySetInnerHTML={{ __html: BRAND_WM }} />
      <div className="bar">
        <div className="search-top">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            id="topSearch"
            ref={searchRef}
            placeholder="Search tokens, stocks, addresses…"
            autoComplete="off"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="search-results" id="searchResults" style={{ display: res ? "block" : "none" }}>
            {res?.tokens?.map((t) => (
              <Link key={t.address} className="sr-item" href={`/token/${t.address}`} onClick={() => setQ("")}>
                {(t.name ?? t.symbol ?? t.address)} <span className="sr-sub">${t.symbol}</span>
              </Link>
            ))}
            {res?.users?.map((u) => (
              <Link key={u.address} className="sr-item" href={`/u/${u.address}`} onClick={() => setQ("")}>
                {u.name ?? u.address}
              </Link>
            ))}
            {res && !res.tokens?.length && !res.users?.length && !res.stocks?.length ? (
              <div className="sr-item sr-empty">No results</div>
            ) : null}
          </div>
          <span className="kbd">⌘K</span>
        </div>
        <div className="spacer" />
        {/* Desktop: these sit inline (display:contents). Phones (≤820px): one-row header, so they
            live in a small drawer opened by the ⋯ button (styles/globals.css "phone header"). */}
        <div className="hd-tools" onClick={(e) => { if ((e.target as HTMLElement).closest(".theme-btn")) setToolsOpen(false); }}>
        <NetworkChip />
        <button className="theme-btn" title="Switch theme" aria-label="Switch theme" onClick={() => { (window as unknown as { eonSfx?: (n: string) => void }).eonSfx?.("theme"); toggleTheme(); setThemeLbl(nextThemeLabel()); }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2" />
            <circle cx="9" cy="10" r="1" fill="currentColor" />
            <circle cx="15" cy="10" r="1" fill="currentColor" />
          </svg>
          <span id="themeLbl">{themeLbl}</span>
        </button>
        <button className="theme-btn snd-btn off" id="sndBtn" type="button" aria-label="Sound off" title="Sound off">
          <svg className="snd-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6" /><path d="M18.3 6.5a7.5 7.5 0 0 1 0 11" /></svg>
          <svg className="snd-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></svg>
        </button>
        </div>
        <button type="button" className="hd-more" aria-label="More settings" aria-expanded={toolsOpen} onClick={() => setToolsOpen((o) => !o)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
        </button>
        {account ? (
          // v8 renderHeader(): connected wallet chip — real total value + short address → profile
          <button className="w-chip" onClick={() => router.push("/profile")} aria-label="Open your profile">
            <span className="w-chip-ava">{account.slice(2, 4).toUpperCase()}</span>
            <span className="w-chip-txt">
              <b>{balances ? fmtUsdShort(balances.totalUsd) : "…"}</b>
              <span>{short}</span>
            </span>
          </button>
        ) : (
          <button className="btn-connect" onClick={connect}>Connect</button>
        )}
      </div>
    </header>
  );
}
