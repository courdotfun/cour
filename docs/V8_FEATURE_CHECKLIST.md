# V8 feature / animation parity checklist

Goal: everything **alive** in `design/cour-v8.html` is present and equivalent in the app
(`app/`), beyond the static pixel-matrix (which closed at 450/450 — see memory). Status:
- ✅ **same** — present + behaves like v8
- ⚠️ **diff** — intentionally different per §3 (real data) / §4 (feature not live → Coming soon, no fake claims)
- ❌ **not-yet** — missing; must be closed

Recordings (app vs v8) for the key animations live in `docs/visual-diff/animations/`.

> §3 = use real on-chain data, no fabricated values. §4 = features that don't exist yet are
> "Coming soon", never faked. These are the ONLY allowed divergences.

## Legend of source
v8 line refs are into `design/cour-v8.html`. App refs are into `app/`.

---

## 1. Shell / chrome
| Item | v8 | App | Status |
|---|---|---|---|
| Header logo + wordmark | brand mark + `COUR` | `Header.tsx` brandLogo | ✅ same |
| Network selector (header) | dropdown "Robinhood Chain" | `Header.tsx` `data-net` | ✅ same (multi-chain selector = task B) |
| Search bar (⌘K) | top search | `Header.tsx` search | ✅ same |
| Theme toggle dark/light/cartoon | 3 themes, persisted | `ThemeScript.tsx` + `lib/theme.ts` + Header | ✅ same |
| Bottom nav (mobile) | `BottomNav` | `BottomNav.tsx` | ✅ same |
| Connect / wallet button | header right | `WalletModal.tsx` | ✅ same |
| Risk gate modal (first visit) | `.lg-ov` | `RiskGate.tsx` | ✅ same |
| **Sound / SFX + mute button** | Web-Audio engine (`SFX`, `eonSfx`, `PIG_SFX`) + header sound toggle (v8 ~6574–6780) | `public/oink-sfx.js` + `#sndBtn` | ✅ **same** (ported; defaults OFF, user-gated) |
| **Onboarding tour** | coachmark tour (v8 ~7861–7915) | `components/shell/OnboardingTour.tsx` | ✅ done 2026-12-11 — same 3 steps / auto-start rule / Skip·Esc·freeze; footer "Take the tour"; verified 3/3 steps at 1920+390 |
| Mascot Oink + chat bubble | mascot + typed greeting + chat | `public/oink-mascot.js` | ✅ same (content rewritten per §4) |

