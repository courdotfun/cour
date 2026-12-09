"use client";
import { useEffect, useState } from "react";

// Honest delay notice: when the indexer is >2 min behind, history/charts/trades are
// stale (prices & trading are on-chain and unaffected). v8-styled inline note.
const THRESHOLD_S = 120;

export function IndexerLag({ compact }: { compact?: boolean }) {
  const [lag, setLag] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const r = await fetch("/api/indexer-status", { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { lagSeconds: number | null };
        if (alive) setLag(j.lagSeconds);
      } catch {
        /* ignore */
      }
    };
    poll();
    const id = setInterval(poll, 30_000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (lag === null || lag <= THRESHOLD_S) return null;
  const mins = Math.max(1, Math.round(lag / 60));

  return (
    <div
      className="idx-lag"
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 7,
        fontFamily: "var(--mono)",
        fontSize: compact ? 11 : 12,
        color: "var(--muted)",
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        padding: compact ? "5px 9px" : "7px 11px",
        margin: compact ? "0 0 8px" : "8px 0",
      }}
    >
      <span
        aria-hidden
        style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--amber, #f0b429)", flex: "none" }}
      />
      History &amp; chart delayed ~{mins} min. Prices and trading are live (on-chain).
    </div>
  );
}
