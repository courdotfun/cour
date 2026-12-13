# Protocol revenue — how COUR earns, where it sits, how it is claimed

Elysium final set (`deployments/99901.json`). Treasury = owner EOA `0xBfD4F1E813A0287918517e2f8F2B57884bD7c488`
(`FeeVault.treasury()`, read 12 Dec 2026). Every statement below cites the source line.

## 1. The flow (answer: fees **accumulate in FeeVault**, then are claimed to the treasury)

```
trade (curve before graduation, Uniswap v4 hook after) ──fee + anti-snipe tax──► FeeVault.notify(token, amount)
                                                                                     │
                                         20 % → platformOwed[pairAsset]  (protocol)  │  80 % → creator side by mode
                                                                                     │     CREATOR      → creatorOwed[token] (feeRecipient claims)
                                                                                     │     HOLDERS      → per-holder dividends
                                                                                     │     BUYBACK(_BURN)→ buyback budget
FeeVault.claimPlatform(pairAsset) ──► whole platformOwed[pairAsset] → treasury (anyone may call; money always goes to the treasury)
```

| Question | Answer | Source |
|---|---|---|
| Direct to treasury or held? | **Held** in FeeVault, per pair asset (`platformOwed[stock]`), until `claimPlatform(stock)` | `COURFeeVault.sol:125-127` (accrual), `:219-225` (claim) |
| Protocol share | **20 %** of every fee (floor), creator side 80 % (remainder) | `Constants.PLATFORM_SHARE_BPS = 2000`, `CREATOR_SHARE_BPS = 8000`; `COURFeeVault.sol:125` |
| In which asset? | The token's **pair asset** (WHYPE, KNTQ, EQNVDA, …) — never the COUR token | `notify` amounts are pair-asset units; `platformOwed` is keyed by stock |
| Fee before graduation | creator fee (1–10 %, fixed at launch) on every curve buy (on the pair amount in) and sell (on the pair amount out), **including the creator's launch buy** | `COURCurve.sol:113` (`fee = gross × feeBps`), COINK launch buy paid 0.0003 WHYPE fee (below) |
| Fee after graduation | the **same** creator fee, charged by the COUR hook on every Uniswap v4 swap (buy: from input, sell: from output); pool LP fee is 0, so this is the only fee | `COURHook.sol` beforeSwap/afterSwap (`fee = amount × feeBps`), `Constants.POOL_LP_FEE = 0` |
| Anti-snipe tax | 99 % falling to 0 over the first **5 s** after launch (not on the creator's atomic launch buy). The tax is **added to the fee** and split the same way: 20 % protocol, 80 % creator side | `Constants.LAUNCH_TAX_WINDOW = 5`, `LAUNCH_TAX_START_BPS = 9900`; `COURCurve.sol:143-146` (`feeTotal = fee + tax` → notify); hook: `fee += LaunchTax.taxOn(…)` |
| Graduation leftovers | pair-asset dust left after seeding the v4 pool is credited to the protocol | `GraduationImpl.sol:116` (`creditPlatform`) |
| Buybacks | the FeeVault's own buybacks pay no fee and no tax | `COURCurve.sol:84`, hook `sender == feeVault` |
| Launch fee | 0 | `Constants.LAUNCH_FEE = 0` |

## 2. Proof from the real trades (COINK, GICOR — Elysium mainnet)

`CurveTrade` events (fee, tax fields) summed per token vs `FeeVault.platformOwed` and the creator claims:

| Token | Trades | Fees paid (pair) | Tax | 20 % expected | `platformOwed` on-chain | 80 % creator claim (tx) |
|---|---|---|---|---|---|---|
| COINK (WHYPE, 3 %) | buy 0.01 · buy 0.01 · sell 0.0194 | 0.0003 + 0.0003 + 0.000582 = **0.001182 WHYPE** | 0 | 0.0002364 | **0.0002364 WHYPE** ✅ | 0.0009456 WHYPE (`0xf560c849…bd31`) ✅ |
| GICOR (KNTQ, 5 %) | buy 10.329 · buy 11.876 · sell 21.095 | 0.51646 + 0.59382 + 1.05476 = **2.165031 KNTQ** | 0 | 0.4330062 | **0.4330063 KNTQ** ✅ | 1.7320250 KNTQ (`0x46e3e33a…1636`) ✅ |

Nothing has been claimed to the treasury yet. Claim: **cour.fun/ops/elysium-admin.html → "Protocol fees" → Claim <amount> <asset> to treasury** (lists every pair asset with a balance; simulate → send).

## 3. Revenue simulation (protocol share only, per day)

Protocol revenue = volume × creator fee × 20 %. (Volume = buy + sell value through curves and graduated pools.)

| Daily volume | fee 1 % | fee 3 % | fee 5 % | fee 10 % |
|---|---|---|---|---|
| $10,000 | $20 | $60 | $100 | $200 |
| $50,000 | $100 | $300 | $500 | $1,000 |
| $250,000 | $500 | $1,500 | $2,500 | $5,000 |
| $1,000,000 | $2,000 | $6,000 | $10,000 | $20,000 |

**$COUR itself** (owner decision 12 Dec: fee 3 %, mode CREATOR, fee recipient = treasury) → **100 % of its fees** reach the treasury: 3 % of $COUR volume (e.g. $50K/day → $1,500/day: $1,200 via `FeeVault.claim($COUR)` + $300 via `claimPlatform(WHYPE)`).

Anti-snipe revenue is opportunistic (only buys in the first 5 s) and not included.
Figures are in pair-asset value at the time of the trade; WHYPE/KNTQ/stock prices move.

## 4. Operations
- Claim cadence: weekly, or when an asset's `platformOwed` > $100 (gas is cents).
- `claimPlatform` is permissionless by design: a third party can only push the money **to the treasury**; it cannot redirect it.
- Changing the treasury: `FeeVault.setTreasury(addr)` (owner only) — use only with an announcement.
- Accounting: `Events.PlatformClaimed(stock, treasury, amount)` per claim; `Events.FeeTaken` per hook fee; `CurveTrade` (fee, tax) per curve trade.
