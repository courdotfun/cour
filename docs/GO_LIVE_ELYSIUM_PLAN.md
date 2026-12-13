# Go-live plan — cour.fun → Elysium (Sunday 13 Dec 2026)

**Status: DRAFT FOR OWNER APPROVAL. Nothing here has been executed.**
Owner = you (EOA `0xBfD4F1E813A0287918517e2f8F2B57884bD7c488`). "Claude" = this agent (CLI on this machine).

## 0. Where things stand (checked 12 Dec)

| Item | Now |
|---|---|
| `cour.fun` / `www.cour.fun` | Vercel project **cour-app**, production deployment `cour-ndw9ntdix-cour1.vercel.app` = branch `master` @ `05d6ea1` — the **Robinhood** app (title still says "stock-backed", which the new app removes) |
| New app | branch `v8-port` (44 commits ahead of master), live on **preview.cour.fun**; E2E on an Elysium fork: desktop 15/15, WebKit iPhone 14/15 (local-http cookie check only) |
| Contracts | Elysium final set (tag `elysium-v1`), owner = your EOA, 17/17 pairs active, launches allowlist off, `launchesPaused = false` |
| Indexer | Railway `hyperindex-elysium` (HyperSync, lag 5–50 s) |
| Function region | cour-app project set to **sfo1** on 12 Dec (next to Railway `sfo`); applies to production only at the next production deploy |
| Production env missing for Elysium | `RPC_URL_99901`, `PINATA_GATEWAY`; `INDEXER_URL` still points at the Robinhood indexer |

## 1. Switch production (merge → build → promote)

Zero-downtime: a production build is created **without** taking the domain, tested on its own URL,
then the domain is moved to it in one atomic step (`vercel promote`). The old deployment stays and
is the rollback target.

| # | Who | Step | Command / action | Check |
|---|---|---|---|---|
| 1 | Claude | Freeze code: last E2E on fork (desktop + WebKit iPhone) on `v8-port` HEAD | `node test/e2e-wallet/elysium-flow.mjs` | all PASS |
| 2 | Claude | PR `v8-port` → `master`, CI green, then merge (you approve the PR) | `gh pr create` / `gh pr merge` | master = v8-port |
| 3 | Claude | Production env (Production scope, cour-app): `INDEXER_URL=https://hyperindex-elysium-production.up.railway.app`, `RPC_URL_99901=<Alchemy Elysium>` (sensitive), `PINATA_GATEWAY=https://yellow-tired-ocelot-654.mypinata.cloud`; leave `NEXT_PUBLIC_ENABLE_ROBINHOOD` **unset** (= Robinhood hidden, E2) | `vercel env add … production` | `vercel env ls production` |
| 4 | Claude | Production build **without** domain | `vercel deploy --prod --skip-domain --scope cour1` | gets `cour-xxxx.vercel.app` |
| 5 | Claude | Smoke test that URL: home (Elysium, 17 stocks, logos), token page, stock page, `/api/launch-status`, `/api/token-image/<GICOR>`, `/ops/elysium-admin.html`, `/docs` | `node test/e2e-wallet/latency.mjs`, `probe-demo.mjs` | 200s, no demo data |
| 6 | **Owner** | "GO" in chat | — | — |
| 7 | Claude | Promote (atomic switch of `cour.fun` + `www`) | `vercel promote cour-xxxx.vercel.app --scope cour1` | `curl -I https://cour.fun` shows the new deployment id |
| 8 | Owner | Phone check on **cour.fun** (not preview): connect → sign on Elysium → buy 0.01 HYPE of COINK → sell → HYPE | Bitget | tx hashes to Claude |
| 9 | Claude | Verify those tx on-chain + evidence `docs/evidence/2026-12-13/` | cast / explorer | status 1 |

**Expected downtime: none.** The alias switch is atomic; open tabs keep the old JS until reload.
Every user signs once more (sessions are per network; Elysium is new for most).

### Rollback (≤ 1 minute)
- `vercel promote cour-ndw9ntdix-cour1.vercel.app --scope cour1` (or Vercel dashboard → Deployments → previous → *Promote*). Deployments are immutable (code **and** env), so the old one comes back exactly as it was.
- Contracts are not touched by a rollback. Tokens launched on Elysium keep trading on-chain (curves never stop); they are simply not shown by the old app until we promote again.
- Trigger: site down / wrong prices / trades failing for > 10 min that a hotfix can't solve.

