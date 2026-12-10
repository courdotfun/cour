"use client";
// Live event toasts — v8 `.toaster` / `.toast` markup + CSS (public/v8.css) and placement
// (under the search bar, scaled with the stage; top-centre on mobile), home view only like v8.
// v8 fired a RANDOM DEMO pool every few seconds; here toasts fire ONLY for real indexer events
// that happen after the page opened (§3): new launches, graduations, and large buys (≥ $1,000).
// With no activity the toaster stays empty. Rendered with React (no innerHTML) because token
// symbols are user-supplied.
import { useEffect, useRef, useState, type ReactElement } from "react";
import { usePathname } from "next/navigation";

type Cat = "newtoken" | "grad" | "whale";
type Toast = { id: string; cat: Cat; tick?: string; hue?: number; logo?: string | null; lead?: string; bold: string; tail?: string; out?: boolean };

const WHALE_USD = 1000;
const POLL_MS = 15_000;
const IC = { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const ICONS: Record<Cat, ReactElement> = {
  grad: (
    <svg {...IC}><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" /><path d="M22 10v6" /><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5" /></svg>
  ),
  whale: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path fill="currentColor" d="M2.8 13.4c0-3.3 3.1-6 7-6 3.5 0 6.4 2.1 7 5l2.5-1.7c.5-.35 1.2.02 1.2.66v5.3c0 .64-.7 1.01-1.2.66L18.8 15.6c-.6 2.9-3.5 5-7 5-1 0-1.9-.17-2.8-.48-1 .77-2.4 1.15-3.9.96-.38-.05-.5-.48-.2-.74.55-.48.94-1.06 1.14-1.78C3.66 16.5 2.8 15 2.8 13.4Z" /><circle cx="7.5" cy="12.4" r="1.05" fill="#0b1220" /><path fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" d="M8.6 6.1c-.2-1.2 0-2.3.7-3.1M10.7 6.1c.1-1.2.7-2.1 1.6-2.8" /></svg>
  ),
  newtoken: (
    <svg {...IC}><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z" /></svg>
  ),
};

function hueOf(addr: string): number {
  let h = 0;
  for (let i = 2; i < addr.length; i++) h = (h * 31 + addr.charCodeAt(i)) % 360;
  return h;
}
const usdShort = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`);

export function LiveToasts() {
  const path = usePathname();
  const home = path === "/";
  const [toasts, setToasts] = useState<Toast[]>([]);
  const host = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<string>());
  const since = useRef(Math.floor(Date.now() / 1000));
  const queue = useRef<Toast[]>([]);

  // ---- placement (v8 stage-fit logic for .toaster)
  useEffect(() => {
    const place = () => {
      const t = host.current;
      if (!t) return;
      if (window.innerWidth <= 820) {
        Object.assign(t.style, { transformOrigin: "top center", top: "8px", left: "50%", right: "auto", transform: "translateX(-50%)" });
        return;
      }
      const s = Math.min(1, window.innerWidth / 1920);
      const sb = document.querySelector(".search-top");
      const r = sb ? sb.getBoundingClientRect() : null;
      Object.assign(t.style, {
        right: "auto",
        transformOrigin: "top center",
        top: Math.max(12, Math.round((r ? r.bottom : 64) + 12 * s)) + "px",
        left: (r ? r.left + r.width / 2 : window.innerWidth / 2) + "px",
        transform: `translateX(-50%) scale(${s})`,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [home]);

  // ---- real events → queue
  useEffect(() => {
    if (!home) return;
    let live = true;
    const j = (p: string) => fetch(`/api/ix${p}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const poll = async () => {
      const [fresh, grad, trades] = await Promise.all([
        j("/tokens?filter=new&limit=10"),
        j("/tokens?filter=graduated&limit=10"),
        j("/trades?limit=30"),
      ]);
      if (!live) return;
      const sym = new Map<string, string>();
      for (const t of [...(fresh?.tokens ?? []), ...(grad?.tokens ?? [])]) sym.set(String(t.address).toLowerCase(), (t.symbol ?? "").toUpperCase());
      const add = (t: Toast) => {
        if (seen.current.has(t.id)) return;
        seen.current.add(t.id);
        queue.current.push(t);
      };
      for (const t of fresh?.tokens ?? []) {
        if (t.launchedAt > since.current) {
          const tick = (t.symbol ?? "TOKEN").toUpperCase();
          add({ id: "l:" + t.address, cat: "newtoken", tick, hue: hueOf(t.address), lead: "New launch: ", bold: "$" + tick });
        }
      }
      for (const t of grad?.tokens ?? []) {
        if (t.graduatedAt && t.graduatedAt > since.current) {
          const tick = (t.symbol ?? "TOKEN").toUpperCase();
          add({ id: "g:" + t.address, cat: "grad", tick, hue: hueOf(t.address), bold: "$" + tick, tail: " just graduated" });
        }
      }
      for (const tr of trades?.trades ?? []) {
        if (tr.ts <= since.current || tr.side !== "buy" || tr.priceUsd == null) continue;
        const usd = (Number(tr.tokenAmount) / 1e18) * tr.priceUsd;
        if (usd < WHALE_USD) continue;
        const tick = sym.get(String(tr.token).toLowerCase());
        add({ id: "w:" + tr.id, cat: "whale", lead: "Whale bought ", bold: `${usdShort(usd)}${tick ? " $" + tick : ""}` });
      }
    };
    poll();
    const iv = setInterval(() => !document.hidden && poll(), POLL_MS);
    // drip the queue: one toast at a time, max 3 on screen, each leaves after 3.6 s (v8 timings)
    const drip = setInterval(() => {
      const next = queue.current.shift();
      if (!next) return;
      setToasts((ts) => [...ts, next].slice(-3));
      setTimeout(() => setToasts((ts) => ts.map((x) => (x.id === next.id ? { ...x, out: true } : x))), 3600);
      setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== next.id)), 4020);
    }, 1500);
    return () => {
      live = false;
      clearInterval(iv);
      clearInterval(drip);
    };
  }, [home]);

  return (
    <div className="toaster" id="toaster" ref={host} style={home ? undefined : { display: "none" }} aria-live="polite">
      {home &&
        toasts.map((t) => (
          <div key={t.id} className={`toast${t.out ? " out" : ""}`} data-cat={t.cat}>
            {t.tick ? (
              <span className="toast-logo" style={{ background: `linear-gradient(135deg,hsl(${t.hue} 70% 58%),hsl(${((t.hue ?? 0) + 42) % 360} 72% 46%))` }}>
                {t.tick[0]}
              </span>
            ) : (
              <span className={`toast-ic ${t.cat}`}>{ICONS[t.cat]}</span>
            )}
            <span className="toast-msg">
              {t.lead}
              <b>{t.bold}</b>
              {t.tail}
            </span>
          </div>
        ))}
    </div>
  );
}
