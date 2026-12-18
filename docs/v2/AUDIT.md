# Internal audit — stage 2b

Scan: pashov `solidity-auditor` 4.1, 3 passes × 12 Opus agents, scope `src/` + `script/Deploy.s.sol` at `87bc8ab`.
Full report: `docs/v2/audit/internal-audit-20261218.md` (16 findings, 20 leads; run files alongside).
Status: fixes in `295ff02`, dedicated tests in `dd66bee` (owner decisions D-A..D-D taken 2026-12-18). Frozen as tag
`audit-freeze-v2`.

**Evidence correction (2026-12-18):** the file previously cited here as the 10k rerun,
`docs/evidence/2026-12-18/invariant-10k.log`, contains only compiler lines and `EXIT 1` — no test ran. It is not
evidence. The valid audit pass is the single run below, made after all fixes and tests.

| Run | Result |
|---|---|
| `docs/evidence/2026-12-18/audit-10k-dd66bee.txt` — commit `dd66bee`, `FOUNDRY_PROFILE=audit`, `--threads 2`, all suites (unit + fork + invariant) | **47/47 passed, EXIT 0** (15:14–16:15 UTC) |
| 9 invariants (vault solvent, locked LP never decreases, pool isolation, supply conserved, …) | 10,000 runs × depth 40 = 400,000 calls each, 0 failures |
| unit fuzz (curve shape, launch tax, fee split) | 10,000 runs each |
| fork fuzz `testFuzz_tradeSequence_invariants` | **24 runs** — inline `forge-config: default.fuzz.runs = 24` since `87bc8ab` (each run is a live-RPC fork launch, ~3.7 M gas). The same properties are covered locally by the 10k invariants above |
| dev runs during fixing | `docs/evidence/2026-12-18/dev-suite-256.txt` — 47/47 at 256 runs |

## Status per finding (final, at `audit-freeze-v2`)

