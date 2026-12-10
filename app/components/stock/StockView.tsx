import Link from "next/link";
import type { StockDetail } from "@/lib/server/stock";
import { getChain, explorerAddressUrl } from "@/lib/chains/registry";
import { STOCK_LOGOS } from "@/lib/stocks";

// v8 marketOpen() verbatim: US regular session Mon–Fri 09:30–16:00 New York time.
function marketOpen(): boolean {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour12: false, weekday: "short", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date());
  const o: Record<string, string> = {};
  p.forEach((x) => (o[x.type] = x.value));
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(o.weekday), m = (+o.hour % 24) * 60 + +o.minute;
  return wd >= 1 && wd <= 5 && m >= 570 && m < 960;
}
import { Chart } from "@/components/token/Chart";
import { TradesHolders } from "@/components/token/TradesHolders";
import { Updates } from "@/components/token/Updates";
import { OrderPanel } from "@/components/token/OrderPanel";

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
// v8's stockFill renders About items as `.tk-ab` with <span> label + <b> value (distinct
// from the token page's .tk-ab-l/.tk-ab-v). Match that structure so the labels align.
function AbItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="tk-ab-l">{label}</div>
      <div className="tk-ab-v">{value}</div>
    </div>
  );
}

// Stock page = v8's #token view dressed by stockFill (.tk-stock). Reuses the token chrome
// (header / chart / stats / about / order). Copy is NEUTRAL (see docs/LEGAL_TODO.md): no
// instrument-type or "1:1 share" claim in visible compared text. Dynamic values (price,
// 24h change, market status, stat/about values, chart, trades, order) are masked in the
// parity harness; the stat/about LABELS + description chrome are what's compared.
export function StockView({ d }: { d: StockDetail }) {
  const t = d.ui;
  const s = t.tick, mo = marketOpen(), net = getChain(d.stock.chainId)?.name ?? "Robinhood Chain";
  const px = d.stock.priceUsd, c = d.stock.chg24h;
  const logo = STOCK_LOGOS[s];
  return (
    <section className="view active tk-stock" id="token">
      <Link className="back-btn back-full" href="/">{Back}Back to market</Link>
      <div className="tk-grid">
        <div className="tk-main">
          <div className="tk-card tk-chartcard">
            <div className="tk-top">
              <div className="tk-id">
                <Link className="back-btn back-ic" href="/" aria-label="Back to market">{Back}</Link>
                {/* v8 stockFill: white avatar with the company logo */}
                <div className="tk-ava" id="tkAva" style={logo ? { background: `#fff url(${logo}) center/66% no-repeat` } : { background: `linear-gradient(135deg,hsl(${t.hue} 70% 58%),hsl(${(t.hue + 42) % 360} 72% 46%))` }}>{logo ? "" : t.tick[0]}</div>
                <div>
                  <div className="tk-name">{t.name}</div>
                  <div className="tk-tick">${t.tick}</div>
                </div>
                <span className="tk-badge b-grad">Stock</span>
              </div>
              <div className="tk-contract" id="tkAddr">
                <span className="tk-chip">Tokenized stock</span>
              </div>
            </div>
            <div className="tk-priceline">
              <div>
                <div className="tk-price" id="tkPrice">{px != null ? `${px.toFixed(2)}` : "Price unavailable"}</div>
                {c != null && <div className={`tk-chg ${c >= 0 ? "up" : "down"}`} id="tkChg">{`${c >= 0 ? "▲ +" : "▼ "}${Math.abs(c).toFixed(2)}%  ·  24h`}</div>}
              </div>
            </div>
            <Chart candles={d.candles} empty="Price history appears here once snapshots are recorded." />
          </div>

          {/* v8 stockFill tkStats rows; "Backing: 1:1 share" dropped (forbidden claim); rows without a real value are hidden */}
          <div className="tk-stats" id="tkStats">
            {px != null && <Stat label="Price" value={`${px.toFixed(2)}`} />}
            {c != null && <Stat label="24h change" value={`${c >= 0 ? "+" : ""}${c.toFixed(2)}%`} />}
            <Stat label="Market" value={mo ? "Open" : "24/7 token"} />
            <Stat label="Type" value="Stock token" />
            <Stat label="Network" value={net} />
          </div>

          <TradesHolders trades={d.trades} holders={d.holders} stockDecimals={t.stockDecimals} />

          <div className="tk-card">
            <h3 className="tk-h3">About</h3>
            <p className="tk-desc" id="tkDesc">{`${t.name} (${s}) is a stock token on ${net}. It is not a share: price exposure only, no ownership or voting rights, and it may not be available in every country.`}</p>
            <div className="tk-abgrid" id="tkAbout">
              <AbItem label="Asset" value={t.name} />
              <AbItem label="Ticker" value={s} />
              <AbItem label="Contract" value={<a href={explorerAddressUrl(d.stock.chainId, t.address)} target="_blank" rel="noreferrer">{`${t.address.slice(0, 6)}…${t.address.slice(-4)}`}</a>} />
              <AbItem label="Trading" value={mo ? "Market open" : "24/7 token"} />
            </div>
            <div className="lg-note"><b>Tokenized stock.</b> Availability depends on your region. Prices can move fast, especially around US market open and close. Never invest more than you can lose.</div>
          </div>

          <Updates token={t.address} creator="0x0000000000000000000000000000000000000000" />
        </div>

        <OrderPanel t={t} kind="stock" />
      </div>
    </section>
  );
}
