import type { StockPrice } from "@/lib/server/stocks";

// v8 right rail: Live News (news-box) + Top Movers (movers). §B3:
//  • Top Movers is built from REAL v3 stock prices (24h change); stocks without a
//    real 24h figure are omitted, never shown with a fabricated number.
//  • Live News has no real feed yet → a clean empty state, never fake headlines.
export function NewsPanel({ stocks }: { stocks: StockPrice[] }) {
  const movers = stocks
    .filter((s): s is StockPrice & { chg24h: number } => s.chg24h !== null)
    .sort((a, b) => Math.abs(b.chg24h) - Math.abs(a.chg24h))
    .slice(0, 8);

  const emptyStyle: React.CSSProperties = {
    fontFamily: "var(--mono)",
    fontSize: 12,
    color: "var(--muted)",
    lineHeight: 1.5,
    padding: "14px 2px",
  };

  return (
    <div className="news-panel">
      <div className="news-box">
        <div className="news-head">
          <span className="news-live"><span className="news-dot" />Live News</span>
          <span className="news-sub">Web3 · Stocks</span>
        </div>
        <div className="news-list" id="newsList">
          <div style={emptyStyle}>
            No live news yet. Headlines will appear here once a real market &amp; on-chain
            feed is connected.
          </div>
        </div>
      </div>
      <div className="movers">
        <div className="movers-head">Top Movers <span>24h</span></div>
        <div className="movers-list" id="moversList">
          {movers.length === 0 ? (
            <div style={{ ...emptyStyle, padding: "8px 2px" }}>
              No 24h moves yet.
            </div>
          ) : (
            movers.map((m) => (
              <a key={m.sym} className="mover" href={`/stock/${m.sym}`} style={{ cursor: "pointer" }}>
                <span className="mv-logo">{m.logo ? <img src={m.logo} alt="" /> : <b style={{ font: "700 11px var(--mono)" }}>{m.sym.slice(0, 2)}</b>}</span>
                <span className="mv-tick">{m.sym}</span>
                <span className="mv-price">{m.priceUsd !== null ? `$${m.priceUsd.toFixed(2)}` : "—"}</span>
                <span className={`mv-chg ${m.chg24h >= 0 ? "up" : "down"}`}>
                  {m.chg24h >= 0 ? "+" : ""}{m.chg24h.toFixed(1)}%
                </span>
              </a>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