## 2. Old Robinhood tokens — can holders still sell?

Yes, on-chain nothing changes: curves and pools on Robinhood Chain keep working forever. Options for a UI:

| Option | How | Risk | Recommendation |
|---|---|---|---|
| **A. `legacy.cour.fun`** | Point a subdomain at the *current* production deployment `cour-ndw9ntdix` (the Robinhood app, unchanged). You add DNS `legacy` → `76.76.21.21` (same as preview); Claude adds the domain + alias | none (code already live today) | **Recommended** |
| B. Robinhood switch in the new app | `NEXT_PUBLIC_ENABLE_ROBINHOOD=true` | mixes networks on cour.fun, contradicts E2 | no |
| C. Direct contract | robin.etherscan.io → Router `0x835Afd54…86f9` → Write → `sell(token, tokensIn, minOut, deadline)` (after `approve`) | technical users only | document it as the fallback |

Plan: A + C documented on `cour.fun/docs` ("Robinhood Chain tokens (legacy)").

## 3. Launch-day checklist (Sunday 13 Dec, WIB)

| Time | Who | What |
|---|---|---|
| 09:00 | Claude | Status: indexer lag, Alchemy OK, Railway services up, preview E2E green, Vercel no errors |
| 09:30 | Owner | Approve go (chat) |
| 09:30–10:00 | Claude | Steps 1–5 above (merge, env, build, smoke) |
| 10:00 | Claude | **Promote** (step 7) |
| 10:05 | Owner | Phone check (step 8) |
| 10:15 | Claude | Verify + evidence; post-live checks below |
| 10:30 | Owner | Announce (X / Discord) — only after the phone check passes |
| every 30 min until 22:00 | Claude | Monitoring round (below) |

### Post-live checks (10:15)
- `https://cour.fun` → defaultChainId 99901, title without "stock-backed", Robinhood hidden
- 17 stock/crypto cards with prices + logos; COINK/GICOR logos load after a hard refresh
- `/api/launch-status` → allowlist off; `/ops/elysium-admin.html` loads (CSP OK)
- a real launch shows up in Live trades ≤ 3 s after its block, and in the list after the indexer (≤ 50 s)
- wallet popups show "COUR" + icon (Bitget, MetaMask)

### Monitoring (each round)
- Indexer: `curl https://hyperindex-elysium-production.up.railway.app/stats` + lag vs chain head (alert > 120 s)
- Vercel: runtime errors / 5xx (`vercel logs` or dashboard) — alert on any 5xx burst
- Alchemy: Elysium request errors / rate limits (dashboard)
- On-chain: new launches + trades (indexer `/trades?limit=20`), price reader `stockUsd` for the 17 assets (admin page shows them)
- Wallet warnings: open cour.fun in Bitget / MetaMask mobile once per round until whitelisted

## 4. Emergency buttons (all via `cour.fun/ops/elysium-admin.html`, your MetaMask, simulate → send)

| Situation | Button | Effect | Undo |
|---|---|---|---|
| Something is wrong with launching (spam, bug) | **Pause all new launches** (`Factory.setLaunchesPaused(true)`) | nobody can launch; **trading continues** | Resume |
| One pair asset misbehaves (depeg, pool drained) | **Disable <asset>** (`Factory.setStock(asset,false,…)`) | no new launches on that pair | Activate |
| A price looks manipulated | **Freeze <asset> price** (`PriceReaderV4.setFrozen`) | launches + buybacks that need that price revert | Unfreeze |
| Cross-check too strict / too loose | Cross-check ON/OFF per asset | — | toggle |
| The site itself is broken | Vercel rollback (section 1) | old app back in < 1 min | promote again |

There is **no** way to pause trading or move user funds — by design. Say so publicly if asked.

## 5. Who does what

| Role | Owner | Claude |
|---|---|---|
| Approvals (go / rollback / announcements) | ✔ | — |
| Wallet actions (admin page, $COUR launch) | ✔ (never shares keys) | prepares, simulates, verifies |
| Merge / env / build / promote / monitoring / evidence | approves | ✔ |
| Whitelist forms (need your accounts/email) | ✔ | drafts (DOMAIN_WHITELIST.md) |

## Approve?
Reply with: **"Setuju go-live plan"** (+ preferred promote time if not 10:00 WIB) and whether to set up `legacy.cour.fun` (Option A — needs your DNS record).
