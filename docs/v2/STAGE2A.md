# Stage 2a — production contracts, tests, gas (internal)

Date: 2026-12-18 · branch `v8-port` · nothing deployed to mainnet · old contracts untouched.

## Contracts (`src/`, old set archived in `legacy/v1/`, outside the build; tag `elysium-v1` unchanged)

| Contract | Runtime size | Role |
|---|---:|---|
| `COURHook` | 23,032 B (optimizer runs 2000 for this file only, EIP-170) | curve position, fees + anti-snipe tax (ERC-6909 to the vault), clamp, TWAP, graduation in `beforeSwap` |
| `COURFactory` | 22,610 B | quote checks, curve params (USD-anchored or quote units), launch, initial buy |
| `COURFeeVault` | 12,456 B | 20/80 split, 4 modes, HOLDERS dividends, claims, guarded buyback (both phases) |
| `COURPriceReader` | 11,613 B | v4-spot USD routes (ported), `tryUsd` never reverts |
| `COURToken` | 5,123 B | fixed-supply ERC-20 + Permit, HOLDERS notify |

Libraries: `CurveLib` (start MC → ticks on the 60 grid, curve = S·√Q/(1+√Q)), `LaunchTax` (unchanged from the audited
set), `TickQuote`, `Constants`, `Errors`, `Events`. Deploy: `script/Deploy.s.sol` (hook salt mined, factory address
predicted by nonce, wiring, WHYPE route) — run only on a local fork so far.

## Design changes found by the fork tests (all re-proven on the fork)

1. **One graduation path, `beforeSwap`, full fill** (owner decision). Near P_grad (net input ≥ one-step estimate − 64 wei)
   the hook fills its own curve with the whole net input, limit P_grad. The PoolManager rounds each swap step up, so the
   real cost can exceed the one-step estimate (measured: 0–1 wei); either P_grad is reached (graduate, rest swaps on the
   new LP) or all input fills the curve without graduating. `afterSwap` refuses a curve price at P_grad
   (`GraduationMismatch`) — no second path. The afterSwap prototype stays in `test/proof/` only.
2. **Locked LP = full-range position owned by `COURHook` (D4 fallback, triggered by a failing fork test).** Minting the
   LP NFT through PositionManager inside the swap needs the quote as ERC-20, but the trader pays the PoolManager only
   AFTER the swap; for a quote asset used only by COUR pools the PoolManager does not hold it yet
   (`ERC20InsufficientBalance`, custom-quote test). PositionManager cannot settle with ERC-6909 claims ("not supported in
   the position manager"). The hook now adds the LP itself: the raise nets inside the PoolManager (no ERC-20 moves, works
   for every quote), reserve tokens are paid from the hook. Locked because v4 positions can only be modified by their owner
   and the hook has no code path that removes it. Verifiable on-chain: `StateView.getPositionInfo(poolId, hook,
   -887220, 887220, LP_SALT)`. Event `Graduated(token, poolId, tokenLiquidity, quoteLiquidity, liquidity)`.
   Side effect: graduation is ~30 % cheaper and no quote code ever runs during graduation.
3. **Fixes from the tests:** graduation amounts are delta-based, never `balanceOf` (a COUR token used as another pool's
   quote could otherwise be swept in) and COUR tokens are refused as quotes; vault `notify` fails closed for unknown
   tokens; `pendingHolder`/`claimHolder` return 0 for excluded addresses (hook, PoolManager, …); a HOLDERS-mode
   over-spend now reverts with the standard `ERC20InsufficientBalance` instead of a panic.

## Tests — `forge test` with `ELY_RPC_URL` (Elysium fork, official PoolManager / Universal Router / V4Quoter)

22 tests (+ 3 proof tests) — see the latest run in the commit message.

- `test/fork/Graduation.t.sol` (required list): quote parity V4Quoter == Universal Router for crossing buys, both
  token orderings, 6 sizes (smallest graduating input, +1 wei, +0.1 %, ×1.5, ×3, ×20); fee + anti-snipe tax over both
  segments at seconds 1–5 with exact 20/80 split (creator side exact, platform = floor 20 % + graduation dust); first
  second reverts; graduates exactly once, remainder fills the new LP, no balances/claims left in the hook; exact stop at
  P_grad (price == P_grad, zero remainder), +1 wei, 1 wei short (no graduation); sell right after graduation in the same
  block.
