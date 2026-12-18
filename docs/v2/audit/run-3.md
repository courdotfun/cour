# Run 3 — solidity-auditor

<!--RUN pass=3 of=3 stamp=20261218-013725 sha=87bc8ab agents=12/12-->

Pass 3 of 3 · 2026-12-18 · `87bc8ab` · 12/12 agents returned.

## Findings

<!--F key=courfeevault|notify|flash-balance-dividend-capture conf=92 kind=FINDING agents=1-->

[92] **A flash loan of pool tokens takes the HOLDERS fee share**

`COURFeeVault.notify` · Confidence: 92

**Description**
A sniper takes the unsold curve tokens from the PoolManager inside one unlock, so `notify` returns up to 80 % of the sniper's own fee and tax.

**Fix**

```diff
+    // credit a swap's dividend to holders as of the previous block (snapshot eligibleSupply and balances),
+    // or exclude balances that change and return inside one PoolManager unlock
```

<!--/F-->

<!--F key=courhook|-updateobs|stale-twap-tick conf=90 kind=FINDING agents=3-->

[90] **The TWAP stores the tick from before each swap**

`COURHook._updateObs` · Confidence: 90

**Description**
The hook records the tick from before the swap and never after it, so the buyback check compares spot with a price that is one swap behind.

**Fix**

```diff
 function afterSwap(...) {
+    _updateObs(id); // or store the post-swap slot0 tick as o.lastTick
```

<!--/F-->

<!--F key=courhook|-pricex18|price-precision-loss conf=88 kind=FINDING agents=3-->

[88] **The raw-unit price rounds to zero for low-decimal quotes**

`COURHook._priceX18` · Confidence: 88

**Description**
For an 8-decimal quote at a high price, `_priceX18` returns 0, so every buyback reverts and the buyback fees stay in the vault.

**Fix**

```diff
-        (uint256 spotX18, uint256 twapX18) = ICOURHook(hook).priceInfo(token);
+        // compare the spot tick with _meanTick against a 3 % band (about 296 ticks)
```

<!--/F-->

<!--F key=courhook|priceinfo|price-x18-truncation conf=88 kind=FINDING agents=1-->

[88] **The buyback price check floors prices to small integers**

`COURHook.priceInfo` · Confidence: 88

**Description**
For a USDC token, `priceInfo` floors both prices to integers near 4, so the 3 % check accepts a 25 % move and rejects some 1 % moves.

**Fix**

```diff
+    // return ticks (or sqrtPriceX96) and compare |spotTick - meanTick| <= 296
```

<!--/F-->

<!--F key=courhook|beforeswap|creator-recaptures-launch-tax conf=88 kind=FINDING agents=5-->

[88] **The creator gets back 80 % of the anti-snipe tax**

`COURHook.beforeSwap` · Confidence: 88

**Description**
The hook sends the launch tax through `notify`, so the creator buys past the 50 % cap in the tax window and gets 80 % of every sniper tax.

**Fix**

```diff
-            _collect(s.token, _quote(key, s), charge);
+            _collect(s.token, _quote(key, s), fee);
+            // tax: mint to the vault and creditPlatform only
```

<!--/F-->

<!--F key=courfeevault|beforebalancechange|seller-earns-own-sell-fee conf=85 kind=FINDING agents=3-->

[85] **The vault pays a seller on tokens that are already sold**

`COURFeeVault.beforeBalanceChange` · Confidence: 85

**Description**
`beforeBalanceChange` settles the seller with the old balance after the sell fee raised `accPerShare`, so a large seller gets back most of the own fee.

**Fix**

```diff
+    // HOLDERS: put the sell fee in a pending bucket that is distributed after the seller balance moves
```

<!--/F-->

<!--F key=courfeevault|notify|self-dividend-on-sell-fee conf=85 kind=FINDING agents=1-->

[85] **A HOLDERS seller earns a share of the own sell fee**

`COURFeeVault.notify` · Confidence: 85

**Description**
`notify` raises `accPerShare` while the seller still holds the sold tokens, so a seller with half the supply pays 60 % of the fee, not 100 %.

**Fix**

```diff
+    // sells: add the fee to a pending accumulator applied on the next beforeSwap
```

<!--/F-->

<!--F key=courfeevault|executebuyback|buyback-floor-above-cap conf=85 kind=FINDING agents=2-->

[85] **The buyback minimum can be above the 2 % cap**

`COURFeeVault.executeBuyback` · Confidence: 85

**Description**
The minimum comes from the full raise and the cap from the current reserve, so no buyback can run until the curve holds 20 % of the raise.

**Fix**

```diff
+        uint256 cap = (reserve * Constants.BUYBACK_MAX_POOL_BPS) / Constants.BPS;
+        uint256 floor_ = t.minBuyback < cap ? t.minBuyback : cap;
```

<!--/F-->

<!--F key=courfeevault|notify|early-holder-captures-launch-tax conf=82 kind=FINDING agents=1-->

[82] **The first HOLDERS buyer collects the tax of later snipers**

`COURFeeVault.notify` · Confidence: 82

**Description**
The creator, as the only eligible holder after the initial buy, gets 80 % of the sniper tax, because `notify` divides it over that one balance.

**Fix**

```diff
+    // keep the launch tax out of notify: credit it to the platform
```

