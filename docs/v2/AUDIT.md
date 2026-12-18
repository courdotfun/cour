# Internal audit — stage 2b

Scan: pashov `solidity-auditor` 4.1, 3 passes × 12 Opus agents, scope `src/` + `script/Deploy.s.sol` at `87bc8ab`.
Full report: `docs/v2/audit/internal-audit-20261218.md` (16 findings, 20 leads; run files alongside).
Status: **all findings below fixed in `295ff02`** (owner decisions D-A..D-D taken 2026-12-18). 44/44 tests; 10k-run
invariant rerun after the fixes: `docs/evidence/2026-12-18/invariant-10k.log`.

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
