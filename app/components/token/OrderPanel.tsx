"use client";
// Token order panel — v8 `.tk-side` markup, wired to the official Uniswap Universal Router.
//  • buy with the quote asset, buy with HYPE (HYPE → quote, then the pool), sell (proceeds in the quote asset).
//    One v4 pool per token: the COUR hook's bonding curve before graduation, the locked LP after.
//  • quotes are on-chain (lib/features/quote.ts, V4Quoter): fee, anti-snipe tax, price impact, min received.
//  • approvals via Permit2 (one-time per asset); swaps carry a gas buffer (lib/features/permit2.ts).
//  • every write runs the network guard + per-network signature (lib/chain/guard.ts).
//  • status line: approve → confirm in wallet → pending → done, with an explorer link; balances
//    refresh after success. No hardcoded prices: anything the chain can't answer shows "—".
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { UiToken } from "@/lib/live/map";
import { connect, getWallet, onWalletChange } from "@/lib/chain/wallet";
import { publicClientFor } from "@/lib/chain/client";
import { erc20Abi } from "@/lib/chain/abi";
import { quoteUsd } from "@/lib/data/onchain";
import { explorerTxUrl, findPairAsset, getChain, requireActiveChain } from "@/lib/chains/registry";
import { loadMarket, quoteTrade, type Pay, type TokenMarket, type TradeQuote } from "@/lib/features/quote";
import { buy, buyWithETH, sell, type TxPhase } from "@/lib/features/trade";
import { clearTxTarget } from "@/lib/chain/guard";
import { TxTarget } from "@/components/chain/TxTarget";
import { STOCK_LOGOS } from "@/lib/stocks";
import { fromRaw, toRaw } from "@/lib/ui/format";
import { friendlyError } from "@/lib/ui/errors";
import { quoteStock, swapStock } from "@/lib/features/stockswap";
import type { Hex } from "@/lib/data/types";

const SLIPPAGES = [50, 100, 200, 500]; // bps; user cycles through them
const ETH_GAS_RESERVE = 10n ** 15n; // "Max" with ETH keeps 0.001 ETH for gas

