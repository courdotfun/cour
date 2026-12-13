# v8 → v9 changes (design/cour-v8.html → design/cour-v9.html)

v9 = `design/cour-v9.html` (owner's file "index (1).html", 2026-12-11). It replaces v8 as the
visual reference; v8 stays in `design/` as the fallback. The port strategy is unchanged:
v9 is copied verbatim by `app/scripts/extract-v8-doc.mjs` → `app/public/v8/doc.html`, and only
fake data is replaced through named seams + `app/public/v8/bridge.js` (docs/V8_PORT_MAP.md).

Diff size (CRLF normalised): 8 918 → 9 194 lines, 408 changed lines in 43 hunks.

## 0. File wrapper (not a design change)
| v9 | Port |
|---|---|
| line 1 `<!doctype html><html><head>…<style>:root{color-scheme:light}…</style></head><body>` and a trailing `</body></html>` around the real document (a previewer's export skeleton) | stripped by the extractor before any seam; the real `<!DOCTYPE html><html lang="en">…</html>` is served unchanged |

## 1. CSS
| Where (v9 line) | v8 | v9 |
|---|---|---|
| `.back-btn` (278) | `border:1px solid var(--border)` | `border:1px solid var(--lime)` |
| new (280) | — | `body.theme-light .back-btn{border-color:#000}` |
| new (8867) | — | `body.theme-light .tk-tab.on{border-color:#000}` |
| new (8987) | — | `:active{transform:translateY(1px)}` press feedback on network chip, wallet net, theme button, wallet chip, panel/modal close buttons |
| Oink collection `.ox-sfx`, `@keyframes oxBat/oxSn/oxCf`, `.ox-hat` (7563–7586) | effects spread 210 % / fall 150 px / hat top −18 % | tighter: 108 % box, 55 px fall, bat path ~60 %, hat top −3 % |
| collection (8020, 8113–8191) | — | `.oc-card.oc-soon` (no hover lift) + the whole `.ocp-*` pack UI (pack box art, inventory, reveal grid, create-a-pack form) |

## 2. Markup / text
| Where | v8 | v9 |
|---|---|---|
| Oink promo tag (2175) | `COMING SOON · OINK` | `OINK` |
| Oink promo button (2178) | `Coming soon` (styled only) | same text, now `disabled` |
| Wallet tabs (2357–2358) | `COUR tokens` / `ETH` | `Tokens` / `Cash` |
| Wallet allocation bar (5510) | `ETH` | `Cash` |
| Oink chat "how to buy" + "pay with" (3068, 3070) | ETH | "ETH (or HYPE on Elysium)", "ETH or HYPE (depending on the network)" |
| Collection Shop note (8239) | skins bought with COUR | "Buy a pack with COUR, open it for random Oinks…"; new notes for Inventory + Create |
| Collection tabs (8366) | Shop · Marketplace · Earn | + **Inventory** (count) · **Create** |

## 3. JS
| Where | Change in v9 | Port decision |
|---|---|---|
| News (4653) | auto-add `setInterval(pushNews…)` commented out ("static list until the real feed") | kept as v9 (static list). Real headlines come from the server feed (see §5) |
| Token page (4966) | the fake per-tick random price "pump" (34 lines) **removed** | nothing to seam any more (old seam `tok-sim-ticks` dropped). Real trades now drive the same chart feedback (bridge realtime, §5) |
| Wallet (5306, 5314, 5341, 5358, 6363, 6512) | `HYPE_PX=35`, demo `cash.HYPE=60/35`, HYPE logo, HYPE cash row on Elysium (`courCur()==='elysium'`), `kind==='cash'` max-amount rule, old-save migration | HYPE price = real (Elysium WHYPE/USDC v3 pool, server read); HYPE balance = real `eth_getBalance` on Elysium; demo cash → 0; fake `chg:2.1` (and v8's ETH `chg:1.2`) → "—" |
| Network switcher (9002–9005) | Elysium listed first, **default `elysium`**, `window.courCur()` | menu exactly as v9. Default = Robinhood until COUR contracts are live on Elysium (registry `active`+`contracts`); after that the saved choice (`cour-net-v1`). A pick switches the wallet chain (`wallet_switchEthereumChain`/`wallet_addEthereumChain`) and asks the approval signature for that chain |
| Collection packs (7920–7962, 8239–8454) | 2 new shop skins (Nova, Aurum); gacha packs with odds, demo inventory (`INV.starter=2; INV.surge=1`), a demo creator pack "Hari's Degen Pack · 0x2c58…e7a0", buy/open/reveal/sell/send, create-a-pack | look kept; **no pack contract exists** → demo inventory 0, fake creator pack removed, pack Buy = `Soon` (like v9's own skin buttons), Publish = "Publishing packs is coming soon." |
| Skins (9101) | "Oink Collection" link click handler in edit-profile removed | as v9 |

## 4. Forbidden claims still present in v9 (removed in the port)
All are the same strings v8 had; the existing seams still match exactly once each:
`stock-backing-stat` / `stock-backing-about` ("Backing 1:1 share"), `stock-desc` ("tokenized debt
security… tracks the price of the stock 1:1"), `profile-licensed` ("issued by licensed partners and
track the real share price"), `chat-stock-token` ("tracks the price of a real stock… 1:1"),
`stock-card-1to1`, `stock-row-note` + `risk-debt-securities` ("tokenized debt securities").
Check after extraction: `debt securit` 0, `licensed partner` 0, `real share price` 0; the 3
remaining `1:1` are JS ternaries (`?…:1`), not claims.

## 5. Port work that came with v9
- Connect = wallet → network → **one free EIP-4361 signature** (domain, address, chain, nonce,
  issued/expiry) → httpOnly cookie 7 days, per network (`session.chains`). Replaces K4.
- Realtime trades: `eth_getLogs` via `/api/rpc` every 2.5 s, v9's `flash-buy/sell` row + chart
  feedback, then HyperIndex reconcile (holders, %, stats). Latency in `window.__courLatency`.
