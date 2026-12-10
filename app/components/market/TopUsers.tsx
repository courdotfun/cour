"use client";
// Home "Top users" — v8 podium (crown + gold glow/sheen), ranked list, "See top 100" modal and
// the user quick-view card. Markup + CSS verbatim from design/cour-v8.html (public/v8.css);
// every value is REAL:
//   • ranking / volume / trades: indexer /top-users?window=24h (label follows what the indexer
//     actually returned — "24h" or "all-time"), names: app profiles
//   • quick-view: followers/following + Follow (POST /api/follow, SIWE), portfolio value,
//     holdings and tier (from real portfolio USD), "View full profile" → /u/<address>
// v8's demo-only bits are dropped (§3/§4): fake "verified" checks, 30d PnL, "Joined".
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getClientSession, siweSignIn } from "@/lib/auth-client";

export type TopUser = { address: string; volumeUsd: number; tradeCount: number; name?: string | null };

const TIERS: [string, string, string, number][] = [
  ["bokek", "Broke", "#9aa3ad", 0],
  ["udang", "Shrimp", "#ff9f43", 100],
  ["ikan", "Fish", "#e9edf5", 1000],
  ["hiu", "Shark", "#6b7280", 10000],
  ["paus", "Whale", "#ffc94a", 100000],
];
const tierIdx = (usd: number) => TIERS.reduce((t, x, i) => (usd >= x[3] ? i : t), 0);
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const short = (a: string) => a.slice(0, 6) + "…" + a.slice(-4);
const hashIdx = (a: string) => [...a.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const CROWN =
  '<svg class="tu-crown" viewBox="0 0 26 20" fill="currentColor" aria-hidden="true"><path d="M2 6l5.5 4.5L13 2l5.5 8.5L24 6l-2 12H4L2 6Z"/><rect x="4" y="17" width="18" height="2.4" rx="1.2"/></svg>';

function useArt() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let n = 0;
    const iv = setInterval(() => {
      if ((window as any).okHeadSvg || ++n > 50) {
        setReady(true);
        clearInterval(iv);
      }
    }, 100);
    return () => clearInterval(iv);
  }, []);
  return ready;
}
function Head({ a, ready }: { a: string; ready: boolean }) {
  const html = ready && (window as any).okHeadSvg ? (window as any).okHeadSvg(hashIdx(a)) : "";
  return <div className="tu-ava" dangerouslySetInnerHTML={{ __html: html }} />;
}
const displayName = (u: TopUser) => u.name || short(u.address);

type Pf = { totalValueUsd: number; positions: { token: string; symbol: string | null; valueUsd: number | null }[] };