function fmtAmt(n: number | null | undefined, dp = 6): string {
  if (n == null || !isFinite(n)) return "—";
  if (n === 0) return "0";
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(2) + "K";
  if (Math.abs(n) < 1e-6) return n.toExponential(2);
  return Number(n.toFixed(dp)).toString();
}
function fmtUsd(n: number | null | undefined): string {
  if (n == null || !isFinite(n)) return "—";
  if (n < 0.01 && n > 0) return "$" + n.toPrecision(2);
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const PHASE_TEXT: Record<TxPhase, string> = {
  approve: "Approve in your wallet…",
  approving: "Approving…",
  confirm: "Confirm in your wallet…",
  pending: "Transaction pending…",
  done: "Done",
};

export function OrderPanel({ t, kind = "token", children }: { t: UiToken; kind?: "token" | "stock"; children?: React.ReactNode }) {
  const router = useRouter();
  const chainId = t.chainId;
  const chain = getChain(chainId);
  const pairAsset = findPairAsset(chainId, t.pairedStock);
  const pairSym = pairAsset?.symbol ?? t.pair;
  const native = chain?.nativeCurrency.symbol ?? "ETH";
  // Stock page (v8 stockFill): same panel, the asset is the stock token itself, traded
  // against the native coin through Uniswap v3 SwapRouter02 (lib/features/stockswap.ts).
  const isStock = kind === "stock";
  const TL = isStock ? t.tick : `$${t.tick}`; // v8 TL(): stocks have no "$" prefix
  const outSym = isStock ? native : pairSym; // what a sell pays out

  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<"market" | "limit">("market");
  const [pay, setPay] = useState<Pay>("native");
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState(100);
  const [account, setAccount] = useState<Hex | null>(null);
  const [bal, setBal] = useState<{ native: bigint; pair: bigint; token: bigint } | null>(null);
  const [market, setMarket] = useState<TokenMarket | null>(null);
  const [marketErr, setMarketErr] = useState<string | null>(null);
  const [stockUsd, setStockUsd] = useState<number | null>(null);
  /** the USD price READ failed (not "no USD price") — shown as an error line */
  const [usdErr, setUsdErr] = useState(false);
  const [quote, setQuote] = useState<TradeQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [phase, setPhase] = useState<TxPhase | "error" | null>(null);
  const [txHash, setTxHash] = useState<Hex | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [marketTry, setMarketTry] = useState(0);
  const [quoteTry, setQuoteTry] = useState(0);
  const qSeq = useRef(0);

  const busy = phase !== null && phase !== "done" && phase !== "error";
  const effPay: Pay = side === "sell" ? "pair" : isStock ? "native" : pay;
  const inDecimals = side === "sell" ? (isStock ? t.stockDecimals ?? 18 : 18) : effPay === "native" ? 18 : market?.stockDecimals ?? pairAsset?.decimals ?? 18;
  const inSym = side === "sell" ? TL : effPay === "native" ? native : pairSym;
  const amountRaw = useMemo(() => toRaw(amount || "0", inDecimals), [amount, inDecimals]);
  const balanceIn = !bal ? null : side === "sell" ? bal.token : effPay === "native" ? bal.native : bal.pair;

  // ---- market (curve/graduation/fee) + pair-asset USD price, from chain
  useEffect(() => {
    if (!chain?.active) return;
    let live = true;
    if (!isStock)
      loadMarket(chainId, t.address)
        .then((m) => live && setMarket(m))
        .catch((e) => live && setMarketErr(friendlyError(e, "Loading this market").message));
    quoteUsd(t.pairedStock, chainId)
      .then((v) => { if (live) { setStockUsd(v); setUsdErr(false); } })
      .catch(() => { if (live) { setStockUsd(null); setUsdErr(true); } });
    return () => {
      live = false;
    };
  }, [chainId, t.address, t.pairedStock, kind, chain?.active, marketTry]);

  // ---- wallet + balances
  const refreshBalances = useCallback(
    async (addr: Hex | null) => {
      if (!addr || !chain?.active) return setBal(null);
      const pc = publicClientFor(chainId);
      try {
        const [n, p, tk] = await Promise.all([
          pc.getBalance({ address: addr }),
          pc.readContract({ address: t.pairedStock, abi: erc20Abi, functionName: "balanceOf", args: [addr] }) as Promise<bigint>,
          pc.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [addr] }) as Promise<bigint>,
        ]);
        setBal({ native: n, pair: p, token: tk });
      } catch {
        setBal(null);
      }
    },
    [chainId, chain?.active, t.address, t.pairedStock],
  );
  useEffect(
    () =>
      onWalletChange((s) => {
        setAccount(s.address);
        refreshBalances(s.address);
      }),
    [refreshBalances],
  );
  useEffect(() => () => clearTxTarget(), []);

  // ---- quote (debounced, refreshed every 15s while idle)
  useEffect(() => {
    setQuote(null);
    setQuoteErr(null);
    if ((!isStock && !market) || type !== "market" || amountRaw <= 0n) return;
    const seq = ++qSeq.current;
    const run = () => {
      setQuoting(true);
      (isStock
        ? quoteStock(chainId, t.address, side, amountRaw).then((out): TradeQuote => ({
            side, pay: effPay, route: "pool", amountIn: amountRaw, amountOut: out,
            minOut: (out * BigInt(10_000 - slip)) / 10_000n, slippageBps: slip,
            stockIn: side === "buy" ? out : amountRaw, fee: 0n, feeBps: 0, tax: 0n, priceImpactBps: null,
            path: side === "buy" ? [native, t.tick] : [t.tick, native], v3FeesBps: [],
          }))
        : quoteTrade({ market: market!, side, pay: effPay, amountIn: amountRaw, slippageBps: slip, tick: t.tick }))
        .then((q) => seq === qSeq.current && (setQuote(q), setQuoteErr(null)))
        .catch((e) => seq === qSeq.current && (setQuote(null), setQuoteErr(friendlyError(e, "Getting a quote").message)))
        .finally(() => seq === qSeq.current && setQuoting(false));
    };
    const d = setTimeout(run, 350);
    const iv = setInterval(() => !busy && run(), 15_000);
    return () => {
      clearTimeout(d);
      clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market, side, effPay, amountRaw, slip, type, t.tick, quoteTry]);

  function pct(p: number) {
    if (balanceIn == null) return;
    let v = (balanceIn * BigInt(p)) / 100n;
    if (p === 100 && effPay === "native" && side === "buy") v = v > ETH_GAS_RESERVE ? v - ETH_GAS_RESERVE : 0n;
    setAmount(v > 0n ? String(fromRaw(v, inDecimals)) : "0");
  }

  async function submit() {
    setMsg(null);
    setCanRetry(false);
    if (!account) {
      try {
        const eth = (window as any).ethereum;
        if (!eth) throw new Error("No wallet found — install a wallet extension.");
        await connect(eth);
      } catch (e) {
        const f = friendlyError(e, "Connecting");
        setMsg(f.message);
        setCanRetry(f.retry);
      }
      return;
    }
    if (!quote || (!isStock && !market)) return;
    setTxHash(null);
    setPhase("confirm");
    const onPhase = (p: TxPhase, info?: { hash?: Hex }) => {
      setPhase(p);
      if (info?.hash) setTxHash(info.hash);
    };
    try {
      if (isStock) {
        await swapStock({ chainId, stock: t.address, side, amountIn: amountRaw, minOut: quote.minOut, onPhase });
      } else if (side === "sell") {
        await sell({ chainId, token: t.address, tokensIn: amountRaw, minOut: quote.minOut, onPhase });
      } else if (effPay === "native") {
        // HYPE → quote asset (wrap / v4 route) then the pool; each leg protected by the same slippage
        const quoteIn = quote.stockIn ?? 0n;
        await buyWithETH({ chainId, token: t.address, ethIn: amountRaw, quoteIn, quoteMinOut: (quoteIn * BigInt(10000 - quote.slippageBps)) / 10000n, minOut: quote.minOut, onPhase });
      } else {
        await buy({ chainId, token: t.address, stock: market!.stock, stockIn: amountRaw, minOut: quote.minOut, onPhase });
      }
      setAmount("");
      await refreshBalances(account);
      // other on-chain widgets (fee/claim cards) refresh on this
      window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: t.address, chainId } }));
      router.refresh(); // server data (trades/holders/stats) picks up the indexer's next update
    } catch (e: any) {
      setPhase("error");
      if (e?.hash) setTxHash(e.hash);
      const f = friendlyError(e, side === "sell" ? "Sell" : "Buy");
      setMsg(f.message);
      setCanRetry(f.retry);
    }
  }

  // ---- derived display values
  const outDecimals = isStock ? (side === "sell" ? 18 : t.stockDecimals ?? 18) : side === "sell" ? market?.stockDecimals ?? 18 : 18;
  const outWhole = quote ? fromRaw(quote.amountOut, outDecimals) : null;
  const pairDec = market?.stockDecimals ?? pairAsset?.decimals ?? 18;
  const spendUsd =
    quote && stockUsd != null
      ? isStock
        ? fromRaw(quote.stockIn ?? 0n, t.stockDecimals ?? 18) * stockUsd
        : side === "sell"
        ? fromRaw(quote.amountOut, pairDec) * stockUsd
        : quote.stockIn != null
          ? fromRaw(quote.stockIn, pairDec) * stockUsd
          : null
      : null;
  const ethUsd =
    quote && effPay === "native" && quote.stockIn != null && stockUsd != null && quote.amountIn > 0n
      ? (fromRaw(quote.stockIn, pairDec) * stockUsd) / fromRaw(quote.amountIn, 18)
      : null;
  const payPx =
    side === "sell" || effPay === "pair"
      ? stockUsd != null
        ? `1 ${pairSym} = ${fmtUsd(stockUsd)}`
        : ""
      : ethUsd != null
        ? `1 ${native} ≈ ${fmtUsd(ethUsd)}`
        : "";
  const insufficient = balanceIn != null && amountRaw > balanceIn;

  let btn = side === "sell" ? `Sell ${TL}` : `Buy ${TL}`;
  let disabled = false;
  if (!chain?.active) [btn, disabled] = [`${chain?.name ?? "Network"} is not live yet`, true];
  else if (type === "limit") [btn, disabled] = ["Limit orders coming soon", true];
  else if (!account) btn = "Connect wallet";
  else if (marketErr) [btn, disabled] = ["Unavailable", true];
  else if (amountRaw <= 0n) [btn, disabled] = ["Enter an amount", true];
  else if (insufficient) [btn, disabled] = [`Insufficient ${inSym}`, true];
  else if (quoting && !quote) [btn, disabled] = ["Fetching quote…", true];
  else if (!quote) [btn, disabled] = [quoteErr ? "Quote unavailable" : "No quote", true];
  if (busy) [btn, disabled] = [PHASE_TEXT[phase as TxPhase], true];

  const payLogo =
    effPay === "native" ? (
      <span className="wl-logo" style={{ background: "#1c2230" }}>
        <svg viewBox="0 0 24 24" width="20" height="20">
          <path fill="#8fa3ff" d="M12 2 5.5 12.3 12 16l6.5-3.7z" />
          <path fill="#c3cdff" d="M12 17.3 5.5 13.6 12 22l6.5-8.4z" />
        </svg>
      </span>
    ) : (
      <span className="wl-logo" style={{ background: "#fff" }}>
        {STOCK_LOGOS[pairSym] ? <img src={STOCK_LOGOS[pairSym]} alt={pairSym} width={20} height={20} /> : <b style={{ fontSize: 9 }}>{pairSym}</b>}
      </span>
    );

  return (
    <aside className="tk-side">
      <div className="tk-card tk-order" data-order-panel="">
        <div className="ord-side">
          <button className={side === "buy" ? "on" : undefined} data-s="buy" onClick={() => setSide("buy")}>Buy</button>
          <button className={side === "sell" ? "on" : undefined} data-s="sell" onClick={() => setSide("sell")}>Sell</button>
        </div>
        <div className="ord-type">
          <button className={type === "market" ? "on" : undefined} onClick={() => setType("market")}>Market</button>
          <button className={type === "limit" ? "on" : undefined} onClick={() => setType("limit")}>Limit</button>
        </div>
        <div id="ordLimitWrap" style={{ display: type === "limit" ? undefined : "none" }}>
          <div className="ord-hint" id="ordLimHint">Limit orders are coming soon.</div>
        </div>
        <label className="ord-lab" id="ordPayLab">{side === "sell" ? "Receive in" : "Pay with"}</label>
        <button
          type="button"
          className="ap-btn"
          data-pay={effPay}
          title={isStock ? (side === "sell" ? `You receive ${native}` : `Pay with ${native}`) : side === "sell" ? `Sales pay out in ${pairSym}` : `Pay with ${effPay === "native" ? pairSym : native} instead`}
          aria-label={side === "sell" ? pairSym : effPay === "native" ? native : pairSym}
          disabled={isStock || side === "sell" || busy}
          onClick={() => {
            setPay((p) => (p === "native" ? "pair" : "native"));
            setAmount("");
          }}
        >
          {payLogo}
          <span style={{ fontWeight: 700, marginLeft: 6 }}>{side === "sell" ? outSym : effPay === "native" ? native : pairSym}</span>
          {side === "buy" && !isStock && (
            <svg className="ap-car" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
          )}
        </button>
        <div className="wm-hint" style={{ margin: "0 0 12px" }}>
          <span id="ordPayBal">
            {!account
              ? "Connect to see balances"
              : balanceIn == null
                ? "Balance —"
                : `Balance ${fmtAmt(fromRaw(balanceIn, inDecimals))} ${inSym}`}
          </span>
          <span id="ordPayPx">{payPx}</span>
        </div>
        <label className="ord-lab" id="ordAmtLab">{side === "sell" ? "Amount to sell" : "Amount to spend"}</label>
        <div className="ord-in">
          <input id="ordAmt" placeholder="0.0" inputMode="decimal" value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} />
          <span className="ord-unit">{inSym}</span>
        </div>
        <div className="ord-pct">
          <button onClick={() => pct(25)}>25%</button>
          <button onClick={() => pct(50)}>50%</button>
          <button onClick={() => pct(75)}>75%</button>
          <button onClick={() => pct(100)}>Max</button>
        </div>
        <div className="ord-sum">
          <span>{side === "sell" ? "You receive" : "You get"}</span>
          <span className="ord-sum-v" id="ordCost">
            {quote ? `≈ ${fmtAmt(outWhole)} ${side === "sell" ? outSym : TL}  (${fmtUsd(spendUsd)})` : quoting ? "…" : `≈ 0 ${side === "sell" ? outSym : TL}`}
          </span>
        </div>
        {quote && (
          <div className="ord-break" data-quote="">
            {usdErr && <div className="ord-sum" style={{ color: "#ff6b6b" }}><span>USD price could not be read — amounts are in {pairSym}</span></div>}
            {!isStock && <div className="ord-sum"><span>Creator fee ({(quote.feeBps / 100).toFixed(2)}%)</span><span className="ord-sum-v">{fmtAmt(fromRaw(quote.fee, pairDec))} {pairSym}</span></div>}
            {quote.tax > 0n && (
              <div className="ord-sum"><span>Anti-snipe tax</span><span className="ord-sum-v" style={{ color: "var(--down, #ff5c5c)" }}>{fmtAmt(fromRaw(quote.tax, pairDec))} {pairSym}</span></div>
            )}
            {quote.priceImpactBps != null && <div className="ord-sum">
              <span>Price impact</span>
              <span className="ord-sum-v" style={quote.priceImpactBps != null && quote.priceImpactBps > 500 ? { color: "var(--down, #ff5c5c)" } : undefined}>
                {`${(quote.priceImpactBps / 100).toFixed(2)}%`}
              </span>
            </div>}
            <div className="ord-sum"><span>Min received</span><span className="ord-sum-v">{fmtAmt(fromRaw(quote.minOut, outDecimals))} {side === "sell" ? outSym : TL}</span></div>
          </div>
        )}
        <div id="ordRoute">
          <div className="rt">
            <span className="rt-path">
              {(quote?.path ?? (isStock ? (side === "sell" ? [t.tick, native] : [native, t.tick]) : side === "sell" ? [`$${t.tick}`, pairSym] : effPay === "native" ? [native, pairSym, `$${t.tick}`] : [pairSym, `$${t.tick}`])).map((p, i, a) => (
                <span key={i}><b>{p.replace(/^\$/, "")}</b>{i < a.length - 1 && <i>→</i>}</span>
              ))}
            </span>
            <span className="rt-meta">
              {isStock ? "Uniswap v4" : market ? (market.graduated ? "Uniswap v4 pool" : "Bonding curve") : "—"}
              {" · "}
              <button type="button" className="ord-slip" data-slippage={slip} onClick={() => setSlip((s) => SLIPPAGES[(SLIPPAGES.indexOf(s) + 1) % SLIPPAGES.length])} style={{ background: "none", border: 0, color: "inherit", font: "inherit", cursor: "pointer", padding: 0, textDecoration: "underline dotted" }}>
                slippage {(slip / 100).toFixed(slip % 100 ? 1 : 0)}%
              </button>
            </span>
          </div>
        </div>
        <button className={`ord-submit ${side}`} id="ordBtn" disabled={disabled} onClick={submit}>{btn}</button>
        <div className="ord-meta"><span id="ordVenue">{type === "limit" ? "Limit order" : "Market order"}</span><span data-net="">{chain?.name ?? ""}</span></div>
        {(quoteErr || marketErr) && !busy && (
          <div className="ord-hint" data-quote-error="" style={{ marginTop: 8 }}>
            {marketErr ?? quoteErr}{" "}
            <button type="button" className="wl-mini" onClick={() => (marketErr ? (setMarketErr(null), setMarketTry((n) => n + 1)) : setQuoteTry((n) => n + 1))}>Try again</button>
          </div>
        )}
        <TxTarget active={phase !== null} />
        {(phase === "done" || phase === "error" || txHash || msg) && (
          <div className="ord-hint" id="ordStatus" data-phase={phase ?? ""} style={{ marginTop: 8 }}>
            {phase === "done" ? "✓ Confirmed. " : phase === "error" ? "✕ " : ""}
            {msg}
            {txHash && explorerTxUrl(chainId, txHash) && (
              <>
                {" "}
                <a href={explorerTxUrl(chainId, txHash)} target="_blank" rel="noreferrer" data-tx-link="">
                  View on explorer ↗
                </a>
              </>
            )}
            {phase === "error" && canRetry && (
              <>
                {" "}
                <button type="button" className="wl-mini" onClick={submit}>Try again</button>
              </>
            )}
          </div>
        )}
      </div>
      {children}
      <div className="tk-card" id="tkOrdersCard">
        <h3 className="tk-h3">Open orders <span className="oo-n" id="tkOrdN" /></h3>
        <div id="tkOrders"><div className="oo-none">No open orders. Limit orders are coming soon.</div></div>
      </div>
      <div className="tk-card" id="tkResCard" style={{ display: "none" }} />
    </aside>
  );
}
