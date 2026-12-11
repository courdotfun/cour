# COUR — session handoff (for a fresh Claude Code session)

Written 2026-12-10. Purpose: everything a new session needs to continue, especially to
start **(b)+B — multi-chain HyperIndex indexer**. Read `CLAUDE.md` first (build/test/conventions).

---

## 00000. UPDATE 2026-12-11 23:28 WIB — openAllowlist EXECUTED; v9 port on `v8-port`
- Launches are open: tx `0xefa2615494660d8e8073fed96579e1509def42021cf413475ec9e7816f134a33` (2026-12-11 16:28:04 UTC (23:28:04 WIB), block 135661600); `launchAllowlistEnabled()==false` (docs/LAUNCH_DAY.md).
- Elysium: owner = owner's EOA (no Safe, K2). Fresh deployer key generated (address in the session
  report; key only in the gitignored `.env` as `ELYSIUM_DEPLOYER_PK`).
- v9 port: docs/V9_CHANGES.md, docs/V8_PORT_MAP.md. Merge v8-port → master planned Sat 12 Dec
  evening AFTER the owner's phone test; rollback = docs/ROLLBACK_V9.md.

## 000. UPDATE 2026-12-11 — trading live, parity closed, Elysium researched
**Rules (unchanged):** no domain moves, no mainnet Safe txs without the user. **Upgrade HyperSync to
Starter BEFORE activating Elysium or any 2nd chain** — the Free quota (15k units/60 s, 1k/query ≈ 15
q/min) is shared by every chain and tool using `ENVIO_API_TOKEN`; Robinhood alone uses ~7.6 q/min.