function Profile({ u, rank, windowLabel, ready, onClose }: { u: TopUser; rank: number; windowLabel: string; ready: boolean; onClose: () => void }) {
  const router = useRouter();
  const a = u.address.toLowerCase();
  const [pf, setPf] = useState<Pf | null>(null);
  const [fl, setFl] = useState<{ followers: number; following: number; isFollowing: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/ix/portfolio/${a}`).then((r) => r.json()).then(setPf).catch(() => setPf(null));
    fetch(`/api/follow?address=${a}`).then((r) => r.json()).then(setFl).catch(() => setFl(null));
  }, [a]);
  const port = pf?.totalValueUsd ?? 0;
  const ti = tierIdx(port);
  const t = TIERS[ti];
  const holds = (pf?.positions ?? []).filter((p) => (p.valueUsd ?? 0) > 0).sort((x, y) => (y.valueUsd ?? 0) - (x.valueUsd ?? 0)).slice(0, 3);
  const pig = (k: string) =>
    ready && (window as any).okPigSvg
      ? (window as any).okPigSvg(k).replace('viewBox="0 0 120 120"', 'viewBox="8 2 104 100"').replace(/<ellipse class="ok-shadow"[^>]*><\/ellipse>/, "")
      : "";

  async function follow() {
    setMsg(null);
    try {
      if (!(await getClientSession())) await siweSignIn();
      const on = !fl?.isFollowing;
      const r = await fetch("/api/follow", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target: a, action: on ? "follow" : "unfollow" }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Follow failed");
      setFl((f) => (f ? { ...f, isFollowing: on, followers: f.followers + (on ? 1 : -1) } : f));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Follow failed");
    }
  }

  return (
    <div className="up-card" style={{ ["--uc" as any]: t[2], ["--ug" as any]: t[2] + "66" }} data-user-card="">
      <button className="up-x" aria-label="Close" onClick={onClose}>×</button>
      <div className="up-hd">
        <div className="up-ava" dangerouslySetInnerHTML={{ __html: ready && (window as any).okHeadSvg ? (window as any).okHeadSvg(hashIdx(a)) : "" }} />
        <div className="up-nm">{displayName(u)}</div>
        <div className="up-ad">
          <span>{short(a)}</span>
          <button className="up-cp" onClick={() => { navigator.clipboard?.writeText(a).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1400); }}>{copied ? "Copied" : "Copy"}</button>
        </div>
        <div className="up-chips">
          <span className="up-chip"><i />{t[1]} tier</span>
          <span className="up-chip">Rank #{rank} · {windowLabel}</span>
        </div>
        <div className="up-fl">
          <span><b>{fl ? fl.followers : "—"}</b> followers</span>
          <span><b>{fl ? fl.following : "—"}</b> following</span>
        </div>
        <div className="up-act">
          <button className={`up-follow${fl?.isFollowing ? " on" : ""}`} onClick={follow}>{fl?.isFollowing ? "Following" : "Follow"}</button>
          <button className="up-view" onClick={() => { onClose(); router.push(`/u/${a}`); }}>View full profile</button>
        </div>
        {msg && <div className="up-note">{msg}</div>}
      </div>
      <div className="up-st">
        <div><small>Portfolio</small><b>{pf ? money(port) : "—"}</b></div>
        <div><small>{windowLabel === "24h" ? "24h volume" : "Volume"}</small><b>{money(u.volumeUsd)}</b></div>
        <div><small>{windowLabel === "24h" ? "Trades 24h" : "Trades"}</small><b>{u.tradeCount}</b></div>
        <div><small>Holdings</small><b>{pf ? pf.positions.length : "—"}</b></div>
      </div>
      {holds.length > 0 && (
        <>
          <div className="up-h">Top holdings</div>
          {holds.map((h) => {
            const share = port > 0 ? Math.round(((h.valueUsd ?? 0) / port) * 100) : 0;
            return (
              <div className="up-hold" key={h.token}>
                <span>${(h.symbol ?? "").toUpperCase()}</span>
                <div className="up-bar"><i style={{ width: share * 2 + "%" }} /></div>
                <em>{share}%</em>
              </div>
            );
          })}
        </>
      )}
      <div className="up-h">Badges</div>
      <div className="up-bd">
        {TIERS.map((x, j) => (
          <div key={x[0]} className={j <= ti ? "" : "lk"}>
            <div className="m" style={{ background: x[2] }} dangerouslySetInnerHTML={{ __html: pig(x[0]) }} />
            {x[1]}
          </div>
        ))}
      </div>
    </div>
  );
}

export function TopUsers({ users, window: win }: { users: TopUser[]; window: "24h" | "all" }) {
  const ready = useArt();
  const [list, setList] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const windowLabel = win === "24h" ? "24h" : "all-time";
  const top = users[0]?.volumeUsd || 1;
  const pod = useMemo(() => [1, 0, 2].filter((i) => users[i]), [users]);

  useEffect(() => {
    const anyOpen = list || open !== null;
    document.documentElement.style.overflow = anyOpen ? "hidden" : "";
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (open !== null) setOpen(null);
      else setList(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = "";
    };
  }, [list, open]);

  if (!users.length) return null;
  const row = (u: TopUser, i: number) => (
    <div key={u.address} className={`tu-row r${i + 1}`} data-ua={u.address} role="button" tabIndex={0} aria-label={`Open profile ${short(u.address)}`}
      style={{ ["--w" as any]: Math.round((u.volumeUsd / top) * 100) }}
      onClick={() => setOpen(i)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpen(i))}>
      <div className="tu-rk">{i + 1}</div>
      <Head a={u.address} ready={ready} />
      <div className="tu-in"><div className="tu-nm">{displayName(u)}</div><div className="tu-sb">{u.tradeCount} trades</div></div>
      <div className="tu-v">{money(u.volumeUsd)}</div>
    </div>
  );

  return (
    <div id="topUsers">
      <div className="row-head"><h2>Top users <span className="rh-count">{windowLabel}</span></h2></div>
      <div className="tu-pod">
        {pod.map((i) => {
          const u = users[i];
          return (
            <div key={u.address} className={`tu-pc p${i + 1}`} data-ua={u.address} role="button" tabIndex={0} aria-label={`Open profile ${short(u.address)}`}
              onClick={() => setOpen(i)} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpen(i))}>
              {i === 0 ? <span dangerouslySetInnerHTML={{ __html: CROWN }} /> : <div className="tu-medal">{i + 1}</div>}
              <Head a={u.address} ready={ready} />
              <div className="tu-nm">{displayName(u)}</div>
              <div className="tu-v">{money(u.volumeUsd)}</div>
              <div className="tu-sb">{u.tradeCount} trades</div>
            </div>
          );
        })}
      </div>
      <div className="tu-list">{users.slice(3, 10).map((u, j) => row(u, j + 3))}</div>
      {users.length > 3 && (
        <button className="tu-all" data-tuall="" onClick={() => setList(true)}>
          See top {Math.min(users.length, 100)} <span aria-hidden="true">›</span>
        </button>
      )}

      <div className={`tl-back${list ? " show" : ""}`} role="dialog" aria-modal="true" aria-label="Top users" onClick={(e) => e.target === e.currentTarget && setList(false)}>
        {list && (
          <div className="tl-card">
            <button className="up-x" aria-label="Close" onClick={() => setList(false)}>×</button>
            <div className="tl-hd">Top {Math.min(users.length, 100)} users<small>Ranked by {windowLabel} volume</small></div>
            <div className="tl-ls">{users.slice(0, 100).map((u, i) => row(u, i))}</div>
          </div>
        )}
      </div>
      <div className={`up-back${open !== null ? " show" : ""}`} role="dialog" aria-modal="true" aria-label="User profile" onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
        {open !== null && users[open] && <Profile u={users[open]} rank={open + 1} windowLabel={windowLabel} ready={ready} onClose={() => setOpen(null)} />}
      </div>
    </div>
  );
}
