# Frontend changes — B2–B5 (2026-12-09)

Scope: cour-app (`app/`). Data is real-or-empty; no fabricated numbers.

## B2 — Stocks row from real liquid v3 pools
- New `lib/data/stockRegistry.ts`: canonical display list (token, reference v3 pool,
  quote, fee tier) sourced from `docs/CHAIN_FACTS.md`. Today only **NVDA** is
  verified on-chain (NVDA/USDG fee-500, ~$3M); TSLA/AAPL/SPY… remain a documented
  TODO (enumerate from v3 `PoolCreated`, then add entries — no further code change).
- New `lib/data/v3price.ts`: off-chain replica of PriceReader's v3 TWAP
  (`observe → mean tick → price`) via server-side `eth_call`. Verified against the
  known NVDA tick (222674 → **$213.73**, matches CHAIN_FACTS ≈$214).
- New `lib/server/stocks.ts` + `app/api/stocks/route.ts`: 60s-cached price feed used
  by Home / Stocks / Top Movers / Stock page. Stocks that fail the liquidity check or
  can't be priced are dropped (never shown with a guessed price).
- Launch **pairing** stays allowlist-only on-chain (`isLaunchAllowed`), independent
  of this display registry.

## B3 — Right rail
- New `components/market/NewsPanel.tsx` (ports v8 `news-panel` + `movers`).
  - **Top Movers**: built from real 24h change; stocks without a real 24h figure are
    omitted. 24h primary source = v3 `observe([86400+w, 86400])`; this pool's short
    observation ring usually can't reach 24h, so movers may be empty until an app-side
    snapshot accumulates ≥24h (never fabricated → UI shows "—" / empty).
  - **Live News**: clean empty state (no real feed → no fake headlines).

## B5 — Remove false/claim UI
- `StockCard.tsx`: card foot `Tokenized · 1:1 share` → `Tokenized stock` (the
  row-level note already states these are tokenized debt securities, price-exposure
  only; the "1:1 share" backing claim is removed).
- Fake toasts: the app generates **no** live-event toasts (the v8 "new all-time high"
  / "graduated" toasts were never ported). Confirmed nothing to remove; real toasts
  must come from indexer events only.

## B4 — Oink mascot + chat (content rewrite)
Markup (6 faces + chat panel) ported verbatim from `design/cour-v8.html`
(`public/oink-mascot.js`, injected via a nonce'd script; CSP-safe — no inline
handlers). Launch/pairing answers read `/api/launch-status` (on-chain allowlist).
**All answers were rewritten for accuracy.** Key before → after:

| Topic | v8 (wrong) | now (accurate) |
|---|---|---|
| Stock tokens | "tracks a real stock… **1:1**… it's not a share" | removed the 1:1 claim; uses the app disclaimer: "Stock tokens are not shares… tokenized debt securities, price exposure only…" |
| Liquidity (LP) | whole topic: "earn a cut of the fee…", IL examples, ranges | collapsed to: "COUR pools charge no LP fee and graduation liquidity is burned — nothing to earn today. LP feature coming soon." |
| Pairable stocks | "NVDA, TSLA, AAPL, META, MSFT, AMZN, GOOGL, **SPY and QQQ**" | read live from `/api/launch-status` → only on-chain-allowlisted stocks (today: NVDA) |
| Launch gating | implied open | reads `launchAllowlistEnabled` on-chain → "invite-only during beta" vs "open" |
| Creator fee | "80% to you, 20% COUR" (mode unstated) | "1–10%, locked; split 80% creator-side / 20% platform; the 80% goes to the creator's chosen mode: creator, holders, buyback, or buyback-burn" |
| Graduation | "$60K market cap… liquidity burned" | kept $60K; added curve range ($4K→$60K) and that the **LP NFT is sent to 0x…dEaD** (burned, non-withdrawable) |
| Anti-snipe | (absent) | added: first 5s buy tax 99%→0%; creator first-buy capped at 50% supply, paid in the stock token |
| Limit orders / Oink Collection / Lend-Borrow / DCA | presented as features | "Coming soon" |
| Official links | X/TG/Discord/Docs (empty urls) | only **cour.fun** and **X @courdotfun**; kept "we never DM first / never ask for your seed phrase" |
| Greeting | "Hey, welcome to COUR! What can I help you with?" | "Hi! Welcome to COUR." (doesn't over-promise) |

Live numbers (prices/amounts) come from the app's real data; when unavailable, no
number is shown.
