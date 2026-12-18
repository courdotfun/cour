# Stage 2c — frontend, docs, API, kit, indexer for the deployed COUR set

Contracts: `deployments/99901-next.json` (deployed 2026-12-18 from `audit-freeze-v2`, launches **paused**, owned by the
owner). Public launches open only when the owner presses "Open public launches" in `script/owner/admin.html` after
approving this stage. Nothing here opens them.

## Rules (owner)

- Public copy says **COUR** only — never v1/v2/"old"/"new" (frontend, docs, API, kit, SDK, ABIs, events, tokenlist).
- **CTEST** `0x46EEE12D9A6054a39Bc8D32eb17Ec1D8d2cA3912` is excluded from every listing (market, explore, leaderboard,
  search, tokenlist, public API lists). One shared exclusion list, used by the indexer queries, API and tokenlist.
- Tokens of the previous Factory (`0x6F0B…ee10`, 12 tokens) are **removed completely** (owner, 2026-12-19): no
  listing, no token page (direct URL → not found), not indexed, not in the tokenlist or API. The previous $COUR is
  removed too and is never shown as $COUR.
- **Official badge:** only for the $COUR the owner will launch on the deployed Factory. Config-driven
  (`OFFICIAL_COUR_TOKEN`, empty until that launch) — with no address configured, no token shows the badge.
- Public numbers only from `docs/v2/PUBLIC_COPY.md` "Verified facts" (checked against the deployed source); no
  unverified number or claim in docs or frontend.
- LP copy: "LP locked forever (owned by the immutable COUR hook, no withdrawal path)" — never "burned to dEaD".
- Anti-snipe tax: 100 % to the COUR treasury (copy in `docs/v2/PUBLIC_COPY.md`). Buys use the extreme price limit
  (D-C), HOLDERS one-block delay + contract holders (D-A/D-D).
- `cour.fun` keeps serving the live site until the owner's go-live OK: work on `v8-port`, preview deploys only,
  auto-promote stays OFF. `deployments/99901.json` / `app/lib/chain/deployment-99901.json` are swapped at go-live.

## H copy rules (owner, 2026-12-19)

- "Stock Reserve" / redeem: if the deployed contracts have no such feature, remove it completely (UI + docs).
- "$60K graduation": replace with the number from the deployed curve, or remove it if it depends on the pair / start
  market cap. No unverified numbers.
- "Initial buy (ETH)": label follows the selected pair.
- Every "LP burned" → "LP locked forever in the COUR hook".
- Docs / integration kit: assets WITH a price route have a USD price (start market cap $4,000); every other quote uses
  the creator's start market cap ("USD unavailable"). Routed today: WHYPE, KNTQ, wNVDAx, EQSPCX.
- Anti-snipe only contract numbers; BUYBACK_BURN docs "burned (sent to 0x…dEaD, verifiable on the explorer)", UI "burned".

## Go-live checklist (I) — order matters

The Factory refuses EVERY launch while paused (`createToken`: `if (launchesPaused) revert LaunchesPaused()` — no owner
exemption), so $COUR cannot be launched before opening. Owner decision 2026-12-19: open → launch $COUR → pause again at
once, then badge, then open for the public. Steps 3–5 are one sitting in admin.html (≈ 1 minute, 4 transactions).

1. Owner reviews the preview (stage-2c) and OKs it.
2. Swap the deployment files (deployments/99901.json ← the deployed set), merge, promote the frontend (launches stay
   paused). Production env: remove the old `OFFICIAL_COUR_ADDRESS` (previous $COUR; the new code does not read it).
3. admin.html → **Open public launches** (owner account, type OPEN).
4. admin.html → **Launch the official $COUR** (any account; fee recipient is fixed to the treasury): Approve 0.01 KNTQ →
   type COUR → Simulate (shows the token address) → Launch. Parameters: COUR/COUR, KNTQ, 300 bps, mode CREATOR, fee
   recipient 0xBfD4…c488, no initial buy, metadata ipfs://QmcfQRSKk2eLSEW1mZ7bMVTYTdfgQNgBG51Yd8mHYMhkuN, salt
   keccak256("COUR official token"). Launched from 0xBfD4…c488 the address is
   **0x1E31693575F6C12291be82cF06C689d724ddb4d5** (deterministic; fork dry runs + admin.html button test).
