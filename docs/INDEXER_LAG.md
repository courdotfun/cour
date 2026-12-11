# Indexer realtime lag — analysis + options (2026-12-10)

## 24h GATE PASSED 2026-12-11 14:02 UTC — Ponder stopped, stopgap removed
- `/lag-history?hours=24` (4663): `stable:true`, 1440/1440 samples (coverage 100%, 23.98 h),
  lag p50 9 s · p99 18 s · max 20 s, **0 samples > 60 s**. `envio_indexing_source_rate_limited_seconds`
  = 66 s over 25.6 h of process time; getLogs 12,829 (empty 0).
- Old Ponder service `indexer` (f3f314b9…): active deployment 0534c273… **removed**
  (`deploymentRemove`). Service + Postgres schema `cour13` **kept for rollback** (redeploy the
  service and point Vercel `INDEXER_URL` back to it). cour.fun keeps reading HyperIndex.
- Monitor: lag stopgap (auto-restart of Ponder) deleted (`monitor/src/lagStopgap.ts` + wiring +
  config); monitor redeployed (d5e1e97f…, SUCCESS, `/health` ok).

## RESOLVED 2026-12-10 — (b) HyperIndex is live (read this first)
- `hyperindex/` (Envio HyperIndex 3.19.0) runs as Railway service **hyperindex**
  (https://hyperindex-production-11670b70.up.railway.app, schema `hx1`, same Postgres).
  **cour.fun reads it since 2026-12-10 ~12:03 UTC** (Vercel `INDEXER_URL` switched, same commit
  6cf03af redeployed; rollback = set `INDEXER_URL` back to the Ponder URL + redeploy, or
  `vercel rollback`). Ponder (`cour13`) still runs in parallel until the 24h gate.
- Backfill 106.2M → 134.7M blocks: seconds, ~10 HyperSync queries, **no 429 during backfill**.
- **HyperSync Free tier limit (measured from `x-ratelimit-*` headers): 15,000 units / 60 s,
  1,000 units per `/query` → ~15 queries/min.** Realtime fires a query per new block (~10/s,
  2 partitions) → 429 → Envio waits for the window reset (~60 s) → 0–60 s sawtooth lag
  (`envio_indexing_source_rate_limited_seconds` ≈ 100% of wall time). Fix on Free:
  `block_throttle: 150` (~15 s) → ~7.6 queries/min, rate-limited time ≈ 0 after boot,
  **steady lag ~5–25 s**. On Starter (~$70/mo) the throttle can drop to ~10 blocks (~1–3 s lag).
- Parity vs Ponder: identical on-chain fields; only backfill USD drifts (both value
  historical trades at "price at indexing time"). Rehearsal on the paused dep2 deployment
  (launch + graduation + v4 pool swaps): matches on-chain state exactly
  (`hyperindex/scripts/verify-onchain.mjs`).
- Deploy healthcheck FIXED: `/health` answers as soon as the API binds (envio runs as a
  supervised child) → deploys end SUCCESS and rollouts swap containers. A Postgres advisory
  lock keeps a single writer during rollout overlap.
- 24h gate: `GET /lag-history?hours=24` → `stable: true` (full window, ≥95% minute coverage,
  no sample > 60 s). Clock effectively started 2026-12-10 ~12:26 UTC (throttle 150 deploy).
  When stable: stop Ponder + remove the monitor lag stopgap (c).

## Symptom
Ponder's realtime engine keeps pace at only **~5 blocks/s**, but Robinhood Chain
produces **~10 blocks/s**, so realtime lag grows unbounded (minutes behind, rising).
Historical backfill is fine (bulk `getLogs`, finishes fast). `/health` & `/ready`
both 200; indexer is stable (0 crashes) — this is purely a throughput deficit.

Impact is limited: token **prices and trading read on-chain directly** (`/api/stocks`,
quotes) and are unaffected. Only indexer-served data lags — trade history, candles,
holders, token lists. The app shows an honest "History & chart delayed ~X min" notice
when lag > 2 min (`/api/indexer-status` + `components/shell/IndexerLag.tsx`).

## Root cause (measured)
Ponder realtime fetches **one `eth_getBlockByNumber` per block, sequentially**. The
Alchemy Robinhood endpoint answers getBlock in **~77–81 ms** regardless of caller
region (measured from both Railway US and EU — see below). At ~80 ms/block serial +
per-block processing/DB round-trips, throughput tops out around 5 blocks/s.

### Option (a) — co-location: TESTED, INEFFECTIVE
Alchemy's `robinhood-mainnet.g.alchemy.com` resolves to OVH **Frankfurt, DE**. We moved
the indexer compute to Railway `europe-west4` and measured:

| region | getBlock avg | getLogs avg | realtime blocks/s |
|---|---|---|---|
| US (default) | 81 ms | 45 ms | ~4.9 |
| EU (europe-west4) | 77 ms | 51 ms | ~5.1 |

getBlock barely moved (77 vs 81 ms) → the latency is in Alchemy's **backend**, not the
network, so co-location can't help. Worse, moving compute to EU pushes DB writes +
API reads transatlantic to the US Postgres. **Reverted to US** (co-located with
Postgres = fast DB + API). Target ≥12 blocks/s NOT achievable by region move.

## HyperSync pricing + chain support (researched 2026-12-10) — pick a token
Both chains we care about are **HyperSync-supported** (not just HyperRPC):
- **Robinhood (4663):** `https://robinhood.hypersync.xyz`
- **Elysium (99901):** `https://elysium.hypersync.xyz`  ← confirmed supported, so multi-chain is viable.

Our current Envio token has **HyperRPC only** (HyperSync `/query` → 403). HyperIndex needs a
**HyperSync-enabled** token. Envio pricing (envio.dev/pricing):

| Package | Cost | Rate limit (per 60s window, per package) | Fit |
|---|---|---|---|
| **HyperSync Free** | $0 | "fair-use" (undisclosed; ~Starter-ish) | Try first — a single self-hosted indexer may fit. |
| **HyperSync Starter** | ~$70/mo (less yearly) | ≈100 rpm (≈1.7 rps) | If free gets rate-limited. |
| **HyperSync Pro** | higher | ≈1000 rpm (≈17 rps) | Only if backfilling many chains fast. |
| HyperIndex **hosted** Production | from $70/mo | Envio runs the indexer for us | Alternative to self-hosting on Railway. |
| HyperRPC (current) | $4 / 1M req | — | Keep for eth_call if needed. |

**Recommendation to buy:** start with **HyperSync Free** (self-host HyperIndex on the existing
Railway Postgres). HyperSync is pull-based bulk streaming — one indexer, mostly a big one-time
backfill then light realtime — so free fair-use likely suffices; upgrade to **Starter ($70/mo)**
only if we hit 429s during backfill. (Hosted HyperIndex $70/mo is the zero-ops alternative.)
**You buy the token;** give me the HyperSync-enabled token and I'll wire + run it in parallel.

## Option (b) — Envio HyperIndex / HyperSync  ⚠️ needs approval (plan only)
HyperSync streams logs **with block metadata (incl. timestamps) inline**, so there is
**no per-block getBlock** — it reads ranges, not blocks-one-at-a-time. This is the
purpose-built fix for fast chains and is the only option that structurally removes the
bottleneck. It also fits the **multi-chain** plan (HyperSync supports many chains incl.
Elysium when added).

- **Work estimate:** rewrite the indexer from Ponder → Envio HyperIndex (new
  `config.yaml` + schema + event handlers). Event handlers port roughly 1:1 (same
  events: TokenLaunched/CurveTrade/Graduated/FeeTaken/Transfer/Swap/…). Keep the same
  Postgres + REST shape so cour-app needs no change. Est. **2–4 days** incl. re-backfill
  + parity check against current data.
- **Token/cost:** our current Envio token has **HyperRPC** but **not HyperSync** access
  (verified: HyperSync `/query` returns 403). HyperIndex needs a HyperSync-enabled plan.
  Envio pricing (self-host HyperSync): free "fair-use" tier exists; paid tiers add
  rate/throughput (Starter ≈100 rpm, Pro ≈1000 rpm). Hosted HyperIndex also an option.
  **Need:** confirm a HyperSync-enabled token + tier. (Get exact quote from envio.dev.)
- **Risk:** medium (indexer rewrite), but isolated — cour-app + contracts untouched;
  can run the new indexer alongside the old on a new schema and cut over when verified.

## Option (c) — scheduled catch-up stopgap: BUILT + TESTED, but INEFFECTIVE here
Implemented in `monitor/src/lagStopgap.ts` (lag>8min + healthy/ready → `serviceInstanceRedeploy`,
max 3/hr → auto-stop + alert, 10-min cooldown, Telegram). **Validated it fires correctly**, but
it does **not** clear the lag in practice, for two reasons found on 2026-12-10:
1. **Indexer redeploys fail the Railway healthcheck** (`/health`, 300 s) and are marked FAILED,
   so Railway keeps the **old container** running — the "restart" never actually swaps in a fresh
   ponder boot. (The old container serves `/health`+`/ready`=200 while lagging, so it looks healthy.)
2. Even when a fresh boot does take over, a *moderate* gap (~tens of minutes) is inside ponder's
   realtime window, so it resumes **realtime (slow)**, not the fast historical sync that only the
   initial backfill (block 106M→tip) used.
**Status: PAUSED** (monitor env `LAG_RESTART_THRESHOLD_S=999999`) so it doesn't churn the indexer
or trip the 3/hr cap for no benefit. Re-enable only if the healthcheck is fixed AND fast catch-up
is confirmed. Net: **(c) is not a usable fix on this setup — (b) HyperIndex is the path.**

### Side-issue to fix during (b): indexer deploy healthcheck
Indexer deployments show status FAILED even while the container runs & serves. The `/health`
check doesn't pass within the 300 s window on a cold boot. The HyperIndex migration (b) should
ship a healthcheck that returns 200 as soon as the HTTP server binds (independent of sync state),
or raise `healthcheckTimeout`, so deploys report success and rollouts actually swap containers.

## Current live state (2026-12-10)
Indexer serves on cour13 (`/health`+`/ready`=200) but realtime lag sits ~80–90 min and drifts.
The app shows an honest "History & chart delayed ~X min" banner (>2 min). Prices & trading are
on-chain and unaffected. This is acceptable **only because the allowlist is still closed**; close
it out with (b) before opening public launches.

## Option (c-historical) — [superseded by the finding above]
On restart, Ponder catches the accumulated gap via **fast historical sync** (getLogs
ranges), then resumes realtime. So a periodic restart bounds lag: with the chain at
~10/s and realtime at ~5/s, lag grows ~5 blocks/s ≈ 300 blocks/min ≈ ~0.5 min of lag
per wall-minute. A restart every ~15 min bounds **max lag ≈ 7–8 min** (then resets to
~0). Trade-off: a brief (~30–60 s) indexing pause per restart + healthcheck blip.
- **Mechanism (recommended):** lag-triggered, not blind cron — the monitor already
  polls every 60 s; when indexer lag > threshold (e.g. 8 min) it calls Railway
  `serviceInstanceRedeploy` (restart, no rebuild) on the indexer. Self-correcting, no
  separate cron service. **Not yet implemented — awaiting go-ahead** (adds an automated
  restart actor on the live indexer).

## Recommendation
Approve **(b) HyperIndex** as the real fix (confirm a HyperSync token/tier), and
meanwhile enable **(c)** as the interim bound so lag can't grow without limit before the
allowlist opens. (a) is closed out as ineffective.
