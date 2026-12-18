import { Promos } from "./Promos";
import { MarketRow } from "./MarketRow";
import { StockRow } from "./StockRow";
import { NewsPanel } from "./NewsPanel";
import { STOCK_SYMS } from "@/lib/stocks";
import { type MarketData, FIXTURE } from "@/lib/server/market";
import { LegalLinks } from "@/components/shell/RiskGate";
import { TopUsers } from "./TopUsers";
import { EndRun } from "./EndRun";

export function Market({ data }: { data: MarketData }) {
  const empty = !data.trending.length && !data.fresh.length && !data.graduated.length;
  return (
    <section className="view active" id="home">
      <Promos />
      <div className="head-row">
        <div>
          <h1>
            Market <span className="count" id="tokCount">{FIXTURE ? `${data.totalTokens} tokens · 8 stocks` : `${data.totalTokens} ${data.totalTokens === 1 ? "token" : "tokens"}`}</span>
          </h1>
          <p>
            Community tokens paired with crypto and stock tokens on <span data-net>Elysium</span>. Buy with HYPE or the token&apos;s pair asset.
          </p>
        </div>
      </div>
      <div id="sections">
        {empty ? (
          <p style={{ color: "var(--muted)", padding: "30px 0" }}>
            No tokens yet. Be the first to launch one.
          </p>
        ) : (
          <>
            {FIXTURE ? <StockRow syms={STOCK_SYMS} /> : <StockRow stocks={data.stocks} />}
            <MarketRow title="Trending" tokens={data.trending} />
            <MarketRow title="New launch" tokens={data.fresh} />
            <MarketRow title="Graduated" tokens={data.graduated} />
          </>
        )}
      </div>
      <TopUsers users={data.topUsers} window={data.topWindow} />
      <EndRun />
      {!FIXTURE && <NewsPanel stocks={data.stocks} />}
      <LegalLinks />
    </section>
  );
}
