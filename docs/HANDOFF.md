# COUR — session handoff (Elysium-first plan, E1–E9)

Written 2026-12-12 ~02:40 WIB because the account hit its **weekly usage limit** (resets
**14 Dec 2026 10:00 Asia/Bangkok**). The previous handoff is `docs/HANDOFF-2026-12-10.md`.
Read `CLAUDE.md`, `docs/DECISIONS.md` (E1–E9 at the bottom), `docs/PRICE_READER_V4.md`.
Branch: **v8-port**. Owner's full brief = the "LIVE ELYSIUM DULU" prompt (sections A–G).

## 🔴 Needs the owner
1. **MetaMask owner address** — the brief still had the placeholder `<ALAMAT_METAMASK_KAMU>`.
   Needed only at handover (after the final set is deployed).
2. **`minRefLiqUsd`** — $50K blocks 8 EQ stocks (depth $6.5K–$10.7K). "All pairs day one" ⇒
   set **$5,000** (deploy env `MIN_REF_LIQ_USD=5000`). Owner confirms.
3. **Keeper wallet funding** — new key (to generate), **5 HYPE** (~1–2 weeks at 120 s cadence).
4. **Montra screenshot** — was not attached; Explore/Live-trades layout waits for it.
5. **HyperSync**: free tier is far too slow for 99901 history (a paged query crawled for 40 min);
   **Starter (~$70/mo)** recommended for the indexer + Live trades.

## 0000. UPDATE 2026-12-11 14:05 UTC — HyperIndex 24h gate PASSED
- 4663 stable 24h: p50 9 s / p99 18 s / max 20 s, 0 samples > 60 s, coverage 100%.
- Old Ponder deployment removed (service + schema `cour13` kept for rollback); monitor lag
  stopgap removed + monitor redeployed healthy. Details: docs/INDEXER_LAG.md top.
- v8 port work is on branch `v8-port` (docs/V8_PORT_MAP.md); production cour.fun unchanged.

## 000. UPDATE 2026-12-11 — trading live, parity closed, Elysium researched
**Rules (unchanged):** no domain moves, no mainnet Safe txs without the user. **Upgrade HyperSync to
Starter BEFORE activating Elysium or any 2nd chain** — the Free quota (15k units/60 s, 1k/query ≈ 15
q/min) is shared by every chain and tool using `ENVIO_API_TOKEN`; Robinhood alone uses ~7.6 q/min.

## Done (this session, all on v8-port, pushed unless noted)
- Phone fixes live on preview.cour.fun: decimal comma, % from real balance, copy fallback,
  explorer links (`app/public/v8/ux.js`); WebKit/Bitget E2E 18/18; Chrome 12/12.
- SSO Standard Protection on; public override only preview.cour.fun + v8-port alias.
- SIWE anti-replay (`app.used_nonces`, migration 0002 applied, live check 401 `nonce_used`).
- Evidence of the owner's phone txs: `docs/evidence/2026-12-11/`, `2026-12-12/`.
- First Elysium set (v1 reader) deployed + verified (factory `0x597e…8383`) — **superseded**:
  the Factory's reader is immutable, v4 pricing needs a new set. Nothing launched on it; owner =
  deployer `0x7902…8eD4` (0.990 HYPE left, key `ELYSIUM_DEPLOYER_PK` still in `.env`).
- **PriceReader v4** (`src/elysium/COURPriceReaderV4.sol`): keeper-recorded TWAP over v4 spot
  ticks, clamp/stale/deviation/depth/freeze guards, same interface; frozen contracts untouched.
  - unit+fuzz 11/11 (`test/elysium/PriceReaderV4.t.sol`)
  - Elysium fork 3/3 (`test/fork/ElysiumV4Fork.t.sol`, `ELY_RPC_URL=https://rpc.elysium.kinetiq.xyz`):
    all 17 pairs launch/buy/sell; graduation WHYPE (18 dp) + EQNVDA (8 dp); pump → `PriceDeviation`
  - Slither triaged (13 expected-pattern results)
- Pair research: 16 assets + WHYPE, official addresses, deepest pools →
  `script/config/elysium-pairs.json` (generator `app/scripts/ely-depth.mjs`).
- Deploy script for the final set: `script/elysium/DeployElysiumV4.s.sol` (routes + guards +
  setStock for all pairs + launch params; `KEEPER`, `MIN_REF_LIQ_USD` env).

## Not done / next, in order
1. **Internal audit of PriceReader v4** — the 12-agent pass died on the quota (report:
   `docs/evidence/2026-12-12/audit-price-reader-v4-attempt.md` says "reviewed nothing").
   Re-run `/solidity-auditor src/elysium/COURPriceReaderV4.sol script/elysium/DeployElysiumV4.s.sol`
   after the reset; fix High/Medium.
2. Generate keeper key → owner funds → **deploy final set** (dry-run first):
   `COUR_DEPLOY_CONFIG=script/config/elysium.json DEPLOYER_PK=$ELYSIUM_DEPLOYER_PK TREASURY=0x7902…8eD4 KEEPER=0x… MIN_REF_LIQ_USD=5000 forge script script/elysium/DeployElysiumV4.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast --slow`
   then `bash deployments/verify-99901.sh` (blockscout verifier; adapt: reader is
   `src/elysium/COURPriceReaderV4.sol:COURPriceReaderV4`, ctor `(owner, poolManager, usdc, whype)`),
   pause the superseded set (`setLaunchesPaused(true)` on `0x597e…8383`), tag `elysium-v1`.
3. Keeper service in `monitor/` (new `src/priceKeeper.ts`: every 120 s `recordMany(assets)` if any
   `due`; alert on failure / balance < 1 HYPE / staleness). Pattern: `src/stockSnapshot.ts`, alerts
   `src/telegram.ts`.
4. Handover: `script/elysium/handover.sh` (update for the new set's addresses; also transfer the
   reader's ownership), owner accepts in `accept.html`, sweep HYPE, delete key from `.env`.
5. App Elysium mode (C), Explore/Live trades/Stocks/Create pair chips (D), wrap HYPE↔WHYPE,
   buy path: v4 swap HYPE→asset then `router.buy` (the frozen router's `buyWithETH` is v3-only),
   $COUR badge (E), docs rewrite (F), HyperIndex 99901 (G21), claim wiring (E9 — v9's claim
   button is still a **demo** that sends no tx), prod switch plan (G23).

## Gotchas learned
- via_ir caches `block.timestamp` across `vm.warp` in loops → use an explicit clock variable.
- `forge test --gas-report` breaks the deploy script's nonce prediction inside a test (run without).
- Elysium explorer API rate-limits (429); `eth_getLogs` full-range on the public RPC works and is
  fast — prefer it over HyperSync free tier for one-off discovery.
- EQX tokens are **8 decimals**; most EQ liquidity is in dynamic-fee USDC pools with per-pool hooks.
