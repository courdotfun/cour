# Run 2 — solidity-auditor

<!--RUN pass=2 of=3 stamp=20261218-013725 sha=87bc8ab agents=12/12-->

Pass 2 of 3 · 2026-12-18 · `87bc8ab` · 12/12 agents returned.

## Findings

<!--F key=courfeevault|notify|flash-balance-dividend-capture conf=92 kind=FINDING agents=1-->

[92] **A flash loan of pool tokens takes the HOLDERS fee share**

`COURFeeVault.notify` · Confidence: 92

**Description**
A trader takes COUR tokens from the PoolManager inside one unlock before a swap, so `notify` pays that trader almost all of the holder share of the fee and tax.

**Fix**

```diff
-        if (t.eligibleSupply > 0) t.accPerShare += (creatorSide * Constants.ACC_PRECISION) / t.eligibleSupply;
+        // snapshot eligibleSupply and balances per block, or exclude balances that changed inside the current unlock
```

<!--/F-->

<!--F key=courhook|-updateobs|stale-twap-tick conf=90 kind=FINDING agents=2-->

[90] **The TWAP stores the tick from before each swap**

`COURHook._updateObs` · Confidence: 90

**Description**
The hook records the tick from before the swap, so after one large buy the TWAP keeps the old price and `executeBuyback` reverts or passes at a wrong price.

**Fix**

```diff
 function afterSwap(...) {
+    (, int24 tickAfter,,) = poolManager.getSlot0(id);
+    _obs[id].lastTick = tickAfter; // keep only the accumulation in beforeSwap
```

<!--/F-->

<!--F key=courhook|priceinfo|price-x18-truncation conf=88 kind=FINDING agents=2-->

[88] **The buyback price check floors prices to small integers**

`COURHook.priceInfo` · Confidence: 88

**Description**
For a 6-decimal quote, `priceInfo` returns prices near 4, so an attacker moves the spot price 25 % and still passes the 3 % buyback check.

**Fix**

```diff
-        (uint256 spotX18, uint256 twapX18) = ICOURHook(hook).priceInfo(token);
+        // compare the spot tick with _meanTick: |spotTick - meanTick| <= 296 (= 3 %)
```

<!--/F-->

<!--F key=courhook|-pricex18|price-precision-loss conf=88 kind=FINDING agents=2-->

[88] **The raw-unit price rounds to zero for low-decimal quotes**

`COURHook._priceX18` · Confidence: 88

**Description**
For an 8-decimal quote the price is below 1e-18, so `_priceX18` returns 0, every buyback reverts, and the buyback fees stay in the vault.

**Fix**

```diff
-            return FixedPointMathLib.fullMulDiv(half, Constants.PRICE_PRECISION, 1 << 96);
+            // price per WHOLE token (×1e36), or compare ticks instead of floored prices
+            return FixedPointMathLib.fullMulDiv(half, 1e36, 1 << 96);
```

<!--/F-->

<!--F key=courhook|beforeswap|creator-recaptures-launch-tax conf=88 kind=FINDING agents=6-->

[88] **The creator gets back 80 % of the anti-snipe tax**

`COURHook.beforeSwap` · Confidence: 88

**Description**
The hook sends the launch tax through `notify` with the fee, so the creator, or the first HOLDERS holder, gets 80 % of every tax that later snipers pay.

**Fix**

```diff
-            _collect(s.token, _quote(key, s), charge);
+            _collect(s.token, _quote(key, s), fee);          // only the fee is split 20/80
+            // tax: mint to the vault and creditPlatform (or burn), never notify
```

<!--/F-->

<!--F key=courfeevault|notify|self-dividend-on-sell-fee conf=85 kind=FINDING agents=2-->

[85] **A HOLDERS seller earns a share of the own sell fee**

`COURFeeVault.notify` · Confidence: 85

**Description**
The vault distributes the sell fee before the router settles the sold tokens, so the seller gets back a pro-rata part of that own fee.