| # | Finding | Status | Proof |
|---|---|---|---|
| 1,3 | flash-borrowed PoolManager tokens earn HOLDERS dividends | **fixed** (D-A, one-block delay) | `test_holders_flashBorrowGetsNoDividend` |
| 7,9 | HOLDERS seller earns part of own sell fee | **fixed** (D-A) | `test_holders_sellerGetsNoShareOfOwnSellFee` |
| 5,10 | anti-snipe tax recaptured by creator / first holder | **fixed** (D-B, tax 100 % to treasury) | `test_feeAndTax_twoSegments_split_seconds1to5` |
| 2 | TWAP recorded the pre-swap tick | **fixed** (post-swap tick in `afterSwap`, mean floored toward −∞) | `test_twap_recordsPostSwapTick_exactMean` (both token orders) |
| 4,6 | floored ×1e18 prices broke the 3 % guard for 6/8-dec quotes | **fixed** (tick guard, 296 ticks) | `test_buyback_lowDecimalQuote_works` |
| 8 | buyback minimum above the 2 % cap locks the budget | **fixed** (floor = min(minBuyback, cap)) | `test_buyback_floorIsMinOfMinBuybackAndCap` |
| 12 | narrow third-party LP inflates the reserve / 2 % cap | **fixed** (hook's own `lpLiquidity` only) | `test_poolQuoteReserve_ignoresThirdPartyNarrowLiquidity` (mutant: reserve ×100) |
| 11 | fee/tax on full input of a price-limited buy that stops early | **fixed** (D-C, extreme limit only) | `test_buyWithBindingPriceLimitReverts` |
| 13 | contracts that cannot claim dilute HOLDERS dividends | **accepted** (D-D, documented in `PUBLIC_COPY.md`) | — |
| 14–16 | launch pricing fail-open; USDC via pool | **fixed** (fail closed, USDC = $1); spot-price launch risk **accepted** (documented) | `test_launch_failClosed_whenRouteCannotPrice`, `test_usdcPricedAtOneDollar` |
| — | HOLDERS rounding, overflow DoS (pre-scan) | **fixed** | `test_holders_tinyEligibleSupply_noOverflowDoS`, `invariant_vaultSolvent` |

Each test added in `dd66bee` was mutation-checked: it fails with its fix reverted. Leads below remain **accepted /
for the external auditor**, not fixed.

## Fixed before the scan (found by the invariant suite)

- HOLDERS rounding: debts round up, entitlements down (vault was 1 wei insolvent after transfers).
- HOLDERS overflow DoS: `balance × accPerShare` now 512-bit (`fullMulDiv`); a 1-wei eligible supply at a large
  fee no longer bricks transfers. Regression test `test_holders_tinyEligibleSupply_noOverflowDoS`.
  **Note for the owner: the live old FeeVault uses the plain `a*b/1e36` form — HOLDERS tokens on the old set can be
  bricked the same way. The old contracts are not touched (owner rule); this is information only.**

## Triage of the scan

| # | Finding | Verdict | Planned fix |
|---|---|---|---|
| 1,3 | Flash `take` of PoolManager-held tokens counts as eligible HOLDERS supply → trader recaptures ~80 % of own fee/tax | real, high | 🔴 D-A: HOLDERS accrual one block delayed (queue `creatorSide`, fold into `accPerShare` in a later block). Balances borrowed and returned inside one unlock then earn nothing |
| 7,9 | HOLDERS seller earns part of own sell fee (fee notified before router settles) | real | same D-A fix (the seller's tokens leave before the queued fee is folded in) |
| 5,10 | Anti-snipe tax goes through `notify` → creator / first HOLDERS holder recaptures 80 % of snipers' tax; creator can buy past the 50 % cap cheaply | real | 🔴 D-B: tax → platform only, or → burn |
| 2 | TWAP records the pre-swap tick (inherited from the old hook) → buyback guard blocked or passed at a pumped price | real, high | record the post-swap tick in `afterSwap` |
| 4,6 | `_priceX18` floors raw-unit prices → for 6/8-dec quotes the 3 % guard allows ~25 % or always reverts (buyback funds locked) | real | compare ticks (`|spot − mean| ≤ 296` ticks) |
| 8 | buyback min (0.4 % of raise) above the 2 % cap until the curve holds 20 % of the raise, or after a −96 % price | real | floor = `min(minBuyback, cap)` |
| 12 | `poolQuoteReserve` values all active liquidity as full range → narrow LP lifts the 2 % cap ~300× | real | use the hook's own `lpLiquidity` |
| 11 | buy fee/tax charged on the full input; a price-limited swap that stops early overpays | real (needs a custom limit) | 🔴 D-C: reject buys whose `sqrtPriceLimitX96` is not the extreme value (official Universal Router / V4Quoter already use the extreme) |
| 13 | contracts that cannot call `claimHolder` (v2/v3 pairs, bridges) earn HOLDERS dividends that stay locked | real (dilution) | 🔴 D-D: options below |
| 14–16 | launch price from spot; a failing guard silently makes WHYPE "unpriced" so the creator picks the start MC | real (accepted spot risk + new fail-open) | fail closed: a quote with a configured route that cannot be priced → revert; USDC priced at $1 directly |

Leads kept for the auditor package (not fixed unless noted): `graduation-reserve-rounding` (4 agents derived it
unreachable; add a fork test at extreme ticks), `graduation-sync-clobber` (only a sync-before-swap router reverts),
`recipient-sandwiches-buyback` (~0.03 % of reserve per buyback), `creator-controlled-quote-honeypot` (custom quotes
are a documented user risk), `cour-token-quote-blocked` (deliberate), others in the report.

## Owner decisions (taken 2026-12-18, implemented in `295ff02`)

- **D-A ✅ HOLDERS accrual one block delayed:** the creator side of block N is queued and folded into `accPerShare`
  in a later block, before any balance moves. Tests: flash borrow from the PoolManager earns nothing; a seller earns
  nothing from their own sell fee; overflow regression.
- **D-B ✅ anti-snipe tax 100 % to the platform treasury** (`creditPlatform`); only the creator fee is split 20/80.
  Public docs must say this plainly — copy staged in `docs/v2/PUBLIC_COPY.md`.
- **D-C ✅ buys must use the extreme price limit** (`PriceLimitNotSupported` otherwise). Integration kit copy staged in
  `docs/v2/PUBLIC_COPY.md`.
- **D-D ✅ accept and document:** contracts that cannot call `claimHolder` dilute HOLDERS dividends (their share stays
  in the vault). HOLDERS docs copy staged in `docs/v2/PUBLIC_COPY.md`.

## Old (live) set — read-only check, 2026-12-18

- `TokenLaunched` logs of the old Factory `0x6F0B…ee10` (explorer API, all blocks) = **12 tokens, all mode 0 CREATOR,
  no HOLDERS token**; each cross-checked with `FeeVault(0x4f07…BB7D).modeOf(token) = 0`. The old FeeVault HOLDERS
  issues therefore affect no existing token, only future HOLDERS launches on the old set.
- `launchesPaused() = false` at block 27,204,166 → the owner closes it with the "Close old launches" button in
  `script/owner/admin.html` (`setLaunchesPaused(true)`, nothing else on the old contracts).
- **Closed by the owner:** tx `0xf1746ed02dcccabb7c8cdfd480c09bd9e2ebe18e6c6842fe0d49065fc97cbc2e`, block 27,241,767
  (2026-12-18 15:30 UTC), status success; `launchesPaused() = true` re-read at block 27,242,433 on two RPCs.