5. admin.html → **Pause public launches** (owner) right after.
6. **Set NEXT_PUBLIC_OFFICIAL_COUR_TOKEN** = the $COUR address (build-time variable) on production; set the roadmap item
   "Curve as a Uniswap v4 hook" (app/config/roadmap.ts) to `live`.
7. **Redeploy** the frontend (the variable is baked in at build) and promote.
8. **Check**: Official badge on $COUR only; /docs/cour shows the contract + terms; `/tokenlist.json` answers 200 and
   contains $COUR with the `official` tag; `/api/public/token/<$COUR>` official: true.
9. **Check F's first real run**: within ~2 min the monitor log shows "token verified (MIT)" for $COUR and the explorer
   shows it verified with licence MIT (`getsourcecode` → LicenseType MIT).
10. admin.html → **Open public launches** (owner) — public go-live.

Evidence for steps 3–5: packages/cour-sdk/test/official-cour.fork.ts (logs test/out/official-cour-*-launcher.log:
start MC $4,000.00, mode CREATOR, fee recipient = treasury, probe returned, trade while paused, treasury claims 80 %
of the fee; a launcher other than the fee recipient cannot claim) and script/owner/test/admin-cour.fork.mjs (the page's
buttons against a fork: Open → Approve → Simulate → Launch → Pause, ALL PASS). Calldata in admin.html = the dry-run
parameters (packages/cour-sdk/test/official-cour.calldata.ts).

Other go-live items:
- Route watch + token verify run on the Railway monitor (ROUTE_WATCH=1, TOKEN_VERIFY=1); alert delivery needs
  TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID (set by the owner). Robinhood Safe-owner balance alert is off (owner).
- Price routes and the upgradeable-hook finding: docs/v2/ROUTES.md.

## Workstreams (in order — each ends with tests + a preview check)

| # | Area | What changes |
|---|---|---|
| A | ABIs + addresses | `app/lib/chain/abi/*` and `packages/cour-sdk` regenerated from `out/` (Factory, FeeVault, Hook, PriceReader, Token; no Router/Curve/Graduation). Registry: contracts without `router`; v4 Quoter / Universal Router / Permit2 from `docs/CHAIN_FACTS.md`. Shared `excluded-tokens.json`. |
| B | Indexer | New Elysium data source for the deployed set only (start block 27,276,822): Factory `TokenLaunched`, Hook `Trade`/`Graduated`, FeeVault events, token `Transfer` (holders), PoolManager `Swap` filtered to COUR pool ids. Choice of engine (Envio HyperIndex vs Ponder) decided on measured lag (`docs/INDEXER_LAG.md`). |
| C | Trading + launch | Buy/sell via the official Universal Router (`V4_SWAP`, Permit2), quotes via V4Quoter, `amountOutMinimum` slippage, extreme price limit on buys. Launch form → new `CreateParams` (quote, fee 1–10 %, mode, initial buy, salt). Claims: `claim`, `claimHolder`, `executeBuyback`; `pendingHolder` incl. next-block queue. |
| D | Market / explore / leaderboard / token page | Data from the new indexer; curve progress `progressBps`, `quoteToGraduate`; graduated state from `Graduated`; CTEST filtered; previous-Factory tokens absent (page → not found); Official badge from `OFFICIAL_COUR_TOKEN` only. |
| E | API + tokenlist | `/api/public/token/:address` on the new events; `/tokenlist.json` (Uniswap token-list schema, logos from metadata, CTEST excluded, versioned); llms.txt. |
| F | Auto-verification | Every new `TokenLaunched` → explorer `verifysourcecode` with licenseType 3 (MIT). The COURToken standard-JSON input is identical for every token (only constructor args differ), so it is generated once at build time and the job submits it with args read on-chain — no forge at runtime. Retries + status log. |
| G | Metadata / logo | Upload (`/api/upload`, IPFS) → `metadataURI`; `/api/token-image/:address` + OG image read the new `TokenLaunched.metadataURI`; size/type limits; fallback logo. |
| H | Docs + integration kit | `app/lib/docs/v2.ts`, `docs/INTEGRATION_KIT.md` → `gen-docs-kit.mjs`: replace with `PUBLIC_COPY.md`, addresses, events, Universal Router examples. No version wording (grep gate). |
| I | Go-live gate (owner) | Preview E2E with a wallet on mainnet (launch blocked while paused → verified via fork), copy grep gate, CTEST/previous-Factory filter checks, then the owner OKs, the deployment files are swapped, promote, owner opens launches. |