**Fix**

```diff
+        // sells: credit the fee after settlement, or subtract the swap input from eligibleSupply for this notify
```

<!--/F-->

<!--F key=courfeevault|executebuyback|buyback-floor-above-cap conf=85 kind=FINDING agents=2-->

[85] **The buyback minimum can be above the 2 % cap**

`COURFeeVault.executeBuyback` · Confidence: 85

**Description**
Below 2.48 times the start price on the curve, or 4 % of the graduation price after it, no input passes both checks, so the buyback fees stay locked.

**Fix**

```diff
-        if (quoteIn == 0 || quoteIn < t.minBuyback) revert Errors.BuybackTooSmall();
+        uint256 cap = (reserve * Constants.BUYBACK_MAX_POOL_BPS) / Constants.BPS;
+        uint256 floor_ = t.minBuyback < cap ? t.minBuyback : cap;
+        if (quoteIn == 0 || quoteIn < floor_) revert Errors.BuybackTooSmall();
```

<!--/F-->

<!--F key=courfeevault|notify|early-holder-captures-launch-tax conf=82 kind=FINDING agents=1-->

[82] **The first HOLDERS buyer collects the tax of later snipers**

`COURFeeVault.notify` · Confidence: 82

**Description**
In HOLDERS mode a buyer of dust at second 1 is the only eligible holder, so `notify` pays that buyer 80 % of the tax of every later sniper.

**Fix**

```diff
-            _collect(s.token, _quote(key, s), charge);
+            _collect(s.token, _quote(key, s), fee); // tax to the platform only
```

<!--/F-->

<!--F key=courhook|poolquotereserve|active-liquidity-as-full-range conf=80 kind=FINDING agents=1-->

[80] **Narrow liquidity raises the 2 % buyback cap**

`COURHook.poolQuoteReserve` · Confidence: 80

**Description**
After graduation the function values all active liquidity as full range, so a fee recipient who adds narrow liquidity raises the cap about 300 times.

**Fix**

```diff
-        uint128 L = poolManager.getLiquidity(id);
+        uint128 L = s.lpLiquidity;
```

<!--/F-->

<!--F key=courhook|beforeswap|fee-on-unfilled-input conf=80 kind=FINDING agents=5-->

[80] **A buyer pays fee and tax on input that the pool never swaps**

`COURHook.beforeSwap` · Confidence: 80

**Description**
The hook takes fee and tax on the full input before the swap, so a buyer whose price limit stops the swap pays them on the unused input.

**Fix**

```diff
-        uint256 gross = uint256(-params.amountSpecified);
+        // charge in beforeSwap, then in afterSwap recompute fee+tax on the quote really used
+        // and return the unused part to the buyer through hookDelta
```

<!--/F-->

<!--F key=courfeevault|beforebalancechange|unclaimable-contract-dividends conf=78 kind=FINDING agents=1-->

[78] **Contracts that cannot claim take a share of HOLDERS dividends**

`COURFeeVault.beforeBalanceChange` · Confidence: 78

**Description**
A v2 or v3 pool that holds a HOLDERS token counts as eligible, so its share of every dividend stays in the vault and real holders get less.

**Fix**

```diff
+    // let anyone claim on behalf of a holder to a recipient set once, or let the owner mark pool addresses ineligible
```

<!--/F-->

<!--F key=courfactory|-startmc|spot-price-start-mc conf=75 kind=FINDING agents=2-->

[75] **The launch uses a spot price that the creator can move**

`COURFactory._startMc` · Confidence: 75

**Description**
A creator who moves the HYPE/USDC pool in an earlier transaction changes the USD start market cap, or makes WHYPE unpriced and picks any start value.

<!--/F-->

## Leads

<!--F key=courfeevault|executebuyback|recipient-sandwiches-buyback kind=LEAD agents=1-->

