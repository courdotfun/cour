# Stage 2a — priority 1: fork proof of the hook mechanics (Elysium 99901)

Date: 2026-12-18 · Fork of Elysium mainnet (block ~26.65M) · prototype only: `test/proof/ProofCurveHook.sol`
(not production code) · everything below runs against the **official** Uniswap contracts on Elysium:
PoolManager `0xE2e1…23F1`, PositionManager `0x1d1C…E518`, Universal Router `0xA13f…4b45`, V4Quoter `0x379F…14f5`,
Permit2, WHYPE.

## What was proven

`forge test --match-path "test/proof/*"` with `ELY_RPC_URL` set → **3 passed, 0 failed**.

| # | Claim | Result | Where |
|---|---|---|---|
| 1 | The curve as ONE hook-owned concentrated position [P_start, P_grad] trades through the **official Universal Router** (exact-in, SETTLE_ALL/TAKE_ALL) | ✅ buys + sells, both token orderings | `test_proof_tokenIsCurrency0/1` |
| 2 | **Official V4Quoter** quote == router result, for a normal buy and for the graduating buy | ✅ exact equality | same |
| 3 | Fees as ERC-6909 claims minted to the fee sink inside `beforeSwap` / `afterSwap` | ✅ 1 % of 10 WHYPE = 0.1 WHYPE claim | same |
| 4 | **Clamp:** at launch (nothing bought) a "sell" that consumes 0 tokens would push the price below P_start for free; the hook's `afterSwap` **self-swap** puts it back exactly on P_start | ✅ price == P_start, `Clamped` emitted | step (b) |
| 5 | Selling everything back never leaves the price beyond P_start | ✅ | step (d) |
| 6 | Third-party liquidity during the curve is rejected (PositionManager mint → `beforeAddLiquidity` reverts) | ✅ | step (a) |
| 7 | **Graduation in the crossing swap, full fill (production path):** in `beforeSwap` the hook self-swaps the rest of the curve up to exactly P_grad, removes the curve position, mints the full-range LP with `PositionManager.modifyLiquiditiesWithoutUnlock` **inside the swap**, NFT owner `0x…dEaD`; the trader's remaining input then fills on the new LP in the same swap | ✅ whole input used (1,000 WHYPE), LP minted at exactly P_grad, NFT owner dEaD, only the locked LP active, sold at graduation = **79.46 %** of supply | step (e) |
| 8 | **Graduation in `afterSwap` (partial fill, fallback path):** price lands beyond P_grad in a zero-liquidity region; hook removes the curve, self-swaps back to exactly P_grad, mints the LP NFT to dEaD | ✅ both orderings | `test_proof_afterSwapGraduation_bothOrientations` |
| 9 | Pool phase after graduation: normal v4 swaps through the Universal Router, creator fee still charged | ✅ | step (f) |

Rounding dust left in the hook after graduation: 104–544 wei token, 16,179 wei WHYPE (production sweeps it: token → dEaD,
quote → platform, as v1).

## Design change forced by the proof

The first run graduated in `afterSwap` with a **partial fill** (parity with v1's refund). The graduation itself worked,
but the **official V4Quoter reverts on any partial fill** (`NotEnoughLiquidity(poolId)`, by design in BaseV4Quoter), so
a crossing trade could not be quoted by the Quoter that aggregators and wallets use. Production therefore graduates in
**`beforeSwap` with a full fill** (row 7): quotable, nothing refunded, the trader gets curve tokens + the pool remainder.
The `afterSwap` path (row 8) stays only as a defensive fallback for a rounding edge where the price reaches P_grad
without the crossing branch.

Delta accounting of the full-fill branch (all nets to zero, enforced by the PoolManager at the end of the unlock):
self-swap gives the hook `−qIn quote / +tOut token`; fee mint `−fee quote`; the returned
`BeforeSwapDelta(+(qIn+fee), −tOut)` credits `+(qIn+fee)` quote and debits `−tOut` token; curve removal `+raise` and
`take(raise)` cancel; PositionManager settles its own deltas from the hook's ERC-20 via Permit2.

## Actual gas (receipts of real transactions on an anvil fork, one action per tx)

`script/proof/ProofGas.s.sol` broadcast to a local `anvil --fork-url <elysium>` with a throwaway key (never on mainnet).
Numbers are `receipt.gasUsed` (incl. 21k base, calldata, Universal Router overhead).

| Action | token = currency0 | token = currency1 |
|---|---:|---:|
| Baseline: hookless v4 swap HYPE→USDC via Universal Router | 125,987 | |
| Launch (initialize + add curve position) | 403,197 | 379,764 |
| Buy 10 WHYPE, **first** buy of a pool (cold storage) | 194,320 | 210,919 |
| **Buy on the curve (normal)** | **160,220** | **161,192** |
| **Sell on the curve (normal)** | **152,252** | **151,825** |
| **Graduation buy** (curve fill + remove + LP NFT mint + remainder swap) | **679,189** | **665,247** |
| Buy after graduation | 147,954 | 148,476 |
| Sell after graduation | 146,396 | 146,265 |

Prototype only: production adds the anti-snipe tax math, FeeVault accounting writes (platform + creator side /
dividend accumulator), the TWAP accumulator and, for HOLDERS tokens, the per-transfer vault hook. Expected production
range (to be confirmed by the stage-2a gas report on the real contracts): normal swap ≈ 190–260k, graduation ≈ 750–850k.
At ~0.5 gwei on Elysium a graduation swap costs ≈ 0.0004 HYPE.

## Reproduce

```
# fork tests (needs an Elysium RPC in ELY_RPC_URL)
forge test --match-path "test/proof/*" -vv
# gas (local fork only)
anvil --fork-url "$ELY_RPC_URL" --port 8547 --chain-id 99901
PROOF_PK=<throwaway key funded with anvil_setBalance> \
  forge script script/proof/ProofGas.s.sol:ProofGas --rpc-url http://127.0.0.1:8547 --broadcast --slow
```
