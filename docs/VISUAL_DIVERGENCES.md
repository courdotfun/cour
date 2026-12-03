# Visual divergences — views intentionally NOT pixel-identical to design/cour-v8.html

Three views are excluded from the strict ALL-PASS pixel gate for their **content body**, because
the app intentionally differs from v8 there — either it shows **real data** where v8 shows
fabricated demo data (§3), or it shows a **"Coming soon"/not-built** state for a feature that
doesn't exist yet (§4). For each, the **shared chrome** (global header, nav, the view container,
layout skeleton, typography, spacing) is still compared in the parity matrix with a mask over
*only* the divergent region; those cells are marked **"lulus sebagian (§3/§4 area masked)"**.

This file is the record of what differs and why, and what must happen for each to become
pixel-identical later. Screenshots: `docs/visual-divergences/<view>/{app,v8}-<width>-<theme>.png`
(390 & 1440 × classic/light/cartoon), captured by `app/test/captureView.mjs`.

Legend for "what's needed to converge": a concrete future change that would let the view be
pixel-matched without faking data.

---

## 1. `user` — public profile (`/u/[address]`)

**App (real data):** minimal profile — avatar, name/short-address, followers/following (from the
`app.follows` DB), bio, and real on-chain holdings. No fabricated metrics.

**v8 (demo):** `showUserPage` builds a rich `.ug` card from a `Math.random`/hardcoded `U[]` array:
tier, rank (#N by 24h volume), 30-day PnL, 24h volume, trade count, a "Recent activity" feed, an
Oink "Badges" row, and "Top holdings" with fabricated share percentages.

| Element | app | v8 | Reason |
|---|---|---|---|
| tier / rank / "Verified" chips | absent | demo values | §3 — no real tier/rank system |
| Portfolio / 24h volume / Trades / 30d PnL stats | absent | `Math.random` | §3 — fabricated |
| Recent activity feed | absent | fabricated trades | §3 |
| Badges (Oink) | absent | cosmetic Oink art | §4 — Oink not shipped |
| Top holdings with % bars | real holdings list | fabricated % | §3 |
| avatar | gradient/initial | demo NPC `headSvg` | cosmetic |

**Shared chrome compared:** global header + nav + the `#user`/`#profile` view container + page
background + typography. **What's needed to converge:** a real tier/rank/PnL/activity service +
the Oink badge system; until then the app should keep real-data-only.

| app (390, classic) | v8 (390, classic) |
|---|---|
| ![app](visual-divergences/user/app-390-classic.png) | ![v8](visual-divergences/user/v8-390-classic.png) |

_Full set (390 & 1440 × classic/light/cartoon): `docs/visual-divergences/user/`._

---

## 2. `wallet` — wallet modal (Receive / Send / Swap)

**App (disconnected fixture):** the wallet modal opens and shows "Connect a wallet first."

**v8 (disconnected):** `openWModal` early-returns to `openConnect()` — v8 shows the **connect
modal**, not the wallet modal, when no wallet is connected. So in the disconnected harness state
the two sides show **different modals entirely**; there is no shared modal body to compare.

| Element | app | v8 | Reason |
|---|---|---|---|
| modal shown when disconnected | wallet modal ("connect first") | connect modal | different flow |
| Receive (QR + address) | real address (once connected) | demo address + asset picker | §3 — real vs demo |
| Send | real ETH/ERC-20 transfer | demo balances | §3 |
| Swap | "coming soon" | demo swap | §4 |

**Shared chrome compared:** the underlying home view + the modal backdrop + header (the modal
body is masked). **What's needed to converge:** a deterministic **connected-wallet fixture** with
matching balances on both sides (and the app would need to replicate v8's demo asset picker),
which conflicts with the real-data-only principle — a product/harness decision.

| app (390, classic) | v8 (390, classic) |
|---|---|
| ![app](visual-divergences/wallet/app-390-classic.png) | ![v8](visual-divergences/wallet/v8-390-classic.png) |

_Full set (390 & 1440 × classic/light/cartoon): `docs/visual-divergences/wallet/`._

---

## 3. `collection` — Oink Collection (`/collection`)

**App (§4):** a centered `.panel` with "Oink Collection" + "Coming soon" (the on-chain Oink
collection is not live).

**v8 (demo):** `showView('collection')` builds a full Oink-skins **marketplace** at runtime —
`.oc-hero`, stat tiles, a rarity-filtered `.oc-grid` of skin cards (shop + listings, lock/"Not
tradable" tags), spotlight card, tabs/chips. Entirely cosmetic Oink content.

| Element | app | v8 | Reason |
|---|---|---|---|
| view body | "Coming soon" panel | full skins marketplace | §4 — Oink Collection not shipped |
| skin cards / rarity / prices | absent | fabricated | §3/§4 |

**Shared chrome compared:** global header + nav + the `#collection` view container + background.
**What's needed to converge:** ship the Oink Collection (on-chain skins) and port its UI; until
then "Coming soon" is the honest state.

| app (390, classic) | v8 (390, classic) |
|---|---|
| ![app](visual-divergences/collection/app-390-classic.png) | ![v8](visual-divergences/collection/v8-390-classic.png) |

_Full set (390 & 1440 × classic/light/cartoon): `docs/visual-divergences/collection/`._

---

## Note on `stock`
`stock` (`/stock/[symbol]`) IS a full pixel-target (not excluded): it reuses v8's `#token` chrome
dressed as a stock and passes the gate. Its only masked areas are the chart/order-panel/price
(same dynamic-region policy as the token page) and the **legal copy** (description, backing,
risk note), which is intentionally neutral pending legal review — see `docs/LEGAL_TODO.md`.