<!--/F-->

<!--F key=courhook|beforeswap|fee-on-unfilled-input conf=82 kind=FINDING agents=5-->

[82] **A buyer pays fee and tax on input that the pool never swaps**

`COURHook.beforeSwap` · Confidence: 82

**Description**
A front-runner moves the price near the victim's limit, so the victim pays fee and tax on the whole input and gets tokens for a small part of it.

**Fix**

```diff
+    // charge the buy fee in afterSwap on the quote that the pool consumed (-dq),
+    // or reject buys whose sqrtPriceLimitX96 is not the extreme value
```

<!--/F-->

<!--F key=courfactory|-startmc|spot-price-start-mc conf=75 kind=FINDING agents=5-->

[75] **The launch uses a spot price that the creator can move**

`COURFactory._startMc` · Confidence: 75

**Description**
When any price guard fails, `_startMc` treats WHYPE as unpriced, so a creator who empties the in-range depth in an earlier transaction picks any start market cap.

<!--/F-->

## Leads

<!--F key=courfactory|-startmc|priced-quote-below-mc-floor kind=LEAD agents=2-->

- **Launches on an expensive 6-decimal quote always revert** — `COURFactory._startMc` — Code smells: priced start MC below `MIN_START_MC_QUOTE`, the creator cannot override — A priced 6-decimal quote above $4,000 per unit gives a start MC below 1e6. We found no loss for anyone.

<!--/F-->

<!--F key=courfactory|unlockcallback|quote-callback-sync-clobber kind=LEAD agents=1-->

- **A quote callback can change the synced currency** — `COURFactory.unlockCallback` — Code smells: transfer of a creator-chosen quote between `sync` and `settle` — Only the creator's own launch reverts. We found no loss to others.

<!--/F-->

<!--F key=courhook|beforeswap|int128-delta-truncation kind=LEAD agents=1-->

- **The hook casts amounts to int128 with no check** — `COURHook.beforeSwap` — Code smells: `int128(int256(...))` on fee and delta values — The PoolManager reverts the unsettled delta. We found no gain.

<!--/F-->

<!--F key=courhook|beforeswap|grad-margin-estimate kind=LEAD agents=1-->

- **The 64 wei graduation margin is an assumption** — `COURHook.beforeSwap` — Code smells: one-step estimate against multi-step rounding plus protocol fee — A short input only fills the curve without graduating. We did not measure the drift with a high protocol fee.

<!--/F-->

<!--F key=courhook|afterswap|zero-liquidity-tick-walk kind=LEAD agents=1-->

- **A sell past P_start walks empty ticks twice** — `COURHook.afterSwap` — Code smells: the sell and the `_moveTo` reset both cross the empty bitmap — Only the seller pays the gas. We found no harm to others.

<!--/F-->

<!--F key=courfeevault|executebuyback|recipient-sandwiches-buyback kind=LEAD agents=3-->

- **The fee recipient can trade around the burn buyback** — `COURFeeVault.executeBuyback` — Code smells: recipient-set timing and `minTokensOut`, the check runs before the swap — One estimate gives about 0.03 % of the reserve for each buyback. We did not test it on a fork.

<!--/F-->

<!--F key=courfeevault|executebuyback|buyback-deviation-griefing kind=LEAD agents=1-->

- **A cheap front-run makes the buyback revert** — `COURFeeVault.executeBuyback` — Code smells: LP fee 0, spot read in the same transaction — An attacker moves spot 3 % for about 0.03 % of the reserve. We did not confirm the transaction order on Elysium.

<!--/F-->

<!--F key=courfactory|createtoken|creator-controlled-quote-honeypot kind=LEAD agents=1-->

- **A creator can launch on a quote that blocks sellers** — `COURFactory.createToken` — Code smells: no check of a transfer from the PoolManager to a third party — Sells revert for everyone except the creator. We did not show that victims hold such a quote.

<!--/F-->

<!--F key=courfeevault|notify|acc-per-share-overflow kind=LEAD agents=1-->

- **A huge quote supply can overflow accPerShare** — `COURFeeVault.notify` — Code smells: `creatorSide * 1e36` with checked math — The limit is 1.157e41 raw in fees. We found no realistic quote that reaches it.

<!--/F-->

<!--F key=courhook|-meantick|twap-tick-rounds-toward-zero kind=LEAD agents=1-->

- **The mean tick rounds toward zero** — `COURHook._meanTick` — Code smells: truncating division — The error is one tick. We found no case that changes the 3 % check.

<!--/F-->

<!--F key=courhook|-graduate|graduation-reserve-rounding kind=LEAD agents=3-->

- **Graduation fails if the LP needs one more token wei** — `COURHook._graduate` — Code smells: round-down liquidity, round-up amounts — Four agents derived that `tokenUsed` and `quoteUsed` never exceed the amounts held. A fork test at extreme ticks would close it.

<!--/F-->

<!--F key=courfeevault|beforebalancechange|unclaimable-contract-dividends kind=LEAD agents=1-->

- **Contracts that cannot claim take a share of HOLDERS dividends** — `COURFeeVault.beforeBalanceChange` — Code smells: only six addresses are excluded — Pairs and routers earn dividends that nobody can claim. We did not measure the share.

<!--/F-->
