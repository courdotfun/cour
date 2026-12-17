# Run 1 — solidity-auditor

<!--RUN pass=1 of=3 stamp=20261218-013725 sha=87bc8ab agents=12/12-->

Pass 1 of 3 · 2026-12-18 · `87bc8ab` · 12/12 agents returned.

## Findings

<!--F key=courfeevault|notify|flash-balance-dividend-capture conf=92 kind=FINDING agents=2-->

[92] **A flash loan of pool tokens takes the HOLDERS fee share**

`COURFeeVault.notify` · Confidence: 92

**Description**
A trader takes COUR tokens from the PoolManager inside one unlock before a swap, so `notify` gives that trader most of the holder share of the fee and tax.

**Fix (Option A — defer the credit)**

```diff
-        if (t.eligibleSupply > 0) t.accPerShare += (creatorSide * Constants.ACC_PRECISION) / t.eligibleSupply;
+        // queue creatorSide; add it to accPerShare only in a later block, before any balance is read
+        t.queued += creatorSide; t.queuedBlock = block.number;
```

**Fix (Option B — count only balances held across a block)**

```diff
-        bool te = _eligible(to);
+        bool te = _eligible(to) && !_inOpenUnlock(); // or: credit min(balance now, balance at block start)
```

<!--/F-->

<!--F key=courhook|-updateobs|stale-twap-tick conf=90 kind=FINDING agents=8-->

[90] **The TWAP stores the tick from before each swap**

`COURHook._updateObs` · Confidence: 90

**Description**
An attacker buys and sells back in one block, so the TWAP keeps a price that never held, and `executeBuyback` reverts or passes at a pumped price.

**Fix (Option A — record the post-swap tick)**

```diff
 function afterSwap(...) {
+    (, int24 tickAfter,,) = poolManager.getSlot0(id);
+    _obs[id].lastTick = tickAfter;
```

**Fix (Option B — accrue with the current tick)**

```diff
-        o.cum += int56(o.lastTick) * int56(uint56(nowTs - o.lastTs));
+        (, int24 cur,,) = poolManager.getSlot0(id);
+        o.cum += int56(cur) * int56(uint56(nowTs - o.lastTs));
```

<!--/F-->

<!--F key=courfeevault|beforebalancechange|flash-balance-dividend-capture conf=88 kind=FINDING agents=1-->

[88] **A borrowed balance counts as eligible HOLDERS supply**

`COURFeeVault.beforeBalanceChange` · Confidence: 88

**Description**
`beforeBalanceChange` adds tokens that a trader takes from the PoolManager to `eligibleSupply`, so the trader gets dividends on a balance that the trader returns in the same unlock.

**Fix**

```diff
-        else if (!fe && te) t.eligibleSupply += amount;
+        // balances that arrive from the PoolManager inside an open unlock earn only after settlement / next block
+        else if (!fe && te && !_fromOpenUnlock(from)) t.eligibleSupply += amount;
```

<!--/F-->

<!--F key=courhook|beforeswap|creator-recaptures-launch-tax conf=85 kind=FINDING agents=1-->

[85] **The creator gets back 80 % of the anti-snipe tax**

`COURHook.beforeSwap` · Confidence: 85

**Description**
The hook sends the launch tax to `notify` with the fee, so a creator who buys from a second wallet in seconds 1–4 gets 80 % of that tax back.

**Fix**

```diff
-            _collect(s.token, _quote(key, s), charge);
+            _collect(s.token, _quote(key, s), fee);                 // fee: 20/80 split
+            poolManager.mint(feeVault, _quote(key, s).toId(), tax); // tax: platform only
+            ICOURFeeVault(feeVault).creditPlatform(Currency.unwrap(_quote(key, s)), tax);
```

<!--/F-->

<!--F key=courfeevault|notify|self-dividend-on-sell-fee conf=85 kind=FINDING agents=4-->

[85] **A HOLDERS seller earns a share of the own sell fee**

`COURFeeVault.notify` · Confidence: 85

**Description**
The sell fee reaches `notify` in `afterSwap` before the router settles the sold tokens, so a large seller gets back a pro-rata part of that own fee.

**Fix**

```diff
-            if (sender != feeVault && out != 0) {
+            if (sender != feeVault && out != 0) {
+                // HOLDERS: exclude the swap's own token input from eligibility for this notify
+                ICOURFeeVault(feeVault).excludeNext(s.token, uint256(uint128(-dt)));
```

