import Link from "next/link";
import type { TokenDetail } from "@/lib/server/token";
import { Ava } from "@/components/market/Ava";
import { Chart } from "./Chart";
import { TradesHolders } from "./TradesHolders";
import { Updates } from "./Updates";
import { IndexerLag } from "@/components/shell/IndexerLag";
import { OrderPanel } from "./OrderPanel";
import { FeeCard } from "./FeeCard";
import { feeModeLabel } from "@/lib/data/types";
import { explorerAddressUrl, getChain } from "@/lib/chains/registry";

const explorerToken = (chainId: number, a: string) => (getChain(chainId)?.explorer.url ? `${getChain(chainId)!.explorer.url}/token/${a}` : "");

const Back = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
);

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="tk-stat">
      <div className="tk-stat-l">{label}</div>
      <div className="tk-stat-v">{value}</div>
    </div>
  );
}

// About-grid item — v8 uses .tk-ab-l/.tk-ab-v (distinct from the .tk-stat grid).
function AbItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="tk-ab-l">{label}</div>
      <div className="tk-ab-v">{value}</div>
    </div>
  );
}

// v8's "$X.XXM" money format for the Volume/Liquidity stats.
// Real values only; "—" when the chain/indexer can't provide one (never a placeholder number).
const moneyM = (n: number | null | undefined) =>
  n == null || !isFinite(n)
    ? "—"
    : n >= 1e6
      ? "$" + (n / 1e6).toFixed(2) + "M"
      : n >= 1e3
        ? "$" + (n / 1e3).toFixed(1) + "K"
        : "$" + n.toFixed(2);

export function TokenView({ d }: { d: TokenDetail }) {
  const t = d.ui;
  const pos = t.chg >= 0;
  const progress = Math.min(100, d.raw.progressBps / 100);
  const price = t.lastPriceUsd;
  return (
    <section className="view active" id="token">
      <Link className="back-btn back-full" href="/">{Back}Back to market</Link>
      <div className="tk-grid">
        <div className="tk-main">
          <div className="tk-card tk-chartcard">
            <div className="tk-top">
              <div className="tk-id">
                <Link className="back-btn back-ic" href="/" aria-label="Back to market">{Back}</Link>
                {/* Match v8's #tkAva exactly: gradient+letter (or logo), dressed in
                    place by /oink-ava.js (which targets #tkAva), so both render the
                    same 48px Oink avatar. */}
                {/* No id="tkAva": v8 runs dressAvatars once at load (before openToken
                    sets this), so its #tkAva stays an undressed gradient+letter. Omitting
                    the id keeps oink-ava.js from dressing ours, matching v8. */}
                <div
                  className="tk-ava"
                  style={
                    t.logo
                      ? { background: `url(${t.logo}) center/cover` }
                      : { background: `linear-gradient(135deg,hsl(${t.hue} 70% 58%),hsl(${(t.hue + 42) % 360} 72% 46%))` }
                  }
                >
                  {t.logo ? "" : t.tick[0]}
                </div>
                <div>
                  <div className="tk-name">{t.name}</div>
                  <div className="tk-tick">${t.tick}</div>
                </div>
                <span className={`tk-badge ${t.badge === "Graduated" ? "b-grad" : t.badge === "Trending" ? "b-trend" : "b-new"}`}>{t.badge}</span>
              </div>
              <div className="tk-contract">
                <a className="tk-chip" href={explorerToken(t.chainId, t.address)} target="_blank" rel="noreferrer">{t.addr}</a>
                <a className="tk-chip" href={explorerAddressUrl(t.chainId, t.address)} target="_blank" rel="noreferrer">Explorer ↗</a>
              </div>
            </div>
            <div className="tk-priceline">
              <div>
                <div className="tk-price" id="tkPrice">{price != null ? `$${price < 0.01 ? price.toPrecision(2) : price.toLocaleString(undefined, { maximumFractionDigits: 6 })}` : "—"}</div>
                {/* Match v8's exact chg text so its blanked (visibility:hidden) layout
                    width equals v8's — else the priceline wrapper rect diverges. */}
                <div className={`tk-chg ${pos ? "up" : "down"}`} id="tkChg">{pos ? "▲ +" : "▼ "}{Math.abs(t.chg)}%  ·  24h</div>
              </div>
            </div>
            <IndexerLag />
            <Chart candles={d.candles} />
          </div>

          <div className="tk-stats" id="tkStats">
            <Stat label="Market cap" value={`$${t.mc}`} />
            <Stat label="FDV" value={t.fdv === "—" ? "—" : `$${t.fdv}`} />
            <Stat label="24h Volume" value={moneyM(d.volume24hUsd)} />
            <Stat label="Holders" value={d.holderCount.toLocaleString()} />
            <Stat label="Liquidity" value={moneyM(d.liquidityUsd)} />
            <Stat label="Supply" value="1B" />
          </div>

          <TradesHolders trades={d.trades} holders={d.holders} stockDecimals={t.stockDecimals} />

          <div className="tk-card">
            <h3 className="tk-h3">About</h3>
            {/* Creator-written description from the launch metadata (IPFS); nothing generic. */}
            {d.description ? <p className="tk-desc">{d.description}</p> : null}
            <div className="tk-abgrid" id="tkAbout">
              {/* creator = the launching wallet from the TokenLaunched event (indexer) / chain fallback */}
              <AbItem label="Creator" value={<Link href={`/u/${d.raw.creator}`}>{`${d.raw.creator.slice(0, 6)}…${d.raw.creator.slice(-4)}`}</Link>} />
              <AbItem label="Contract" value={t.addr} />
              <AbItem label="Total supply" value="1,000,000,000" />
              <AbItem label="Pair" value={`${t.pair} / ${t.tick}`} />
              <AbItem label="Launched" value={t.age === "now" ? "just now" : `${t.age} ago`} />
              <AbItem label="Creator fee" value={`${(d.raw.feeBps / 100).toFixed(2)}%`} />
            </div>
            {/* v8's tokNote() appends this inside the About card. */}
            <div className="lg-note"><b>Community token.</b> Launched by its creator and not audited by COUR. The creator fee is set at launch and cannot be changed. Never invest more than you can lose.</div>
          </div>

          <Updates token={t.address} creator={d.raw.creator} />
        </div>

        <OrderPanel t={t}>
          <FeeCard chainId={t.chainId} token={t.address} tick={t.tick} pairSym={t.pair} variant="token" />
        </OrderPanel>
      </div>
    </section>
  );
}
