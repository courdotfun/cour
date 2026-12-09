import { STOCK_NAME, STOCK_PRICE, STOCK_LOGOS } from "@/lib/stocks";
import type { StockPrice } from "@/lib/server/stocks";
import { Spark } from "./Spark";

// Port of v8 stockCard(). In production `data` carries the REAL off-chain v3 TWAP
// price + 24h change (null → "—", never fabricated). Without `data` (visual-parity
// FIXTURE mode) it falls back to the static demo values that match design/cour-v8.html.
// §B5: no "1:1 share" backing claim — the row-level note already states these are
// tokenized debt securities, price-exposure only.
export function StockCard({ sym, data }: { sym: string; data?: StockPrice }) {
  const logo = data?.logo ?? STOCK_LOGOS[sym];
  const name = data?.name ?? STOCK_NAME[sym] ?? sym;
  const price = data ? data.priceUsd : (STOCK_PRICE[sym] ?? 0);
  const chg = data ? data.chg24h : 0; // fixture mode shows 0.00% (masked in harness)
  const chgUp = (chg ?? 0) >= 0;

  const href = data ? `/stock/${sym}` : undefined;
  const Card = href ? "a" : "div";

  return (
    <Card className="card stk-card" data-stk={sym} {...(href ? { href } : {})}>
      <div className="card-top">
        <div className="ava" style={{ background: "#fff" }}>
          {logo ? <img src={logo} alt="" style={{ width: "58%", height: "58%", objectFit: "contain" }} /> : sym[0]}
        </div>
        <div>
          <div className="name">{sym}</div>
          <div className="tick">{name}</div>
        </div>
        <span className="badge b-trend">24/7 token</span>
      </div>
      <div className="mc-row">
        <div>
          <div className="mc-label">Price</div>
          <div className="mc stk-px">{price !== null ? `$${price.toFixed(2)}` : "—"}</div>
        </div>
        <div className={`chg stk-chg ${chgUp ? "up" : "down"}`}>
          {chg === null ? "—" : `${chgUp ? "▲" : "▼"} ${Math.abs(chg).toFixed(2)}%`}
        </div>
      </div>
      <div className="stk-sp"><Spark data={[5, 6, 6, 7, 8, 8, 9, 10]} pos={chgUp} /></div>
      <div className="card-foot"><span>Tokenized stock</span></div>
    </Card>
  );
}
