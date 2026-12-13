# Risks & Known Limitations

## Centralization / admin
Admin is `Ownable2Step`, `owner()` = **Safe 2-of-3 `0xDca6…7fA2`** directly (final; see "No Timelock" below). Admin powers are limited to **future** launches and cannot touch existing tokens:
- `setStock` (allowlist + reference pool), `setLaunchParams` (start/grad mcap, min ref liq, launch fee), `setLaunchesPaused`, `setTreasury`/`setMinBuybackUsd` (vault), PriceReader config.
- Admin **cannot**: change an existing token's fee/mode/recipient, move curve/pool/vault balances owed to others, pause trading or claims, or remove graduated liquidity. Proven by `test/unit/Admin.t.sol::test_admin_cannot_change_existing_token` and invariant `invariant_*`.

### No 48h Timelock — accepted risk (go-live decision, 2026-12-03)
- **Decision:** the planned 48h `TimelockController` (`04_HandOver.s.sol`) is **NOT installed.** The
  Safe 2-of-3 is the **direct, permanent** owner of Factory/PriceReader/FeeVault/Router. See
  `docs/DECISIONS.md` & `docs/HANDOVER.md` (2026-12-03).
- **Accepted risk:** owner actions have **no enforced public delay** — a 2-of-3 Safe signature takes
  effect immediately. There is therefore no on-chain window for users to react before an owner op
  (e.g. `setLaunchParams`, `setStock`, allowlist/pause toggles) lands.
- **Why accepted:** (1) the owner is already a 2-of-3 multisig — no single-key compromise; (2) admin
  scope is provably confined to **future** launches and platform config — it cannot touch existing
  tokens' fee/mode/recipient/balances/trading or graduated LP (row above, `Admin.t.sol`, invariants);
  (3) a 48h delay would *slow* emergency response (pause/allowlist) during the critical first weeks
  live, which is the opposite of what launch safety needs.
- **Reversible:** a Timelock can be added later with a single Safe tx transferring `owner()` to a
  deployed `TimelockController` if a public-delay guarantee becomes desired.

## Stock token behaviour
- **Pause**: a paused stock makes only the affected transfer/claim revert; `notify` accrual never moves stock, so accounting cannot corrupt. Claims can be retried after unpause.
- **Decimals**: read via `decimals()`, never assumed; tested 6/8/18. The `1e18` precision factor in `CurveMath` keeps `p0 > 0` for all tested decimals/prices.
- **ERC-8056 splits**: raw balances never rebase; all accounting is in raw units. `uiMultiplier` is surfaced for display only.
- **US persons**: stock tokens are not available to US persons. Not a contract concern, but **the deployer must enforce geo-restriction at the frontend/legal layer.**

