"use client";
// Onboarding coachmark tour — verbatim port of design/cour-v8.html "7. onboarding tour"
// (#oxTour .sp spotlight + .bb bubble with the Oink guide; CSS in public/v8.css).
// Same 3 steps, same auto-start rule (home view, first visit, nothing else open, not under
// webdriver unless ?tour=1), same freeze-behind / Esc / Skip, remembered in localStorage.
// Re-open any time from the footer "Take the tour" link (event "cour:tour").
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

const TK = "cour-tour-v1";
const STEPS: [string, string, string][] = [
  [".btn-connect", "Connect", "Connect your wallet to see your balances and buy tokens."],
  ["[data-oxt]", "Pick a token", "Tap any token to see its chart, stats and the buy button."],
  ["#navPlus", "Launch yours", "Tap the plus to launch your own token next to a stock."],
];

function vis(el: Element | null): el is HTMLElement {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight + 400;
}
// the "pick a token" step points at the card in the middle of the first row
function markToken() {
  document.querySelectorAll("[data-oxt]").forEach((e) => e.removeAttribute("data-oxt"));
  const row = document.querySelector("#sections .hscroll");
  if (!row) return;
  let cs = [...row.querySelectorAll(".card")].filter((c) => {
    const r = c.getBoundingClientRect();
    return r.width > 20 && r.right > 0 && r.left < innerWidth;
  });
  if (!cs.length) cs = [...row.querySelectorAll(".card")];
  if (!cs.length) return;
  const mid = innerWidth / 2;
  let best = cs[0], bd = 1e9;
  cs.forEach((c) => {
    const r = c.getBoundingClientRect(), d = Math.abs(r.left + r.width / 2 - mid);
    if (d < bd) (bd = d), (best = c);
  });
  best.setAttribute("data-oxt", "1");
}
// React may re-render the card and drop the data-oxt mark, so re-mark on every lookup.
function q(sel: string): Element | null {
  if (sel === "[data-oxt]" && !document.querySelector(sel)) markToken();
  return document.querySelector(sel);
}
const blocked = () =>
  !!document.querySelector(".lg-ov.show,.modal-back.show,.ok-ov,.pm-back.show,.cs-panel.open,#oxCel.show,.rg-back.show,.up-back.show,.tl-back.show");

export function OnboardingTour() {
  const path = usePathname();
  const [seq, setSeq] = useState<typeof STEPS>([]);
  const [ti, setTi] = useState(0);
  const tour = useRef<HTMLDivElement>(null);
  const open = seq.length > 0;

  const end = useCallback(() => {
    setSeq([]);
    document.documentElement.classList.remove("ox-touring");
    try {
      localStorage.setItem(TK, "1");
    } catch {}
  }, []);

  const start = useCallback(() => {
    if (location.pathname !== "/") return;
    markToken();
    const s = STEPS.filter((x) => vis(q(x[0])));
    if (!s.length) return;
    setTi(0);
    setSeq(s);
    document.documentElement.classList.add("ox-touring");
  }, []);

  const place = useCallback(() => {
    const t = tour.current, s = seq[ti];
    if (!t || !s) return;
    const el = q(s[0]);
    if (!vis(el)) return;
    const r = el.getBoundingClientRect(), sp = t.querySelector<HTMLElement>(".sp")!, bb = t.querySelector<HTMLElement>(".bb")!, pad = 6;
    Object.assign(sp.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
    const bw = Math.min(262, innerWidth - 24), bh = bb.offsetHeight || 130, below = r.bottom + pad + 14 + bh < innerHeight;
    let top = below ? r.bottom + pad + 14 : Math.max(56, r.top - pad - 14 - bh);
    if (!below && top < 56) top = Math.min(innerHeight - bh - 8, r.bottom + pad + 14);
    const left = Math.max(12, Math.min(innerWidth - bw - 12, r.left + r.width / 2 - bw / 2));
    bb.style.left = left + "px";
    bb.style.top = top + "px";
    bb.querySelector<HTMLElement>(".oxpg")!.style.top = (top < r.top ? bh - 4 : -46) + "px";
  }, [seq, ti]);

  // step change: scroll target into view, place, re-place after layout settles (v8 timings)
  useEffect(() => {
    if (!open) return;
    const s = seq[ti];
    try {
      q(s[0])?.scrollIntoView({ block: "center", behavior: "auto" });
    } catch {}
    place();
    const a = setTimeout(place, 60), b = setTimeout(place, 350);
    window.addEventListener("resize", place);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
      window.removeEventListener("resize", place);
    };
  }, [open, seq, ti, place]);

  // freeze the page behind the tour; Esc ends it
  useEffect(() => {
    if (!open) return;
    const t = tour.current!;
    const stop = (e: Event) => e.preventDefault();
    t.addEventListener("wheel", stop, { passive: false });
    t.addEventListener("touchmove", stop, { passive: false });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return end();
      if (/^( |PageUp|PageDown|Home|End|ArrowUp|ArrowDown)$/.test(e.key) && !(e.target as HTMLElement)?.closest?.("#oxTour")) e.preventDefault();
    };
    document.addEventListener("keydown", key, true);
    return () => {
      t.removeEventListener("wheel", stop);
      t.removeEventListener("touchmove", stop);
      document.removeEventListener("keydown", key, true);
    };
  }, [open, end]);

  // auto-start on the first home visit, once nothing else is open for ~2 s (v8 rule)
  useEffect(() => {
    if (path !== "/") return;
    let seen = false;
    try {
      seen = !!localStorage.getItem(TK);
    } catch {}
    const force = /[?&]tour=1/.test(location.search);
    if ((seen || navigator.webdriver) && !force) return;
    let ok = 0;
    const iv = setInterval(() => {
      if (blocked()) return void (ok = 0);
      if (++ok >= 3) {
        clearInterval(iv);
        start();
      }
    }, 700);
    return () => clearInterval(iv);
  }, [path, start]);

  useEffect(() => {
    const on = () => start();
    window.addEventListener("cour:tour", on);
    return () => window.removeEventListener("cour:tour", on);
  }, [start]);

  const s = seq[ti];
  const guide = open && (window as any).okCastSvg ? (window as any).okCastSvg("plain") : "";
  return (
    <div id="oxTour" ref={tour} className={open ? "show" : undefined}>
      <div className="sp" />
      <div className="bb">
        <div className="oxpg" dangerouslySetInnerHTML={{ __html: guide }} />
        <b className="h">{s ? `Step ${ti + 1} of ${seq.length} · ${s[1]}` : ""}</b>
        <span className="x">{s?.[2]}</span>
        <div className="r">
          <span className="sk" onClick={end}>Skip</span>
          <button className="ox-btn nx" onClick={() => (ti + 1 >= seq.length ? end() : setTi(ti + 1))}>
            {ti === seq.length - 1 ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
