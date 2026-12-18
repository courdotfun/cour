# 🔐 Security Review — cour

---

## Scope

|  |  |
| --- | --- |
| **Mode** | filename |
| **Files reviewed** | `script/Deploy.s.sol` · `src/COURFactory.sol` · `src/COURFeeVault.sol`<br>`src/COURHook.sol` · `src/COURPriceReader.sol` · `src/COURToken.sol`<br>`src/libraries/Constants.sol` · `src/libraries/CurveLib.sol` · `src/libraries/Errors.sol`<br>`src/libraries/Events.sol` · `src/libraries/LaunchTax.sol` · `src/libraries/TickQuote.sol`<br>`src/types/CreatorMode.sol` |
| **Confidence threshold (1-100)** | 75 |
| **Passes** | 3 |
| **Memory** | 0 records before this scan · 36 after · `87bc8ab` |

---

## Findings

[92] **1. A flash loan of pool tokens takes the HOLDERS fee share**

`COURFeeVault.notify` · Confidence: 92 · seen in 3/3 runs · NEW

**Description**
A sniper takes the unsold curve tokens from the PoolManager inside one unlock, so `notify` returns up to 80 % of the sniper's own fee and tax.

**Fix**

```diff
+    // credit a swap's dividend to holders as of the previous block (snapshot eligibleSupply and balances),
+    // or exclude balances that change and return inside one PoolManager unlock
```

---

[90] **2. The TWAP stores the tick from before each swap**

`COURHook._updateObs` · Confidence: 90 · seen in 3/3 runs · NEW

**Description**
The hook records the tick from before the swap and never after it, so the buyback check compares spot with a price that is one swap behind.

**Fix**

```diff
 function afterSwap(...) {
+    _updateObs(id); // or store the post-swap slot0 tick as o.lastTick
```

---

[88] **3. A borrowed balance counts as eligible HOLDERS supply**

`COURFeeVault.beforeBalanceChange` · Confidence: 88 · seen in 1/3 runs · NEW

**Description**
`beforeBalanceChange` adds tokens that a trader takes from the PoolManager to `eligibleSupply`, so the trader gets dividends on a balance that the trader returns in the same unlock.

**Fix**

```diff
-        else if (!fe && te) t.eligibleSupply += amount;
+        // balances that arrive from the PoolManager inside an open unlock earn only after settlement / next block
+        else if (!fe && te && !_fromOpenUnlock(from)) t.eligibleSupply += amount;
```

---

[88] **4. The raw-unit price rounds to zero for low-decimal quotes**

`COURHook._priceX18` · Confidence: 88 · seen in 2/3 runs · NEW

**Description**
For an 8-decimal quote at a high price, `_priceX18` returns 0, so every buyback reverts and the buyback fees stay in the vault.

**Fix**

```diff
-        (uint256 spotX18, uint256 twapX18) = ICOURHook(hook).priceInfo(token);
+        // compare the spot tick with _meanTick against a 3 % band (about 296 ticks)
```

---

[88] **5. The creator gets back 80 % of the anti-snipe tax**

`COURHook.beforeSwap` · Confidence: 88 · seen in 3/3 runs · NEW

**Description**
The hook sends the launch tax through `notify`, so the creator buys past the 50 % cap in the tax window and gets 80 % of every sniper tax.

**Fix**

```diff
-            _collect(s.token, _quote(key, s), charge);
+            _collect(s.token, _quote(key, s), fee);
+            // tax: mint to the vault and creditPlatform only
```

---

[88] **6. The buyback price check floors prices to small integers**

`COURHook.priceInfo` · Confidence: 88 · seen in 2/3 runs · NEW

**Description**
For a USDC token, `priceInfo` floors both prices to integers near 4, so the 3 % check accepts a 25 % move and rejects some 1 % moves.

**Fix**

```diff
+    // return ticks (or sqrtPriceX96) and compare |spotTick - meanTick| <= 296
```

---

[85] **7. The vault pays a seller on tokens that are already sold**

`COURFeeVault.beforeBalanceChange` · Confidence: 85 · seen in 2/3 runs · NEW

**Description**
`beforeBalanceChange` settles the seller with the old balance after the sell fee raised `accPerShare`, so a large seller gets back most of the own fee.

**Fix**

```diff
+    // HOLDERS: put the sell fee in a pending bucket that is distributed after the seller balance moves
```

---

[85] **8. The buyback minimum can be above the 2 % cap**

`COURFeeVault.executeBuyback` · Confidence: 85 · seen in 2/3 runs · NEW

**Description**
The minimum comes from the full raise and the cap from the current reserve, so no buyback can run until the curve holds 20 % of the raise.

**Fix**

```diff
+        uint256 cap = (reserve * Constants.BUYBACK_MAX_POOL_BPS) / Constants.BPS;
+        uint256 floor_ = t.minBuyback < cap ? t.minBuyback : cap;
```

---

[85] **9. A HOLDERS seller earns a share of the own sell fee**

`COURFeeVault.notify` · Confidence: 85 · seen in 3/3 runs · NEW