- **The fee recipient can sell into the burn buyback** — `COURFeeVault.executeBuyback` — Code smells: limit MAX−1, recipient-set `minTokensOut`, the TWAP check runs only before the swap — The recipient holds tokens and sells into the price rise of the buyback. We did not compute the profit after the 3 % check.

<!--/F-->

<!--F key=courhook|-meantick|twap-tick-rounds-toward-zero kind=LEAD agents=2-->

- **The mean tick rounds toward zero** — `COURHook._meanTick` — Code smells: `(cumNow - refCum) / span` truncates, Uniswap rounds down — Negative mean ticks are one tick high. We found no case where this changes the 3 % check.

<!--/F-->

<!--F key=courhook|-graduate|graduation-reserve-rounding kind=LEAD agents=1-->

- **Graduation fails if the LP needs one more token wei** — `COURHook._graduate` — Code smells: round-down liquidity, round-up amounts, checked subtraction — Two agents replayed 22,720 random curves and found no case. The path is probably not reachable.

<!--/F-->

<!--F key=courhook|-graduate|graduation-sync-clobber kind=LEAD agents=1-->

- **Graduation overwrites a sync that the router made before the swap** — `COURHook._graduate` — Code smells: `sync` and `settle` inside `beforeSwap` — A router that syncs and pays before the swap gets no credit on the graduating swap, so that swap reverts. We found no such router on Elysium.

<!--/F-->

<!--F key=courfactory|-checkquote|cour-token-quote-blocked kind=LEAD agents=1-->

- **No token can use a COUR token as its quote** — `COURFactory._checkQuote` — Code smells: `isCOURToken[q]` reverts — A planned pair with $COUR as the quote is not possible. We did not confirm that the plan still applies.

<!--/F-->

<!--F key=courfactory|createtoken|creator-controlled-quote-honeypot kind=LEAD agents=1-->

- **A creator can launch on a quote that blocks sellers** — `COURFactory.createToken` — Code smells: custom quotes on by default, the transfer probe runs only at launch — A quote that the creator controls can refuse transfers to sellers after launch. We did not show how buyers get such a quote.

<!--/F-->

<!--F key=courfeevault|setfeerecipient|pending-recipient-no-cancel kind=LEAD agents=1-->

- **The fee recipient cannot clear a pending nomination** — `COURFeeVault.setFeeRecipient` — Code smells: zero address reverts, no expiry — A wrong nominee can accept later. The recipient can overwrite it with its own address.

<!--/F-->

<!--F key=courfeevault|-eligible|dividends-to-unclaimable-holders kind=LEAD agents=1-->

- **The eligibility list leaves out third-party pools** — `COURFeeVault._eligible` — Code smells: only six addresses are excluded — Pools, bridges and exchange wallets count as holders that cannot claim. We did not measure the locked share.

<!--/F-->

<!--F key=courfeevault|notify|holders-fee-to-creator-bucket kind=LEAD agents=1-->

- **The creator collects HOLDERS fees while nobody is eligible** — `COURFeeVault.notify` — Code smells: `eligibleSupply == 0` sends the creator side to `creatorOwed` — The launch-buy fee and any fee with no eligible holder go to the fee recipient. We did not prove the creator can keep the supply at zero.

<!--/F-->

<!--F key=courfeevault|notify|holders-dividend-to-unclaimable-contract kind=LEAD agents=1-->

- **Dividends go to holders that cannot claim** — `COURFeeVault.notify` — Code smells: `accPerShare` spreads over contracts with no claim path — Real holders get less. We did not measure the share.

<!--/F-->

<!--F key=courpricereader|-usdperwholex18|whole-unit-quote-truncation kind=LEAD agents=1-->

- **The reader prices one whole asset in raw USD units** — `COURPriceReader._usdPerWholeX18` — Code smells: `_spotQuote(oneWhole)` rounds down to raw USDC — Cheap assets get a coarse or zero USD price. We found no route for such an asset.

<!--/F-->