## Progress

- **A** ✅ `61f69eb` — sync script (single source → app/SDK/indexer), on-chain check 19/19, Elysium-only registry,
  Robinhood removed (owner), exclusion list + Official badge config, unit tests 13/13.
- **B** ✅ `a4d3403` + `18ce518` — indexer for the deployed set. Railway service **`hyperindex-cour`** (owner
  decision 2026-12-19; Postgres schema `cour`, HyperSync throttle 300 blocks; the live `hyperindex-elysium` / `ely1`
  is untouched) — `https://hyperindex-cour-production.up.railway.app`. Docker build (envio codegen + tsc) green;
  `scripts/verify-onchain.ts` = "indexer matches the chain" (CTEST: listed=false, absent from /tokens, 2 trades,
  holders = balances, Σ = totalSupply); lib progress == COURHook.progressBps on a fork through graduation (7/7).
  Live indexer lag after the new service: 24 s (unchanged range).
- **C** ✅ `2d2baad` + `a4a49a2` — trading via the official Universal Router (V4_SWAP single, Permit2, amountOutMinimum,
  1.5× gas), quotes via V4Quoter (both phases) with the hook's fee/tax rounding, pay-with-HYPE (wrap / v4 route), new
  CreateParams + launch form (open quotes D10, HYPE via WHYPE auto-wrap D5, unpriced quote → start MC + "USD
  unavailable" D6, "Launches are not open yet" while paused), claims/buyback on the new vault guards, SDK ported.
  Tests: app unit 21 + fork (app calldata through the real router: buy == quote, fee == hook), SDK fork 22/22.
- **D** ✅ `db8821d` — the live UI is v8doc + bridge.js + cour-chain.js (bundle of lib/features): data layer on
  the new indexer schema, previous-Factory tokens → 404, CTEST filtered (indexer + server + bridge), Official badge
  from one source (NEXT_PUBLIC_OFFICIAL_COUR_TOKEN, empty), realtime = hook Trade events (trader = tx.from), launch
  flow on the new CreateParams, creator-fee panel on tokenData. Verified on a local production build against the
  new indexer + mainnet.
- **Finding (D):** the shared viem clients batch concurrent reads into one JSON-RPC batch; the public Elysium RPC
  refuses large batches (10/17 reads failed in a test) → values silently read as null. Fixed for launch quotes;
  other page-build reads (stocks, nativeUsd) share the same risk (pre-existing) — revisit with a keyed RPC.
- **Resolved (D, owner 2026-12-19):** the main UI offers 17 pair assets for a launch, but only WHYPE has a USD price route
  on the deployed PriceReader → other quotes need a creator start market cap (not collected by the v9 form) or a
  price route set by the owner (PriceReader.setRoute).
  → Resolved: USD routes for WHYPE / KNTQ / wNVDAx / EQSPCX (start $4,000); every other pair launches with the
    creator's start market cap, prefilled ≈ $4,000 at the market price ("estimated from market price", editable).
- **E** ✅ `6ca68e1` + `e0effb8` — /api/public/token on the deployed set; /tokenlist.json (official schema; 404 until a
  token is listed; the official $COUR always included once NEXT_PUBLIC_OFFICIAL_COUR_TOKEN is set).
- **Routes + monitoring** ✅ `1e568d0` `6d77435` — live routes WHYPE, KNTQ, wNVDAx, EQSPCX (owner kept all, 2026-12-19).
  Railway monitor ROUTE_WATCH=1: leg depth WARN < $20K / CRIT < $10K, tryUsd failure CRIT, hook proxy/implementation
  change CRIT (EQSPCX pool hook and KNTQ cross-check pool hook are proxies to ONE upgradeable implementation
  0xbb17…2ddf), admin events WARN. admin.html: freeze / unfreeze per routed asset (type the symbol).
- **F** ✅ `52ee82e` — Railway monitor TOKEN_VERIFY=1: every TokenLaunched verified on the explorer with licenseType 3
  (MIT); stored standard-JSON input proven to reproduce a deployed token; args byte-identical to verify.mjs.
- **Open:** alert delivery — the monitor has no TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID (console-only today).
- **Finding (C):** without an initial buy the Factory pulls a 0.01-unit quote probe (returned in the same tx,
  COURFactory._probe) — the launch needs that balance + allowance. Fixed in the app; documented in the SDK README;
  must be in the public docs / kit (H).
- **Finding (C):** the anti-snipe table in PUBLIC_COPY used the NatSpec's unrounded values; the contract uses whole bps
  (t=2 4.61 %, t=3 0.40 %, t=4 0). Corrected; proven by app/test/trade-math.test.ts.
- **Finding for C/H:** send swaps with a gas buffer — a bare estimate can run out when the swap lands in a block with
  a newer timestamp (COURHook TWAP storage writes). Reproduced on a fork (193,919 / 199,202 gas, revert); 1.5× fixes it.
- **Resolved (owner 2026-12-19):** BUYBACK_BURN — docs "burned (sent to 0x…dEaD, verifiable on the explorer)", UI "burned".
- **G** ✅ `f41e292` — logo proxy serves only COUR-Factory tokens and only PNG/JPEG/WebP/GIF by magic bytes (SVG/HTML
  refused, sandbox CSP); metadata description/links sanitised (https only, known keys). One shared image rule.
- **H** ✅ — public copy rewritten for the deployed set, every number from a contract constant or a mainnet read:
  - curve (CTEST poolState / TokenLaunched): 79.46 % of supply in the curve for every token (S·√r/(1+√r)), price ×14.967
    launch → graduation (Q_TICKS 27,060), graduation raise ≈ 3.08× the start market cap (CTEST 3.085×). "$60K" removed
    (≈ $59.9K only as "from a $4,000 start, at the pair's launch price").
  - docs (lib/docs/v2.ts): all pages; integration kit (docs/INTEGRATION_KIT.md → kit.gen.ts) on Universal Router /
    V4Quoter / hook events with SDK-verified topic0s; owner powers from the source; $COUR page shows the address only
    once NEXT_PUBLIC_OFFICIAL_COUR_TOKEN is set.
  - widgets (docs-view.js + docs-app.js): curve constants from mainnet, anti-snipe as contract step values, buyback
    modes "not automatic", timeline "LP locked forever".
  - v8 page (doc.html is verbatim): lib/server/v8copy.ts applied by /v8doc — chatbot Q&A rebuilt from live data
    (launch paused/open, USD-priced pairs, official $COUR), footer, launch modal (+ "fee mode is locked"), initial-buy
    label (HYPE → pair, bridge.js), dead Stock Reserve strings neutralised (RES_SHARE=0, card returned early already).
  - React (rollback) Oink + Promos/BottomNav/Profile/OG image; /api/launch-status pairs from the registry + live
    usdPriced (was a stale stock list) and launchesPaused honoured by Oink.
  - Fail closed: launch blocked with an error when the USD-price read fails (D.launchQuotesError).
  - Gates: app/test/copy-gate.test.ts (rendered docs + served static files) and app/test/v8copy.test.ts (anchors,
    chatbot JS runs, served page clean). Served pages checked locally: 18/18 docs pages clean.
  - Note: `next start` locally drops the ?p= of the middleware rewrite (docs/token data null on /docs/x); production
    routes it correctly (cour.fun/docs/fees carries the page). Check on the preview.
  - Owner check: the $COUR page no longer lists the old team commitments (20 % → buyback & burn, airdrop vesting,
    staking Q1 2027); it says they are plans, see /roadmap. Restore them if they still stand.
  - React rollback pages still name "Robinhood Chain" in static markup; they are served only with COUR_UI=react.
- **H+ (owner 2026-12-19):** $COUR page stays short (plans → /roadmap); /roadmap rewritten as plans (no committed
  percentages — "20 % of platform revenue", vested rewards removed; "COUR v2" item → "Curve as a Uniswap v4 hook",
  In progress until go-live). React rollback cleaned (Robinhood Chain, network logo) and the copy gate now scans
  components/, app/ and config/ too. Start-MC prefill for pairs without a USD price: ≈ $4,000 at the market price
  (D.stocks / /api/stocks spot), labelled "estimated from market price", editable, re-estimated on pair change
  (lib/util/startMcEstimate.ts + bridge.js copy, test/start-mc-estimate.test.ts).
