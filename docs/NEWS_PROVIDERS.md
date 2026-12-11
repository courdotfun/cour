# News providers — research (ON HOLD)

Status 2026-12-11: **on hold by owner decision. Buy nothing.** The news panel shows v9's empty
state ("No live news yet…") until a provider is chosen. Research from 2026-12-11 web search; prices
and terms change — confirm with each vendor before buying.

| Provider | Covers | Self-serve price | Free tier | Re-display (commercial) | Notes |
|---|---|---|---|---|---|
| Finnhub | stock company news | from ~$49.99/mo (billed quarterly) | 60 calls/min, company news, 1y history — **personal use** | Enterprise only / written approval; data must be deleted when the subscription ends | ask sales for a written quote incl. display rights |
| Alpha Vantage `NEWS_SENTIMENT` | stocks + crypto + sentiment | $49.99–$249.99/mo (75–1,200 req/min, third-party listing) | free key = personal, non-commercial | contact `premium@alphavantage.co` | premium endpoint |
| CryptoPanic | crypto aggregator (links out to sources) | Growth $199/mo (3,000 req/mo) or $50/week; Enterprise from $899/mo | **free Developer plan discontinued 2026** | terms don't publish a separate commercial licence; may not use their name/logo in branding | server caches ~30 s anyway |
| CoinDesk Data (ex-CryptoCompare) | crypto news | sales only | **free tier ended 21 May 2026** | self-serve = internal use only; display/redistribution per deal | — |

Recommendation when un-paused: CryptoPanic Growth for crypto (`CRYPTOPANIC_API_KEY`) + a written
Finnhub quote with display rights for stocks (`FINNHUB_API_KEY`). Implementation plan: server-side
fetch with cache (≥60 s), keys only in server env, headline + source + outbound link only (never
rewritten as COUR's own claim), shown in v9's news panel (home) and per stock on the stock page.

Sources: cryptopanic.com/developers/api/plans · dlthub.com/context/source/cryptopanic ·
edgrapi.com/blog/finnhub-api · aifinhub.io/articles/tiingo-vs-polygon-vs-finnhub-2026 ·
alphavantage.co/terms_of_service · alphavantage.co/documentation ·
coingecko.com/learn/coindesk-api-alternatives · cryptodataapi.com/blog/best-free-crypto-api-2026