## 2. Home / market
| Item | v8 | App | Status |
|---|---|---|---|
| Promo carousel (3 slides, auto/nav/dots) | `promos` + orbit art | `Promos.tsx` | ✅ same (slide 2 copy §4: LP burned) |
| Hero orbit (coin orbit animation) | `.orbit` `corepulse`/`coreGlow` | `Promos.tsx` `#orbit` | ✅ same |
| Stocks row (horizontal scroll) | `stockSection` | `StockRow.tsx` | ✅ same; price §3 real v3 TWAP |
| Stock card price + 24h% + spark | demo values | `StockCard.tsx` | ⚠️ diff §3 (real price; 24h "—" until data) |
| Market rows (trending/new/graduated) | `MarketRow` | `MarketRow.tsx` | ✅ same; §3 real tokens |
| Token card + Ava (oink avatar) | `tokenCard` | `TokenCard.tsx`+`Ava.tsx`+`oink-ava.js` | ✅ same |
| Top users (podium + list + top-100 + quick profile) | `topUsers` + `tuBob/tuGlow/tuSheen`, `up*`/`tl*` modals | `components/market/TopUsers.tsx` | ✅ done 2026-12-11 — v8 CSS verbatim; REAL data only: rolling 24h volume/trades from the indexer (`/top-users?window=24h`; label follows what the indexer returns), names from profiles, real follow/portfolio/tier; dropped demo-only verified checks, 30d PnL, Joined (§3/§4) |
| Right rail: Live News | `news-panel` | `NewsPanel.tsx` | ⚠️ diff §3 (empty state, no fake news) |
| Right rail: Top Movers + flash anims | `movers` `mvUp/mvDown` | `NewsPanel.tsx` | ⚠️ real §3 (note: `mrPop` belongs to the end-of-page Oink run, not to Top Movers — see below) |
| **Live-event toasts** | `pushToast` (demo pool) | `components/shell/LiveToasts.tsx` | ✅ done 2026-12-11 — v8 markup/CSS/placement; fires ONLY on real indexer events after page open (new launch, graduation, buy ≥ $1,000), home only; React-rendered (user symbols can't inject HTML) |

## 3. Token page
| Item | v8 | App | Status |
|---|---|---|---|
| Chart (candles) + priceline | `openToken` chart | `Chart.tsx` | ✅ same |
| Indexer-lag notice | — (new) | `IndexerLag.tsx` | ✅ added (honest, >2min) |
| Order panel (buy/sell) | `ex-order` | `OrderPanel.tsx` | ✅ same |
| Trades / Holders tabs | `TradesHolders` | `TradesHolders.tsx` | ✅ same §3 real |
| Creator updates | list | `Updates.tsx` | ✅ list (note: `upIn/upPop` are the Top-users modal animations — ported with TopUsers) |
| ATH toast/chip | `cardAth/athglow/athspark` | — | ⚠️ §3: only on real ATH event ❌ not-yet |

## 4. Other views
| Item | v8 | App | Status |
|---|---|---|---|
| Pools page | `pl-*` | `app/pools/page.tsx` | ✅ same |
| Profile / user | `pf-*`, `okPig` | `ProfileView.tsx`/`UserView.tsx` | ✅ same |
| Oink Collection | `oc*` anims (ocSpin/ocGlow/ocBeam/ocFloat/ocTw) | `app/collection/page.tsx` | ⚠️ diff §4 Coming soon (anims ❌ not-yet, OK since page is CS) |
| Create / launch | `fakeDeploy` | `CreateForm.tsx` | ✅ same (real launch tx; no fakeDeploy) |
| Edit profile modal | `ef-*` | `EditProfileModal.tsx` | ✅ same |
| Wallet / scan modal | `wl-*` | `WalletModal.tsx`/`ScanModal.tsx` | ✅ same |

## 5. Animations (keyframes) — coverage
App `public/v8.css` has **114 / 125** v8 keyframes. Missing 11:
| keyframe | used by | close? |
|---|---|---|
| `mrPop` | end-of-page Oink run (home, desktop) | ✅ `public/end-run.js` (verbatim v8) |
| `tuBob` `tuGlow` `tuSheen` | Top users podium | ✅ TopUsers |
| `upIn` `upPop` | Top users modals | ✅ TopUsers |
| `ocBeam` `ocFloat` `ocGlow` `ocSpin` `ocTw` | Oink Collection | ⚠️ §4 Coming-soon page — low priority |

## Open items to close (priority)
1. ✅ **Sound/SFX engine + mute button** — DONE (`public/oink-sfx.js` + `#sndBtn`; verified live, `eonSfx` defined).
2. ❌ **Onboarding tour** — port the coachmark tour (v8 ~7566–7867). *Remaining.*
3. ❌ **Live-event toasts** — port the toast UI; wire to REAL indexer events only (§3), else dormant. *Remaining — low value while indexer lags + allowlist closed.*
4. ❌ **Missing real animations** — `mrPop`, `tu*`, `up*` hover/enter effects (+ `oc*` only when Oink Collection ships). *Remaining — polish.*

## Recordings — `docs/visual-diff/animations/`
✅ Captured (app vs v8, Chrome 1280×800): **orbit, carousel, oink, modal**. Toast pending its port.

## Bug fixed during this pass
`oink-mascot.js` + `oink-sfx.js` were served as the app HTML shell (middleware `matcher` only
excluded `oink-ava.js` by name; `.js` wasn't in the extension exclusion) → "Unexpected token '<'"
and the mascot/sound scripts were dead on the live site. Fixed by excluding `.js/.mjs/.css` from
middleware (commit 04dca76). Verified: all three serve `application/javascript`, mascot + sound live.

## 2026-12-11 — remaining items closed
- Tour, live toasts (real events), Top users podium/modals, end-of-page Oink run: ported (see rows above).
- **Parity bug found + fixed:** `.navbar` was rendered inside the scaled `#stage`, so its
  `position:fixed` pinned to the stage bottom (y≈2826 at 1920) instead of the viewport (v8: y=990).
  Moved to a body child like v8 → desktop bottom nav floats again (measured identical to v8).
- Favicon (v8 data-URI icon) added — first visits logged a 404.
- Still out of scope by design: Oink Collection anims (`oc*`, page is Coming soon), ATH chip (needs a real ATH event feed).