**Description**
`notify` raises `accPerShare` while the seller still holds the sold tokens, so a seller with half the supply pays 60 % of the fee, not 100 %.

**Fix**

```diff
+    // sells: add the fee to a pending accumulator applied on the next beforeSwap
```

---

[82] **10. The first HOLDERS buyer collects the tax of later snipers**

`COURFeeVault.notify` · Confidence: 82 · seen in 2/3 runs · NEW

**Description**
The creator, as the only eligible holder after the initial buy, gets 80 % of the sniper tax, because `notify` divides it over that one balance.

**Fix**

```diff
+    // keep the launch tax out of notify: credit it to the platform
```

---

[82] **11. A buyer pays fee and tax on input that the pool never swaps**

`COURHook.beforeSwap` · Confidence: 82 · seen in 2/3 runs · NEW

**Description**
A front-runner moves the price near the victim's limit, so the victim pays fee and tax on the whole input and gets tokens for a small part of it.

**Fix**

```diff
+    // charge the buy fee in afterSwap on the quote that the pool consumed (-dq),
+    // or reject buys whose sqrtPriceLimitX96 is not the extreme value
```

---

[80] **12. Narrow liquidity raises the 2 % buyback cap**

`COURHook.poolQuoteReserve` · Confidence: 80 · seen in 2/3 runs · NEW

**Description**
After graduation the function values all active liquidity as full range, so a fee recipient who adds narrow liquidity raises the cap about 300 times.

**Fix**

```diff
-        uint128 L = poolManager.getLiquidity(id);
+        uint128 L = s.lpLiquidity;
```

---

[78] **13. Contracts that cannot claim take a share of HOLDERS dividends**

`COURFeeVault.beforeBalanceChange` · Confidence: 78 · seen in 2/3 runs · NEW

**Description**
A v2 or v3 pool that holds a HOLDERS token counts as eligible, so its share of every dividend stays in the vault and real holders get less.

**Fix**

```diff
+    // let anyone claim on behalf of a holder to a recipient set once, or let the owner mark pool addresses ineligible
```

---

[75] **14. The launch uses a spot price that the creator can move**

`COURFactory._startMc` · Confidence: 75 · seen in 3/3 runs · NEW

**Description**
When any price guard fails, `_startMc` treats WHYPE as unpriced, so a creator who empties the in-range depth in an earlier transaction picks any start market cap.

---

[75] **15. The depth check uses virtual liquidity of a narrow position**

`COURPriceReader._depthUsd` · Confidence: 75 · seen in 1/3 runs · NEW

**Description**
`_depthUsd` values active liquidity as reserve, so a narrow position with little capital passes `minRefLiqUsd` while the spot price stays cheap to move.

---

[75] **16. The price reader reads the slot0 tick with no TWAP**

`COURPriceReader._spotQuote` · Confidence: 75 · seen in 1/3 runs · NEW

**Description**
`_spotQuote` reads the current `slot0` tick, so a swap in an earlier transaction changes the USD price that the launch uses.

---

Findings List

| # | Confidence | Title |
|---|---|---|
| 1 | [92] | A flash loan of pool tokens takes the HOLDERS fee share |
| 2 | [90] | The TWAP stores the tick from before each swap |
| 3 | [88] | A borrowed balance counts as eligible HOLDERS supply |
| 4 | [88] | The raw-unit price rounds to zero for low-decimal quotes |
| 5 | [88] | The creator gets back 80 % of the anti-snipe tax |
| 6 | [88] | The buyback price check floors prices to small integers |
| 7 | [85] | The vault pays a seller on tokens that are already sold |
| 8 | [85] | The buyback minimum can be above the 2 % cap |
| 9 | [85] | A HOLDERS seller earns a share of the own sell fee |
| 10 | [82] | The first HOLDERS buyer collects the tax of later snipers |
| 11 | [82] | A buyer pays fee and tax on input that the pool never swaps |
| 12 | [80] | Narrow liquidity raises the 2 % buyback cap |
| 13 | [78] | Contracts that cannot claim take a share of HOLDERS dividends |
| 14 | [75] | The launch uses a spot price that the creator can move |
| 15 | [75] | The depth check uses virtual liquidity of a narrow position |
| 16 | [75] | The price reader reads the slot0 tick with no TWAP |

---

## Leads

_Vulnerability trails with concrete code smells where the full exploit path could not be completed in one analysis pass. These are not false positives — they are high-signal leads for manual review. Not scored._

