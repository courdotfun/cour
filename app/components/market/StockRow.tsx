"use client";
import { useRef } from "react";
import { StockCard } from "./StockCard";
import type { StockPrice } from "@/lib/server/stocks";

const ChevR = (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>);
const ChevL = (<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 6-6 6 6 6" /></svg>);

// Port of v8 stockSection() (+ stkNote): the "Stocks" row, first on Home, in a sec-card.
// §B2: in production `stocks` carries every registry stock with a liquid v3 pool and a
// real price (StockCard renders real price + 24h%). FIXTURE/visual-parity mode passes
// `syms` and StockCard falls back to the static demo values.
export function StockRow({ syms, stocks }: { syms?: string[]; stocks?: StockPrice[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const useReal = !!stocks;
  const count = useReal ? stocks!.length : (syms?.length ?? 0);
  if (!count) return null;
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * Math.min(ref.current.clientWidth * 0.8, 600), behavior: "smooth" });
  return (
    <div className="sec-card">
      <div className="row-head">
        <h2>Stocks <span className="rh-count">{count}</span></h2>
        <div className="row-tools">
          <button className="sc-btn" aria-label="Scroll left" onClick={() => scroll(-1)}>{ChevL}</button>
          <button className="sc-btn" aria-label="Scroll right" onClick={() => scroll(1)}>{ChevR}</button>
        </div>
      </div>
      <div className="lg-note lg-stk">
        <b>Stock tokens are not shares.</b> They are tokenized debt securities issued by a third party: price exposure only, no ownership or voting rights. Not available in every country.
      </div>
      <div className="hscroll" id="stkRow" ref={ref}>
        {useReal
          ? stocks!.map((s) => <StockCard key={s.sym} sym={s.sym} data={s} />)
          : syms!.map((s) => <StockCard key={s} sym={s} />)}
      </div>
    </div>
  );
}