- `test/fork/Reentrancy.t.sol`: callback quote — graduation works and no quote transfer touches the hook (no untrusted
  code during graduation); with the lock engaged (test harness) swap, add-liquidity and donate are all refused.
  Note: needs non-isolated mode (transient storage); it cannot pass under `--isolate`/`--gas-report`.
- `test/fork/Core.t.sol`: USD-priced launch (start MC within $3,999–4,001, curve 79.46 %), unpriced 6/18-dec quotes,
  quote rules (decimals 5/19, no code, fee-on-transfer, denylist, curated-only switch, COUR token, priced override,
  precision floor, paused), fee/mode bounds, initial buy (fee yes / tax no / ≤ 50 % / no graduation), curve-phase
  protections (no LP, no donate, no exact-out, no foreign pool init; LP allowed after), clamp, CREATOR + platform
  claims, HOLDERS dividends (excluded addresses, self-transfer), BUYBACK + BUYBACK_BURN guards in both phases, real
  quotes KNTQ (18), EQNVDA (8), USDC (6) through graduation, fuzz (24 runs × 12 random trades: curve price in range,
  supply conserved, owed ≤ claims).

## Actual gas — receipts of real transactions (local anvil fork of Elysium, one action per tx)

`script/local/GasReceipts.s.sol`, `--skip-simulation --slow`, 6-second blocks. Includes 21k base, calldata and the
official Universal Router.

| Action | CREATOR mode | HOLDERS mode |
|---|---:|---:|
| Launch (token + pool + curve position + registration) | 1,747,285 | 1,749,555 |
| Launch with initial buy | 1,900,423 | |
| Buy on the curve, first buy of a pool | 223,461 | 255,999 |
| **Buy on the curve** | **189,289** | **262,298** |
| **Sell on the curve** | **181,886** | **203,602** |
| Token transfer | 51,225 | 95,470 |
| **Graduation buy (1,000 WHYPE)** | **473,922** | **501,975** |
| Buy after graduation | 182,819 | 204,528 |
| Sell after graduation | 180,223 | 201,939 |
| Claim (creator / holder) | 70,578 | 83,683 |
| Claim platform | 68,917 | |
| Deploy: FeeVault / PriceReader / Hook / Factory | 2,216,087 / 2,135,702 / 4,619,513 / 4,199,892 | |

Reference: a hookless v4 swap through the same router = 125,987. At ~0.5 gwei: buy ≈ 0.0001 HYPE, graduation
≈ 0.00024 HYPE, launch ≈ 0.0009 HYPE, full deploy ≈ 0.007 HYPE.

## Explorer (Kinetiq Elysium explorer = Blockscout software) — read-only findings

- Since ~2026-12-18 the site and `/explorer/api/v2/*` sit behind a Vercel Security Checkpoint (429 for scripts); the
  Etherscan-style `/explorer/api?module=…` still answers.
- Old verified COUR contracts show `LicenseType: "None"` although the sources carry `SPDX-License-Identifier: MIT`:
  the licence is a request parameter (`licenseType`, MIT = `3` / `"mit"`), not parsed from SPDX, and
  `forge verify-contract` does not send it. Plan: verify via `module=contract&action=verifysourcecode` with the standard
  JSON input (`forge verify-contract --show-standard-json-input`) and `licenseType=3`.
- Same-bytecode tokens are NOT verified automatically here: other tokens of the old factory are unverified
  (`SimilarMatch` empty). Blockscout's bytecode-database auto-match is an operator setting of the instance. Plan:
  verify every new token automatically from our backend (same sources, constructor args from `TokenLaunched`).
- Token logo/info: Blockscout "My account → Verified addresses" (sign a message as the contract owner/creator) → token
  info. Badges/labels: "Public tags" request, reviewed by the instance admin, per address (no per-factory rule
  documented). The "Launchpad" badge mechanism on this instance is unconfirmed (browser check pending).