- **No token can use a COUR token as its quote** — `COURFactory._checkQuote` · seen in 1/3 runs · NEW — Code smells: `isCOURToken[q]` reverts — A planned pair with $COUR as the quote is not possible. We did not confirm that the plan still applies.
- **Launches on an expensive 6-decimal quote always revert** — `COURFactory._startMc` · seen in 1/3 runs · NEW — Code smells: priced start MC below `MIN_START_MC_QUOTE`, the creator cannot override — A priced 6-decimal quote above $4,000 per unit gives a start MC below 1e6. We found no loss for anyone.
- **A creator can launch on a quote that blocks sellers** — `COURFactory.createToken` · seen in 2/3 runs · NEW — Code smells: no check of a transfer from the PoolManager to a third party — Sells revert for everyone except the creator. We did not show that victims hold such a quote.
- **A quote callback can change the synced currency** — `COURFactory.unlockCallback` · seen in 1/3 runs · NEW — Code smells: transfer of a creator-chosen quote between `sync` and `settle` — Only the creator's own launch reverts. We found no loss to others.
- **The eligibility list leaves out third-party pools** — `COURFeeVault._eligible` · seen in 1/3 runs · NEW — Code smells: only six addresses are excluded — Pools, bridges and exchange wallets count as holders that cannot claim. We did not measure the locked share.
- **A cheap front-run makes the buyback revert** — `COURFeeVault.executeBuyback` · seen in 1/3 runs · NEW — Code smells: LP fee 0, spot read in the same transaction — An attacker moves spot 3 % for about 0.03 % of the reserve. We did not confirm the transaction order on Elysium.
- **The fee recipient can trade around the burn buyback** — `COURFeeVault.executeBuyback` · seen in 3/3 runs · NEW — Code smells: recipient-set timing and `minTokensOut`, the check runs before the swap — One estimate gives about 0.03 % of the reserve for each buyback. We did not test it on a fork.
- **A huge quote supply can overflow accPerShare** — `COURFeeVault.notify` · seen in 2/3 runs · NEW — Code smells: `creatorSide * 1e36` with checked math — The limit is 1.157e41 raw in fees. We found no realistic quote that reaches it.
- **Dividends go to holders that cannot claim** — `COURFeeVault.notify` · seen in 1/3 runs · NEW — Code smells: `accPerShare` spreads over contracts with no claim path — Real holders get less. We did not measure the share.
- **The creator collects HOLDERS fees while nobody is eligible** — `COURFeeVault.notify` · seen in 1/3 runs · NEW — Code smells: `eligibleSupply == 0` sends the creator side to `creatorOwed` — The launch-buy fee and any fee with no eligible holder go to the fee recipient. We did not prove the creator can keep the supply at zero.
- **The fee recipient cannot clear a pending nomination** — `COURFeeVault.setFeeRecipient` · seen in 1/3 runs · NEW — Code smells: zero address reverts, no expiry — A wrong nominee can accept later. The recipient can overwrite it with its own address.
- **Graduation fails if the LP needs one more token wei** — `COURHook._graduate` · seen in 3/3 runs · NEW — Code smells: round-down liquidity, round-up amounts — Four agents derived that `tokenUsed` and `quoteUsed` never exceed the amounts held. A fork test at extreme ticks would close it.
- **Graduation overwrites a sync that the router made before the swap** — `COURHook._graduate` · seen in 1/3 runs · NEW — Code smells: `sync` and `settle` inside `beforeSwap` — A router that syncs and pays before the swap gets no credit on the graduating swap, so that swap reverts. We found no such router on Elysium.
- **The mean tick rounds toward zero** — `COURHook._meanTick` · seen in 2/3 runs · NEW — Code smells: truncating division — The error is one tick. We found no case that changes the 3 % check.
- **The TWAP window has no fixed length** — `COURHook._meanTick` · seen in 1/3 runs · NEW — Code smells: anchors roll only on swaps, the window runs from `prevAnchorTs` to now — After a quiet period the five-minute TWAP covers hours. We found no profit apart from the stale tick finding.
- **A sell past P_start walks empty ticks twice** — `COURHook.afterSwap` · seen in 1/3 runs · NEW — Code smells: the sell and the `_moveTo` reset both cross the empty bitmap — Only the seller pays the gas. We found no harm to others.
- **The 64 wei graduation margin is an assumption** — `COURHook.beforeSwap` · seen in 1/3 runs · NEW — Code smells: one-step estimate against multi-step rounding plus protocol fee — A short input only fills the curve without graduating. We did not measure the drift with a high protocol fee.
- **The hook casts amounts to int128 with no check** — `COURHook.beforeSwap` · seen in 1/3 runs · NEW — Code smells: `int128(int256(...))` on fee and delta values — The PoolManager reverts the unsettled delta. We found no gain.
- **The reader prices one whole asset in raw USD units** — `COURPriceReader._usdPerWholeX18` · seen in 1/3 runs · NEW — Code smells: `_spotQuote(oneWhole)` rounds down to raw USDC — Cheap assets get a coarse or zero USD price. We found no route for such an asset.
- **USDC always counts as unpriced** — `COURPriceReader.tryUsd` · seen in 1/3 runs · NEW — Code smells: `tryUsd` needs a route, `_leg` cannot route the USD stable to itself, the deploy sets a route only for WHYPE — A creator who picks USDC chooses any start market cap. We did not find who loses value.

---

> ⚠️ This review was performed by an AI assistant. AI analysis can never verify the complete absence of vulnerabilities and no guarantee of security is given. Team security reviews, bug bounty programs, and on-chain monitoring are strongly recommended. For a consultation regarding your projects' security, visit [https://www.pashov.com](https://www.pashov.com)