<!--/F-->

<!--F key=courhook|poolquotereserve|active-liquidity-as-full-range conf=80 kind=FINDING agents=6-->

[80] **Narrow liquidity raises the 2 % buyback cap**

`COURHook.poolQuoteReserve` · Confidence: 80

**Description**
After graduation the function values all active liquidity as full range, so a fee recipient who adds narrow liquidity raises the cap and spends the whole buyback budget at once.

**Fix**

```diff
-        uint128 L = poolManager.getLiquidity(id);
+        uint128 L = s.lpLiquidity; // the hook's own locked full-range LP only
```

<!--/F-->

<!--F key=courfeevault|beforebalancechange|seller-earns-own-sell-fee conf=75 kind=FINDING agents=2-->

[75] **The vault pays a seller on tokens that are already sold**

`COURFeeVault.beforeBalanceChange` · Confidence: 75

**Description**
`beforeBalanceChange` settles the seller after the sell fee raised `accPerShare`, so the seller gets dividends on the tokens of that same sell.

<!--/F-->

<!--F key=courfactory|-startmc|spot-price-start-mc conf=75 kind=FINDING agents=4-->

[75] **The launch uses a spot price that the creator can move**

`COURFactory._startMc` · Confidence: 75

**Description**
A creator who moves the WHYPE/USDC pool before `createToken` sets a different start market cap, or makes the quote look unpriced and picks any value.

<!--/F-->

<!--F key=courpricereader|-depthusd|depth-from-virtual-liquidity conf=75 kind=FINDING agents=4-->

[75] **The depth check uses virtual liquidity of a narrow position**

`COURPriceReader._depthUsd` · Confidence: 75

**Description**
`_depthUsd` values active liquidity as reserve, so a narrow position with little capital passes `minRefLiqUsd` while the spot price stays cheap to move.

<!--/F-->

<!--F key=courpricereader|-spotquote|spot-price-oracle conf=75 kind=FINDING agents=2-->

[75] **The price reader reads the slot0 tick with no TWAP**

`COURPriceReader._spotQuote` · Confidence: 75

**Description**
`_spotQuote` reads the current `slot0` tick, so a swap in an earlier transaction changes the USD price that the launch uses.

<!--/F-->

## Leads

<!--F key=courfeevault|executebuyback|recipient-sandwiches-buyback kind=LEAD agents=1-->

- **The fee recipient can trade around the burn buyback** — `COURFeeVault.executeBuyback` — Code smells: only the recipient calls it, the recipient sets `minTokensOut` and the time, no fee on the vault swap — The recipient buys before the BUYBACK_BURN swap and sells after it. We did not test the profit on a fork.

<!--/F-->

<!--F key=courhook|-graduate|graduation-reserve-rounding kind=LEAD agents=1-->

- **Graduation fails if the LP needs one more token wei** — `COURHook._graduate` — Code smells: `getLiquidityForAmounts` rounds down, `modifyLiquidity` amounts round up, checked subtraction of `tokenUsed - tokenCredit` — The graduation buy reverts if the rounded-up token amount is more than the reserve. We did not find an input that makes this happen.

<!--/F-->

<!--F key=courfeevault|notify|acc-per-share-overflow kind=LEAD agents=1-->

- **A huge quote supply can overflow accPerShare** — `COURFeeVault.notify` — Code smells: `creatorSide * 1e36 / eligibleSupply` with checked math, `eligibleSupply` can be 1 wei, custom quotes have any supply — An overflow makes every trade in the pool revert. We did not find a normal quote token that reaches the limit.

<!--/F-->

<!--F key=courhook|-meantick|twap-window-unbounded kind=LEAD agents=1-->

- **The TWAP window has no fixed length** — `COURHook._meanTick` — Code smells: anchors roll only on swaps, the window runs from `prevAnchorTs` to now — After a quiet period the five-minute TWAP covers hours. We found no profit apart from the stale tick finding.

<!--/F-->

<!--F key=courpricereader|tryusd|unpriced-usd-stable kind=LEAD agents=1-->

- **USDC always counts as unpriced** — `COURPriceReader.tryUsd` — Code smells: `tryUsd` needs a route, `_leg` cannot route the USD stable to itself, the deploy sets a route only for WHYPE — A creator who picks USDC chooses any start market cap. We did not find who loses value.

<!--/F-->
