"use client";
// Network badge + exact contract the wallet is about to call, shown inside any tx UI.
// Fed by guardAction() (lib/chain/guard.ts) right before the wallet prompt, so the user
// sees WHICH network and WHICH contract they are signing for. Reuses v8's .ord-meta row.
import { useEffect, useState } from "react";
import { onTxTarget, type GuardedTarget } from "@/lib/chain/guard";
import { explorerAddressUrl } from "@/lib/chains/registry";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** `active`: only the tx UI that is currently signing shows the target (several can coexist). */
export function TxTarget({ active = true }: { active?: boolean }) {
  const [t, setT] = useState<GuardedTarget | null>(null);
  useEffect(() => onTxTarget(setT), []);
  if (!t || !active) return null;
  const href = explorerAddressUrl(t.chain.id, t.to);
  return (
    <div className="ord-meta" data-tx-target="" style={{ marginTop: 8 }}>
      <span>
        <b data-net="">{t.chain.name}</b> · {t.label}
      </span>
      <span className="mono" title={t.to}>
        {href ? (
          <a href={href} target="_blank" rel="noreferrer">
            {short(t.to)}
          </a>
        ) : (
          short(t.to)
        )}
      </span>
    </div>
  );
}
