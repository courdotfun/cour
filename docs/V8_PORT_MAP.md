# V8 port map — design/cour-v8.html → cour.fun

Decision 2026-12-11 (owner): the frontend must be **identical** to `design/cour-v8.html` at every
screen size. v8 is copied, not rebuilt. Next.js is only the wrapper (routing, API, server).
Only fake data is replaced with real data, through one bridge. Forbidden claims are removed.

## How the port works

```
design/cour-v8.html ──(app/scripts/extract-v8-doc.mjs)──► app/public/v8/
    body markup, every <style> and <script> block, in the original order, byte-for-byte
    except the SEAMS listed below (each seam is a small, named text replacement)

GET / , /token/:addr , /stock/:sym , /create , /profile , /pools , /u/:addr
    └─ app route returns the v8 document + <script>window.__V8DATA__ = {…real data…}</script>
       injected before the first v8 script, and sets v8's own __initHash (#/token/…)
       so v8's deeplink-js opens the right view.

app/public/v8/bridge.js  (loaded before v8's scripts)
    real implementations behind v8's own adapter names: EON_WALLET.connect/send/swap,
    buy/sell/launch/claim, balance reads via /api/rpc, live events via /api/ix.
```

v8 render functions (`render`, `card`, `openToken`, `stockFill`, `renderWallet`, `renderPools`,
`renderChart`, `pushToast`, …) are **not edited**. v8's own hash router (`showView`,
`_setViewHash`, `deeplink-js`) stays. v8's `fitStage` stays: it already does nothing on phones
(≤820px → `#stage` static, no transform; layout comes from v8's own media queries).

## Document structure (line numbers in design/cour-v8.html)

| Block | Lines | What | Port |
|---|---|---|---|
| `<style>` main | 10–2101 | all base + responsive CSS | copy verbatim (already `public/v8.css`) |
| head script | 2122–2142 | theme boot | copy |
| views | 2147–2690 | `#home` `#create` `#profile` `#pools` `#category` `#token`, `.news-panel`, `.toaster`, `.navbar`, modals | copy markup verbatim |
| script A | 2691–5305 | fitStage, **token data**, cards, profile, Oink chat, create wizard (`fakeDeploy`), pools/LP sim, perp/stock feed (`mark`,`chg`), news, token page (`tkGen*`), toasts, search, order modal | copy + seams |
| script B | 5327–6776 | **wallet + connect (EON_WALLET adapter, demo `W`)**, wallet modal, stocks on market, pay-with, token order panel | copy + seams |
| scripts C… | 6778–8918 | share card, sfx, Oink status/outfits (`ox*`), light theme fix, verified badges, network chip (`net-css`), skins, wallet webview fixes (`wv-js`), deeplink router | copy verbatim (data seams only where listed) |

## Pages / states

| v8 view / state | ids | Order |
|---|---|---|
| Home (promos, Market, Stocks row, Trending/New/Graduated, Top users, news, end run) | `#home`, `.news-panel` | 1 |
| Token page (chart, stats, trades/holders, about, order panel, updates, live) | `#token` | 2 |
| Stock page = token page + `stockFill` (`.tk-stock`) | `#token.tk-stock` | 3 |
| Create (wizard, preview, deploy) | `#create`, `#ctBack` | 4 |
| Earn / Pools | `#pools`, `#pmBack` | 5 |
| Profile / wallet (balances, tabs, activity, earn, edit) | `#profile`, `#editModal` | 6 |
| Collection (Oink outfits / skins) | `ox*`, `skin-*` | 7 |
| Wallet modal (send / receive / swap), connect modal, scan | `#wModal`, `#connectModal`, `#scanModal` | 8 |
| Shared: header, network chip, search, toasts, Oink + chat panel, add menu, legal | `header`, `#csPanel`, `#addMenu`, `#lgOv`, `.toaster` | with Home |

## Fake data sources → real source (the seams)

| v8 symbol (line) | Fake today | Real source | Seam |
|---|---|---|---|
| `const tokens=[…20…]` (2736) | hard-coded tokens | indexer `/api/ix/tokens` (+ on-chain fallback), mapped to v8 shape `{name,tick,mc,fdv,chg,cat,badge,age,addr,h,hue,…}` + `address` | `tokens = __V8DATA__.tokens` |
| `STOCK_PX` (3737), `ETH_PX=3200` (5335), `STOCK_CHG` (5337), `mark()`/`chg()` (5735) perp sim | simulated walk | `/api/stocks` (v3 TWAP + snapshots), native price from v3 pool | data seam; `mark`/`chg` read bridge prices |
| `STOCK_NAME` (5336), `EX_SYMS` (5729) | 8 stocks | chain registry pair assets / stock registry (only stocks that exist on-chain) | data seam |
| `W` demo wallet, `W.log` (5339) | fake address, $60 ETH, fake history | wallet via EIP-1193 / EIP-6963 / WalletConnect; balances `/api/balances` (RPC proxy); history from indexer | seam: `W` starts empty, bridge fills |
| `EON_WALLET.connect/send/swap` (5355) | `setTimeout` + random hash | real wallet (1-click connect, no SIWE), `swapStock`, COURRouter buy/sell | **v8's own adapter — replace bodies only** |
| `ordSubmit`/`ordConfirm` (5257, 5926) | credits fake balance | COURRouter buy / buyWithETH / sell; stock = v3 SwapRouter02 | bridge call inside v8 handler |
| `tkGenTrades/Holders/Candles` (4852–4856), `tkChartSVG` points | random | indexer trades / holders / 1h candles; stock candles = price snapshots | data seam |
| `openToken` random fields (4922), `tkCloseLive` (4953), `tkAthBurst` | random live ticks | indexer live trades (or nothing) | gate on real events |
| `pushToast` feed `show/tick/next` (5101–5121, 5300), `NAMES`/`PAIRS` (4734) | random trades | real indexer events (`LiveToasts` logic) | data seam |
| `NEWS_POOL` + `pushNews` (4614) | fake headlines | real stock news feed if configured, else empty state | data seam |
| `fakeDeploy` / `startScript` / `goStep` create wizard (3460–3626) | fake deploy | factory `createToken` (simulate first) | bridge call |
| Pools: `buildPools`, `lpSimStep`, `genSeries`, `rgHist` (3769–4134) | simulated LP | graduated v4 pools (read-only); no LP add/remove in COUR → "soon"/empty | data seam + empty state |
| Profile: `seedProfile`, `pfHoldings`, `pfCreated`, `pfActivity` (2874–2905) | seeded | indexer portfolio, created tokens, activity; profile/follow API | data seam |
| Top users / podium | seeded | `/api/ix/top-users` | data seam |
| Oink chat `TOPICS` (3048) | static Q&A | keep (static help text) — launch facts from `/api/launch-status` | copy |
| Oink status tiers `okTotal` | from demo `W` | from real balances | via `W` |

Everything else (animations, Oink drag/throw/sleep, sfx, themes, share card, verified badges,
light theme, skins, webview fixes) is copied verbatim.

## Copy changes (only forbidden claims)

| Where in v8 | v8 text | Ported text |
|---|---|---|
| `stockFill` stats/about | `Backing: 1:1 share` | row removed |
| `stockFill` description | "…is a tokenized debt security… tracks the price of the stock 1:1…" | "…is a stock token on <network>. It is not a share: price exposure only, no ownership or voting rights, and it may not be available in every country." |
| risk popup (`gate()`) | 1 checkbox | 3 attestations (not US person for stock tokens, not sanctioned region, legal age + own laws) — decision K5, key `cour-risk-ok-v2` |
| risk / legal / stock notes | "debt securities", "issued by licensed partners", "track the real share price", "tokenized asset… no broker" | neutral disclaimer "Stock tokens are not shares…" |

## Features without a backend → shown exactly, with empty state / "soon" (no fake numbers)

Limit orders, perps/leverage, LP add/remove + range chart, earn on idle shares, Oink collection
unlocks, news (unless a feed is configured).

## Per-page status

| Page | Copied | Data bridged | Parity (375/390/768/1024/1440/1920) | Phone check |
|---|---|---|---|---|
| Home | ✅ verbatim | ✅ tokens, stocks (price/24h/history), top users, toasts (indexer events), news (empty: no feed), movers, wallet connect + balances | ✅ 0.02–0.07% at 375/390/768/1024/1440/1920 (data areas masked) | ⏳ owner phone test |
| Token | ✅ verbatim | ✅ price, stats (holders/24h vol/liquidity), creator (TokenLaunched), real fee, pair, IPFS description, candles (indexer 5m/1h/1d), trades, holders; no simulated ticks/ATH/live rows; order modal → real buy/buyWithETH/sell (fork E2E 6/6), limit/range = coming soon | ✅ 375/768/1024/1440/1920 ≤0.18%; 390 = 1.58% (real price string is longer → timeframe row wraps; same CSS) | ⏳ owner phone test |
| Stock | ✅ verbatim (`openStock` + `stockFill`) | ✅ real price/24h (v3 TWAP + snapshots), hourly candles from snapshots, neutral copy (no 1:1 / debt-security), buy/sell NVDA↔ETH via v3 SwapRouter02 (fork E2E); trade/holder tabs for stocks = coming soon | ✅ 0.00–0.20% at all 6 widths | ⏳ owner phone test |
| Create | ✅ verbatim | 🟡 wired: pairs = launchable set (NVDA), IPFS upload, optional ETH→NVDA initial buy (tax-free in factory), createToken, steps follow real phases, honest step label. **Fork E2E for launch NOT passed yet** (timed out at 240 s; anvil + server were then killed by the OS for low memory — cause not yet determined) | — | — |
| Earn/Pools | — | — | — | — |
| Profile | — | — | — | — |
| Collection | — | — | — | — |
| Wallet modal | — | — | — | — |