**A — trading (live on cour.fun):** order panel wired to COURRouter (buy w/ pair asset, buyWithETH, sell →
pair asset; on-chain quotes curve/v4/v3 with fee, anti-snipe tax, price impact, min received; slippage,
20-min deadline, ERC-20 approve — the frozen router has no Permit2 path; network guard + per-network SIWE;
tx status + robin.etherscan.io link). Claims UI (`FeeCard`) on token page + profile: claim, claimHolder,
executeBuyback (simulated first). Token page falls back to chain reads. Fake numbers removed (1 ETH=$3200,
MSFT route, Liquidity $0, lifetime volume labelled 24h, Pair ETH). **Wallet E2E: 11/11 PASS Chrome+Edge**
(`docs/E2E_WALLET.md`, anvil fork 4663). **Prod smoke 32/32 PASS** (`app/test/smoke-prod.mjs`; this
machine egresses from a geo-blocked region → run with `SMOKE_CRAWLER_UA=1`).
**B — Vercel:** one project only (`cour-app`); `frontend` git link removed then project deleted.
Rollback = previous cour-app deployment (`vercel rollback`, see GO_LIVE §8.1).
**C — v8 parity:** tour, live toasts (real events only), Top users podium/modals, end-of-page Oink run,
favicon; **navbar fixed-position bug fixed** (was inside the scaled #stage).
**D — Elysium:** `docs/ELYSIUM_DEPLOY_PLAN.md`. v4 is there (no contract change needed) but only WHYPE is
usable as pair asset and its reference pool is thin (~$5.6K real vs $155.8K "virtual" that passes our
guard). Prepared: `script/config/elysium.json`, chain-parameterised `01_DeployCore`, generic
`02b_ConfigurePairAsset`, registry + indexer entries (inactive). Nothing deployed.

**Deploy sources (checked 2026-12-11):**
| Platform | Service / project | Source | Auto-build on push? |
|---|---|---|---|
| Vercel | `cour-app` (root `app/`) | GitHub `courdotfun/cour` master | yes (only Vercel status on commits) |
| Vercel | `frontend` | — | **deleted** (was the "20× failed" source) |
| Railway | `hyperindex` | CLI `railway up` from `hyperindex/` | no (not repo-linked) |
| Railway | `indexer` (Ponder) | CLI | no — its FAILED deploys were healthcheck failures, not pushes; stopped at the 24h gate |
| Railway | `monitor` | CLI | no |
| Railway | `Postgres`, `app-db` | Docker image | no |
| Railway | `hx-rehearsal` | — | empty (deployment removed) — delete in UI (project token can't) |

**Pending / scheduled (session-only crons):** 24h gate 11 Dec 19:47 WIB (stop Ponder + remove stopgap
if stable) → 20:23 WIB deploy hyperindex (`/top-users?window=24h` + Elysium prep, committed).
App-side for Elysium later: "wrap HYPE → WHYPE then buy" step (router can't buyWithETH a wrapped-native pair).

## 00. UPDATE 2026-12-10 (later the same day) — (b)+B DONE, 24h gate running
- **HyperIndex live** (`hyperindex/`, Railway service `hyperindex` id `4dd307b4-eb75-4b3f-9f6c-f440a3f96418`,
  https://hyperindex-production-11670b70.up.railway.app, schema `hx1`). **cour.fun reads it**
  (Vercel `INDEXER_URL`). Lag ~5–25 s (was ~80 min–8.5 h). Ponder still running until the 24h gate.
  Details + Free-tier numbers: `docs/INDEXER_LAG.md` (top section). Multi-chain: `docs/MULTICHAIN.md`.
- App multi-chain foundation committed (registry, guard + per-network SIWE, chain filter, app-db
  `chain_id` expand migration APPLIED). **Not yet deployed — user pushes master.**
- Leftovers: empty Railway service `hx-rehearsal` (33dac871…) — deployment removed, delete in UI
  (project token can't delete services); schemas `hxr`/`hxr2` in the indexer Postgres are rehearsal
  data and can be dropped. Railway warns `railway.json` (config-as-code) is deprecated — the
  hyperindex healthcheck/start command were ALSO set via the API so they don't depend on it.
- Next: 24h gate → stop Ponder service + delete `monitor/src/lagStopgap.ts`; then (later) the
  remaining app wiring of buy/sell UI onto `lib/features/trade.ts` (already guarded).

## 000. UPDATE 2026-12-10 (evening) — rules + open work
- **RULE: upgrade HyperSync to Starter BEFORE activating Elysium (or any 2nd chain).** The Free
  quota (15k units/60 s, 1k per query ≈ 15 q/min) is shared by every chain and every tool using
  `ENVIO_API_TOKEN`; Robinhood alone already uses ~7.6 q/min with `block_throttle: 150`.
- Done: cour.fun = HEAD 86a29a7 (verified /api/version); rehearsal schemas hxr/hxr2 DROPPED
  (hx1, cour13, hx_ops, ponder_rpc_cache_1 untouched; temp TCP proxy deleted). 24h gate scheduled.
- **OPEN (priority):** audit 2026-12-10 — UI wiring status:
  launch ✅ (CreateForm) · send ✅ (WalletModal) · **buy/buyWithETH/sell ❌** (OrderPanel is
  visual-only; `lib/features/trade.ts` imported nowhere) · **claim/claimHolder/executeBuyback ❌**
  (`lib/features/claims.ts` has no UI). Plan:
  1. `lib/features/quote.ts`: curve → `router.quoteBuy/quoteSell`; graduated → v4 Quoter
     0x8dC178EFb8111bb0973dd9d722ebEFF267C98f94 `quoteExactInputSingle` with PoolKey
     {sorted currencies, fee 0, tickSpacing 60, hooks COURHook}; buyWithETH → v3 QuoterV2
     0x33e885eD0eC9BF04EcFB19341582AAdCB4c8A9E7 `quoteExactInput(router.ethInPath(stock))` then curve/pool.
     Add both quoters to registry `extra`.
  2. Wire OrderPanel: balances, 25/50/75/Max, pay ETH|pair asset, sell → receives pair asset only
     (router.sell is exact-input; relabel "Amount to sell"), slippage 1% + 20-min deadline, ERC-20
     approve (router has NO Permit2/permit path — contracts frozen), guardAction, status + explorer
     link + TxTarget. Limit tab = "Coming soon" (out of scope). Remove fake "1 ETH = $3200".
     Stock pages (StockView reuses OrderPanel) = honest "coming soon" unless stockswap paths fixed
     (swapEthForStock uses a hardcoded 0.3% single hop — wrong for NVDA).
  3. Token page: on-chain fallback in `lib/server/token.ts` when the indexer lacks the token
     (needed for fresh launches and for fork e2e); creator-fee claim (`creatorOwed`), holder claim
     (`pendingHolder`, HOLDERS mode) and executeBuyback (`buybackOwed`, fee recipient only, modes
     2/3) on the token page + v8 profile "Created" cf-panel.
  4. E2E: Playwright + injected EIP-1193/6963 wallet (node-side viem key) against an anvil fork of
     4663 (NEXT_PUBLIC_RPC_URL/RPC_URL → anvil). Fork-only: impersonate the Safe to allowlist the
     test account (local state, NOT a Safe tx). Flow: connect → SIWE on 4663 → buy (NVDA + ETH) →
     sell → launch (mode CREATOR) → buy → claim creator fees.
  5. Then smoke cour.fun (Chrome + Edge, 1920 & 390, 0 console errors).

## 0. TL;DR of where we are
- Contracts are **live on Robinhood Chain (4663)**, frozen (tag `audit-freeze-v1`), owner =
  **Safe 2-of-3**, **launch allowlist still ON** (invite-only; only the deployer can launch).
- **Frontend `app/` (Next.js) is LIVE at https://cour.fun** (promoted 2026-12-09 19:34 UTC from
  the old Vite `frontend` project to the `cour-app` Vercel project). Prices/trading read on-chain.
- **Indexer (Ponder, schema `cour13`) is up but realtime-lagging** (~80–90 min, structural — see §6).
  The app shows an honest "History & chart delayed ~X min" banner. **(b)+B replaces this with
  Envio HyperIndex** — the whole point of the next session.
- Do NOT open the allowlist, move the domain, or run any Safe tx without the user (§4).

---

## 1. On-chain (Robinhood Chain, chainId 4663) — FROZEN
Source of truth: `deployments/4663.json` (its `note` field is stale re: ownership — use the values
below). Contracts tag `audit-freeze-v1`, `src/` is **frozen** (byte-identical to the tag).

| Contract | Address |
|---|---|
| factory | `0x771a90Ff8E9Be8dC9091494D9466C35D162c0f4C` |
| feeVault | `0x69263a34BebDeF24Db3384bfdf9c52794B3a0C76` |
| hook | `0xD516b7F1F5F8556b731c5eaA1F0B0E19b080A0CC` |
| router | `0x835Afd54F9BA20b18b6807B44886123E85A586f9` |
| priceReader | `0xF7C914E7B7580a7653DcC3b7574bf041F615e359` |
| curveImpl | `0x7E9dc67a6e0ADF7F35045569efdaE1424D023c00` |
| graduationImpl | `0xD98f73470D88CDFaCc55a63D34A341bC53efFCc7` |
| poolManager (v4) | `0x8366a39CC670B4001A1121B8F6A443A643e40951` |
| positionManager (v4) | `0x58daec3116aae6D93017bAAea7749052E8a04fA7` |
| usdg (6-dec) | `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` |
| weth | `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` |
| nvda (18-dec) | `0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC` |
| nvda/usdg v3 pool (fee 500) | `0xd4EB21209C4D6093f80B5b84f5C45cc093EA14a3` |
| v3 Factory | `0x1f7d7550B1b028f7571E69A784071F0205FD2EfA` |

- **Owner of factory/feeVault/router/priceReader = Safe 2-of-3 `0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2`**
  (handover done 2026-11-16; `pendingOwner()==0`). **No Timelock** (decided 2026-12-03). Safe owners:
  `OWNER_1/2/3` in `.env`. `app.safe.global` doesn't support 4663 → Safe driven via `script/safe/` + MetaMask.
- **Start block** for indexing: `106215255`. Chain ~10 blocks/s, sub-second, use `block.timestamp`.
- Mainnet RPC host is `rpc.mainnet.chain.robinhood.com` (bare `rpc.chain.robinhood.com` is DEAD).
- Only **NVDA** is an allowlisted pairing stock today (TSLA/AAPL/… are a TODO — see `docs/CHAIN_FACTS.md`;
  full enumeration was blocked: chain is pool-dense + our Envio token lacked HyperSync then).

## 2. Hosting
### Vercel (team `cour1` = `team_lL90RBIKuMfDpPnn3iBabafk`, CLI login `courdotfun`)
- **`cour-app`** (`prj_DXsz5b6PTeDkxUoE88zb5fPQ9Vp8`) — the LIVE Next.js app. Root dir `app/`.
  **git-connected to `courdotfun/cour` master → auto-deploys on push.** Serves `cour.fun` + `www.cour.fun`
  (www → 308 → apex, in-app via `next.config.mjs`). `/api/version` returns the deployed commit SHA.
- **`frontend`** — the OLD Vite site. No longer serves the domain. **Deletable 2026-12-23** (14 days
  post-promote) if no rollback. Keep until then as the instant rollback target (see `docs/GO_LIVE.md §8.1`).
- MCP Vercel is authed to a DIFFERENT account (team "ballasted") — **use the Vercel CLI** for `cour1`.
- To force a deploy with the SHA baked: `npx vercel deploy --prod --yes --scope cour1 --env COUR_GIT_SHA=$(git rev-parse HEAD)`.

### Railway (project `cour` = `3ea985e0-fa8e-4fa7-93bc-f69d9dc4b865`, token = `.env` `RAILWAY_TOKEN`)
Services (ids): indexer `f3f314b9-54d7-4ed1-b4d7-209f9e159748`, monitor `32cf981d-3b26-42d3-bef8-fe9601529e25`,
Postgres (indexer DB) `30fae64c-1401-43b4-a0e1-04d85adcf726`, app-db `66aaeda7-3ee9-45d3-a116-ddf8840afedd`.
Environment id (production) `ac20431f-1b6e-4c5f-a8fb-1b58af9c75c2`.
- **indexer** → https://indexer-production-f5ef70d7.up.railway.app (`/health`, `/ready`, `/status`, `/metrics`, GraphQL + REST).
  ⚠️ Has a **custom start command in the Railway UI** that hardcodes `--schema cour13`; it OVERRIDES the
  `DATABASE_SCHEMA` env var. Change it via GraphQL `serviceInstanceUpdate(...input:{startCommand})` when rolling schema.
  ⚠️ Indexer deploys currently end **status FAILED** (healthcheck `/health` 300s doesn't pass on cold boot)
  even though the container runs — a side-issue to FIX during (b) (see `docs/INDEXER_LAG.md`).
- **monitor** → https://monitor-production-8079dfd3.up.railway.app. Runs: health loop, Safe-owner ETH alerts,
  stock-price snapshot poller (→ app-db `app.stock_snapshots`, single writer), DB-volume alert (verified working),
  and the **lag stopgap (currently DISABLED** via `LAG_RESTART_THRESHOLD_S=999999` — it didn't work, see §6).
- Postgres: 1.3% of 20GiB. Only schema `cour13` + `ponder_rpc_cache_1` (220MB, keep). No stale schemas.
  To connect from outside: enable a temp TCP proxy (`tcpProxyCreate`), connect, then `tcpProxyDelete`.

## 3. Env vars (names only — values in `.env`, gitignored; NEVER print values)
`RH_RPC_URL`, `RH_TESTNET_RPC_URL`, `DEPLOYER_ADDRESS`, `TREASURY`, `MULTISIG`, `ETHERSCAN_API_KEY`,
`RAILWAY_TOKEN`, `VITE_WC_PROJECT_ID`, `PINATA_JWT`, `OWNER_1/2/3`, `APP_DATABASE_URL`,
`VERCEL_AUTOMATION_BYPASS_SECRET`, `PONDER_RPC_URL_4663` (Alchemy, paid/uncapped now),
`ENVIO_HYPERRPC_TOKEN` (HyperRPC only), **`ENVIO_API_TOKEN`** (HyperSync Free — NEW, for (b)).
- cour-app prod env (Vercel): `NEXT_PUBLIC_RPC_URL`, `RPC_URL`, `INDEXER_URL`, `PINATA_JWT`, `PINATA_GATEWAY`,
  `APP_DATABASE_URL`, `SESSION_SECRET`, `NEXT_PUBLIC_WC_PROJECT_ID`, `COUR_GIT_SHA` (per deploy),
  `NEXT_PUBLIC_DISABLE_GEOBLOCK` (unset in prod; `=1` only to bypass geo-block in testing).
- monitor env: `MONITOR_RPC_URL` (Alchemy), `MONITOR_FALLBACK_RPC_URL` (public RH), `INDEXER_DATABASE_URL`,
  `INDEXER_VOLUME_BYTES`, `VOLUME_ALERT_PCT=70`, `APP_DATABASE_URL`, `STOCKS_API_URL`, `RAILWAY_API_TOKEN`,
  `RAILWAY_INDEXER_SERVICE_ID`, `RAILWAY_ENVIRONMENT_ID_INDEXER`, `LAG_RESTART_THRESHOLD_S=999999` (stopgap off).

## 4. Standing rules (do not break without the user)
- **`src/` contracts are FROZEN** (tag `audit-freeze-v1`). Do not modify Solidity in `src/`. Indexer/app only.
- **Do NOT move the domain** and **do NOT execute any Safe tx** (allowlist open, config, pause) without the user.
  The user signs the allowlist-open tx themselves after manual buy/sell tests. `script/safe/openAllowlist.safe-tx.json` is ready.
- **Real data only (§3)** — no fabricated prices/volumes/news/toasts. Features that don't exist yet =
  "Coming soon", never faked (§4). These are the ONLY allowed divergences from v8.
- **Visual = `design/cour-v8.html`** (§5). CSS ported verbatim; don't rewrite to a framework.
- Commit messages end with the Co-Authored-By trailer. Branch off master only if asked to; the user pushes to master here.

## 5. Current app state (what's done / remaining)
- B2–B5 done: real v3-TWAP stock prices (`/api/stocks`), Top Movers from real 24h, Live News empty state,
  Oink mascot + chat (content rewritten, `docs/FRONTEND_CHANGES.md`), removed "1:1 share".
- Geo-block LIVE: `app/lib/config/regions.ts` blocks US + OFAC (CU/IR/KP/SY + sanctioned UA oblasts),
  crawlers exempt, fail-open on unknown, `/blocked` page. **Final list pending legal** (`docs/LEGAL_TODO.md`).
- Sound/SFX engine ported (`public/oink-sfx.js` + `#sndBtn`). Honest indexer-lag banner (`IndexerLag.tsx`).
- Middleware: static `.js/.mjs/.css` bypass it (fix — `oink-*.js` were being served as HTML).
- **Task A remaining (not-yet, lower priority):** onboarding tour (v8 ~7566–7867), live-event toasts
  (wire to REAL indexer events only), minor hover/enter anims (`mrPop`, `tu*`, `up*`). Checklist +
  recordings in `docs/V8_FEATURE_CHECKLIST.md` + `docs/visual-diff/animations/`.

## 6. Indexer lag (the problem (b) solves) — full analysis in `docs/INDEXER_LAG.md`
Ponder realtime does one `eth_getBlockByNumber` PER block, sequentially; Alchemy's Robinhood getBlock is
~80ms **backend latency regardless of region** (tested US vs EU) → ~5 blocks/s vs the chain's ~10 → lag grows.
- (a) co-location: TESTED, ineffective (latency is backend, not network). Reverted to US.
- (c) stopgap (monitor auto-redeploy): BUILT + safeguarded but INEFFECTIVE (deploys fail healthcheck → old
  container keeps running; moderate gaps resume slow realtime). **DISABLED.**
- (b) **HyperIndex is the fix** → §7.

## 7. PLAN — (b)+B: multi-chain Envio HyperIndex (the next session's job)
Goal: replace the Ponder realtime bottleneck with HyperSync (block data inline, no per-block getBlock) AND
lay the multi-chain foundation (Robinhood 4663 active now; Elysium 99901 prepped-but-inactive).

**Confirmed:** both chains are HyperSync-supported — Robinhood `https://robinhood.hypersync.xyz`, Elysium
`https://elysium.hypersync.xyz`. Token `ENVIO_API_TOKEN` (HyperSync Free) is in `.env`. If Free 429s during
backfill → report the numbers before the user upgrades to Starter (~$70/mo).

**Steps (run parallel to the live Ponder; zero-downtime cutover):**
1. **Scaffold** a HyperIndex project (new dir, e.g. `hyperindex/`): `config.yaml` (networks: 4663 active,
   99901 commented/disabled), `schema.graphql`, event handlers. Keep the SAME entities/fields the app's
   `/api/ix` + REST expect, so cour-app needs no change. **Add `chainId` to every entity** (multi-chain).
2. **Port event handlers** ~1:1 from Ponder (`indexer/src/index.ts`): TokenLaunched, CurveTrade, Graduated,
   FeeTaken (vault+hook), Transfer (holders), Swap/ModifyLiquidity (v4 pools, filtered to COUR pool ids),
   admin events. Reuse the math in `indexer/src/lib.ts` (candles, priceX18, stockUsd). Stock-USD: HyperSync
   is logs-only — keep `eth_call` for `PriceReader.stockUsd` via Alchemy (as today).
3. **Run it on a NEW Postgres schema** (e.g. `hx1`) in the SAME Railway Postgres (or a new service), as a
   SECOND Railway service, so Ponder (cour13) keeps serving cour.fun uninterrupted.
4. **Backfill + verify**: compare HyperIndex vs Ponder data (token list, candles, trades, holders, stats)
   for the same blocks. Report any diffs. Measure HyperSync backfill speed + any 429s.
5. **Fix the deploy healthcheck** (so rollouts actually swap containers): make `/health` 200 as soon as the
   HTTP server binds (independent of sync), or raise `healthcheckTimeout`.
6. **Cutover**: point cour-app `INDEXER_URL` (and `/api/ix` proxy) at the HyperIndex service. Keep Ponder
   running in parallel. **Per the user: turn off the old Ponder service only after HyperIndex is stable 24h
   with lag ≤ 1 min, and remove the lag stopgap (c) from the monitor at that time.**
7. **API chain filter**: `/api/ix`, `/api/stocks`, search accept an optional `chainId` filter. App DB keys
   (profiles/follows/token_updates) become `(chainId, address)`. Header network selector = active chain;
   market can show "all chains" + per-chain filter. (This is task B — the registry + per-network signing
   described in the chat is the app-side half; do it alongside or after the indexer is multi-chain.)
8. **Elysium (99901)**: only prep config (addresses TBD — needs the same prerequisite check as any new chain:
   v4 PoolManager/PositionManager/Permit2, pairing assets + on-chain price source, explorer, RPC/indexer, Safe).
   Do NOT deploy Elysium contracts now. Document the add-a-chain steps in `docs/MULTICHAIN.md`.

**App-side multi-chain (task B) details** (from the user): same mechanism all chains (launch/curve/graduation/
fee 1–10% 80-20 four-mode/anti-snipe/initial-buy/buy-sell); only network + pairing assets differ. Rename the
internal generic "stock" → "pair asset" (UI labels keep Stock/Token). **Network switch REQUIRES signing**:
`wallet_switchEthereumChain`/`addEthereumChain` then SIWE/EIP-4361 with that chainId; session bound to
(wallet, chainId); before EVERY action check walletChainId == sessionChainId == token's chainId from the
registry, else block + prompt + re-sign; `chainChanged` invalidates the session; tx modal shows a network
badge + target contract address. Study montramarket.xyz UX patterns (keep v8 design). Build the registry
(`app/lib/chains/`) with Robinhood 4663 as the only active chain; no hardcoded chainId/addresses in components.

---

## 8. Quick commands
- Build/test contracts: `./bootstrap.sh` then `forge build` / `forge test` (slow ~40–90s; keep via_ir + runs).
- App build: `cd app && ./node_modules/.bin/next build` (pnpm's pre-run install check flakes on network;
  call the binaries directly: `./node_modules/.bin/tsc --noEmit`, `./node_modules/.bin/next build`).
- Railway: `RAILWAY_TOKEN=... railway status|logs|variables|up --service <svc>` (project token; `railway ssh`
  needs a USER token, not the project one). Redeploy a service: GraphQL `serviceInstanceRedeploy(serviceId, environmentId)`.
- Indexer lag live: `curl https://cour.fun/api/indexer-status`.