## Sandwich / MEV
- Graduation happens in the same tx as the triggering buy (atomic) and the leftover-tokens-value == raised-stock identity makes the pool open balanced, reducing graduation sandwich surface. Users still pass `minTokensOut`/`deadline`.
- Buyback: TWAP deviation guard (3% from the hook's ~5-min accumulator) + 2%-of-reserve cap + `minTokensOut`.

## Oracle
- Prices come only from Uniswap v3 TWAPs (1800s) on Robinhood Chain. **No third-party oracles.** A stock whose reference pool lacks observation history reverts `TwapNotReady`; `bumpCardinality` must be called ahead of launches.
- `refLiquidityUsd` is a 2×(quote reserve) proxy, not an exact TVL; it gates only the thin-pool floor. The
  reserve is the pool's **in-range (virtual) reserve** from active `liquidity`+`slot0`, not raw `balanceOf`, so
  a donation into the pool cannot inflate it (L-3 hardening).
- The hook TWAP accumulator uses a rolling two-anchor scheme giving a window in ~[300s, 600s]; it is a deviation **guard**, not a high-fidelity oracle. Approximate by design.

## Buyback post-graduation reserve cap
- The 2%-of-reserve cap post-graduation computes the full-range stock reserve from `getLiquidity` + `sqrtPrice` via `SqrtPriceMath`. This is best-effort; extreme price states could make it approximate. The deviation + `minTokensOut` guards remain the primary protection.

## `buyWithETH`
- Routes a configurable v3 multi-hop (WETH→USDG→stock) via SwapRouter02 `exactInput`, using an admin-set encoded path per stock (real pool fee tiers; direct WETH→stock fallback). If no path is configured for a stock it reverts `PathNotConfigured`; use `buy()` with the stock directly. Convenience only; core logic does not depend on it or on the Universal Router.

## Exact-output swaps
- Rejected (`ExactOutputNotSupported`) in Phase 1. Enabling the stretch goal requires implementing and fully testing exact-output fee handling in both directions.

## Decimal/price extremes
- `CurveMath.k = vS0 * vT0` is a single `uint256`. For realistic launch params (start $4k, stock $1–$5000, decimals 6–18) it stays far below 2^256 (see AUDIT_SCOPE). Pathological admin params combined with extreme prices could overflow; `setLaunchParams` should stay within sane bounds.

## Security review status — INTERNAL review only, NO independent third-party audit
- **Internal review completed by the COUR team (2026-11-11).** This is an *internal*
  code review, **NOT an independent third-party audit.** It does not carry the
  assurance of an external firm. An **independent audit is still recommended** before
  the allowlist is opened to the public or the contracts hold meaningful value.
- The contracts remain **live on Robinhood Chain mainnet without an independent
  audit** (closed test phase). Accepted for the controlled test, mitigated by: the
  launch **allowlist stays ENABLED** (only the deployer can create tokens),
  production launch params restored (4000/60000), and ownership held by the
  Safe 2-of-3 (direct owner, no Timelock — go-live decision 2026-12-03). An independent
  audit is still recommended before opening the allowlist. See `docs/AUDIT_SCOPE.md`, `docs/GO_LIVE.md`.
- **Key custody (updated 2026-11-16):** the deployer key is **backed up to a hardware
  wallet** and the hot `.env` copy (`DEPLOYER_PK`) has been **removed** — admin flows only
  through the Safe 2-of-3 (see `docs/HANDOVER.md`).

## Environment / verified on-chain (2026-10-29)
- Chain addresses, NVDA metadata, NVDA/USDG TWAP (~$214), WETH/USDG pool, and PositionManager ABI **verified on mainnet** (`test/fork/*`, `docs/CHAIN_FACTS.md`).
- **Cancun/transient storage confirmed** via the live v4 PoolManager (it cannot function without TSTORE).
- Graduation against the **real** mainnet PositionManager proven on a fork (`ForkIntegration.t.sol`: `ownerOf(positionId)==DEAD`).

## R-ELY-1 — Elysium launch price from the v4 spot (ACCEPTED by the owner, 2026-12-12)
**What:** `COURPriceReaderV4` uses the live spot of the pair asset's v4 pool. Anyone can move that spot
inside the launch transaction (big swap / flash loan, swap back after).
**Effect:** only that launch's curve is sized from the moved price → its start and graduation targets
in real USD differ by the same factor (e.g. +69% price → graduation at ~$35K real instead of $60K).
Existing tokens, trades, graduations and user funds are not affected; buyback minimum may be met
with a smaller real notional.
**Measured (Elysium fork, docs/evidence/2026-12-12/elysium-v4-fork-test.log):**
- KNTQ (deep, cross-checked): 100 HYPE (~$5.9K) → +0.63%; ≥ 500 HYPE → launch refused (> 3%).
- Thin EQ pairs without a second pool (8 pairs, $6.5K–$10.7K depth): ~$100 → +6%, ~$1,000 → +69%,
  ~$5,000 → +520% (x·y model on measured depth).
**Mitigations:** 3% cross-check where a second ≥ $5K pool exists (WHYPE, KNTQ, wNVDAx, wQQQx);
owner can freeze any pair instantly (admin.html); replace with the HyperCore adapter when live.
**Owner:** accepted, documented in DECISIONS.md.
