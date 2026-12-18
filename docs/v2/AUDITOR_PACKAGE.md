# COUR — auditor package

For the external auditor. Self-contained; deeper material is linked.
**Source freeze:** commit `295ff02` (last change under `src/`). Later commits change scripts/docs only.
**Chain:** Kinetiq Elysium, chainId 99901. Solidity 0.8.26, `via_ir = true`, `evm_version = cancun`,
`optimizer_runs = 44444444`, except `src/COURHook.sol` = runs 2000 (`compilation_restrictions`, EIP-170).
Dependencies (`./bootstrap.sh`): Uniswap v4-core (pinned to v4-periphery's vendored copy), v4-periphery,
OpenZeppelin v5.1.0, Solady, forge-std.

## 1. Product in one paragraph

A permissionless token launchpad on Uniswap v4. A creator launches an ERC-20 (fixed 1,000,000,000 supply) paired
with a quote asset (WHYPE by default; other ERC-20 quotes allowed unless denylisted). From the first block the token
trades in its **own real v4 pool** (fee 0, tick spacing 60, hook `COURHook`). The bonding curve is **one concentrated
liquidity position owned by the hook**, range [P_start, P_grad] (P_grad = P_start × 1.0001^27060 ≈ ×14.97). When a buy
reaches P_grad, the hook **graduates in the same `beforeSwap`** (full fill only): it adds the raised quote plus the
token reserve as a **full-range position owned by the hook (salt `LP_SALT`), with no removal path**, and the pool
continues as a normal v4 pool. Trades pay a creator-chosen fee (1–10 %): 20 % to the platform, 80 % to the creator side
routed by an immutable mode (CREATOR / HOLDERS / BUYBACK / BUYBACK_BURN). Fees are ERC-6909 claims in `COURFeeVault`.
Swaps go through the official Universal Router / V4Quoter; there is no COUR router.

## 2. Scope

| File | Lines | Role |
|---|---|---|
| `src/COURHook.sol` | 635 | pool gating, curve position, fee + anti-snipe tax, graduation (in `beforeSwap`), locked LP, TWAP |
| `src/COURFeeVault.sol` | 345 | fee custody (ERC-6909 claims), 4 creator modes, HOLDERS dividends, buyback, claims |
| `src/COURFactory.sol` | 287 | `createToken` (token deploy, pool init via hook, optional initial buy), quote policy, launch params |
| `src/COURPriceReader.sol` | 257 | USD pricing of quote assets from v4 pools (+ cross-check pool, external source slot), used at launch only |
| `src/COURToken.sol` | 52 | fixed-supply ERC-20, HOLDERS balance hook to the vault |
| `src/libraries/*` | 296 | Constants, Errors, Events, CurveLib, LaunchTax, TickQuote |

Out of scope: `legacy/` (old contracts, not built), `test/`, `script/` (except `script/Deploy.s.sol`, worth a look:
deploy order + CREATE2 hook mining), limit orders, governance, upgradeability (there is none).

## 3. Trust model and admin surface

No proxies, no upgrade path. The hook has **no admin**. Owner = EOA `0xBfD4F1E813A0287918517e2f8F2B57884bD7c488`
(Ownable2Step). Admin powers affect **future launches or the platform's own share only**:

| Contract | Function | Effect |
|---|---|---|
| Factory | `setLaunchesPaused`, `setLaunchParams`, `setQuoteDenied`, `setQuoteCurated`, `setCustomQuoteEnabled`, `withdrawLaunchFees` | new launches only |
| FeeVault | `wire` (one-time), `setTreasury` | platform share destination |
| PriceReader | `setRoute`, `setCrossCheck`, `setFrozen`, `setExternalSource` | launch pricing only |

Claim we want challenged: **no admin call can move user tokens, fees owed to creators/holders, or the locked LP, or
change an existing token's fee, mode or curve.**

## 4. Invariants (tested — `test/invariant/COURInvariants.t.sol`, local PoolManager)

1. Locked LP liquidity never decreases; PoolManager position = recorded `lpLiquidity`; 0 before graduation, > 0 after
   (`invariant_lockedLpNeverDecreases`).
2. Nobody but the hook can add/remove liquidity on a COUR pool or touch the curve position (`outsidersNeverTouchLpOrCurve`).
3. Pools are isolated: activity in one pool never changes another's accounting (`poolIsolation`).
4. Phase is monotonic CURVE → GRADUATED, graduation happens once (`phaseMonotonic_graduateOnce`).
5. Token supply is conserved (`supplyConserved`).
6. The hook's token balance equals its recorded graduation reserve (0 after graduation), and it never holds quote
   tokens or PoolManager claims (`hookHoldsOnlyItsReserve`).
7. In the curve phase the pool price stays inside [P_start, P_grad] (`curvePriceInRange`).
8. The vault is solvent: claims owed ≤ ERC-6909 balance held, per currency (`vaultSolvent`).

Runs: default 256×32; profile `audit` 10,000 runs × depth 40 (`FOUNDRY_PROFILE=audit`), log
`docs/evidence/2026-12-18/audit-10k-dd66bee.txt` (47/47, EXIT 0; see `AUDIT.md` for the evidence correction).

## 5. Areas we consider most delicate

- **Graduation in `beforeSwap`:** the hook fills the remaining curve with the whole net input, then mints the full-range
  LP inside the same unlock; per-step rounding 0–1 wei. Check delta accounting (`BeforeSwapDelta`) and that no input
  can leave the pool half-graduated. Lead kept open: `graduation-reserve-rounding` (derived unreachable by 4 agents;
  fork test at extreme ticks still to add).
- **Fee/tax on buys** are taken on the whole input before the swap; therefore buys must use the extreme price limit
  (`PriceLimitNotSupported`), exact-output is rejected.
- **HOLDERS dividends:** one-block delayed accrual (`queued`/`queuedBlock`, `_fold` before any balance move), 512-bit
  `accPerShare` math, rounding (debts up, entitlements down), excluded addresses.
- **Buyback guard:** post-swap tick TWAP, |spot − mean| ≤ 296 ticks, size ≤ 2 % of the hook's own locked LP quote side,
  floor = min(0.40 % of raise, cap).
- **Launch pricing:** spot-based (accepted risk), fails closed when a configured route cannot price; USDC = $1.
- **Custom quote assets:** fee-on-transfer / rebasing / blocking quotes are a documented user risk
  (`creator-controlled-quote-honeypot` lead); denylist is the owner's lever for future launches.

## 6. Internal audit history

`docs/v2/AUDIT.md` (triage + owner decisions D-A..D-D) and `docs/v2/audit/internal-audit-20261218.md`
(pashov solidity-auditor, 3 passes × 12 agents: 16 findings, 20 leads). All 16 findings fixed in `295ff02`.
Accepted/known: spot launch pricing; `recipient-sandwiches-buyback` (~0.03 % of reserve per buyback);
`graduation-sync-clobber` (only a router that calls `sync` before the swap reverts); `cour-token-quote-blocked`
(deliberate); contract holders in HOLDERS mode dilute (D-D, documented).
Design: `docs/v2/DESIGN.md` (revisions block at the top overrides the body). Fork proof + gas: `docs/v2/PROOF_FORK.md`,
`docs/v2/STAGE2A.md`. Chain facts and official addresses: `docs/CHAIN_FACTS.md`.

## 7. Build, test, verify

```
./bootstrap.sh
forge build                                    # ~1.5 min (via_ir)
forge test                                     # fork tests skip without ELYSIUM_RPC_URL
ELYSIUM_RPC_URL=<archive rpc> forge test       # 44 tests: fork (Core, Graduation, Reentrancy*) + proof + invariants + unit
FOUNDRY_PROFILE=audit forge test --match-path "test/invariant/*"
```
*`test/fork/Reentrancy.t.sol` needs non-isolated mode. Under via_ir use `vm.getBlockTimestamp()` in tests.

Explorer verification: `script/verify/verify.mjs` (MIT licence, profile per contract: COURHook = `hook`/runs 2000).
`script/verify/match-bytecode.mjs` proves the submitted standard-JSON recompiles to the deployed runtime code
(local fork: 5/5 exact, `docs/evidence/2026-12-18/verify-tool.md`).
