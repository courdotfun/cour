# 🔐 Security Review — cour

---

## Scope

|  |  |
| --- | --- |
| **Mode** | filename |
| **Files reviewed** | `src/elysium/COURPriceReaderV4.sol` · `script/elysium/DeployElysiumV4.s.sol` |
| **Confidence threshold (1-100)** | 75 |

---

## Findings

[90] **1. The first sample after a reset or a keeper gap is stored without the clamp**

`COURPriceReaderV4.record` · Confidence: 90

**Description**
An attacker who sets the spot at the first sample after a reset fixes the anchor, and later clamped samples keep the TWAP near it. Fixed: the reset tx takes the first sample, and the gap sample is clamped by elapsed intervals.

**Fix**

```diff
-        if (n == 0) { _obs[asset][0] = Obs(nowTs, spot, 0, liq); ... }
+        if (n == 0) revert TwapNotReady(); // setV4Route/setGuards take the first sample in the same tx
+        uint256 allow = uint256(g.maxJumpTicks) * (elapsed / g.minInterval);
```

---

[85] **2. Open recording lets any caller pump, record and swap back in one transaction**

`COURPriceReaderV4.record` · Confidence: 85

**Description**
When `openRecording` is true, any caller stores a sample at a spot price that the caller sets in the same transaction. Fixed: `openRecording` is removed, and only keepers and the owner record.

**Fix**

```diff
-        if (!openRecording && !isKeeper[msg.sender] && msg.sender != owner()) revert NotAuthorized();
+        if (!isKeeper[msg.sender] && msg.sender != owner()) revert NotAuthorized(); // never open
```

---

[80] **3. Liquidity added and removed around the launch tx passes the depth gate**

`COURPriceReaderV4.refLiquidityUsd` · Confidence: 80

**Description**
A launcher adds liquidity, calls `createToken` and removes the liquidity in one transaction, so a thin pool passes `minRefLiqUsd`. Fixed: depth is the smallest recorded liquidity in the window.

**Fix**

```diff
-            uint128 l = poolManager.getLiquidity(PoolId.wrap(r.poolId));
+            try this.windowOf(asset) returns (int24 m_, uint128 l_) { (m, l) = (m_, l_); } catch { return 0; }
```

---

[75] **4. A narrow-range position held for one window inflates the reported depth**

`COURPriceReaderV4.refLiquidityUsd` · Confidence: 75

**Description**
An LP who holds a narrow position at the spot makes `refLiquidityUsd` report up to 2000 times the real reserves. Accepted: the owner set `minRefLiqUsd` to 5,000, and the keeper anchor limits a held price.

**Fix**

```diff
-        uint256 quoteReserve = r.assetIs0 ? fullMulDiv(l, sqrtP, 1 << 96) : fullMulDiv(l, 1 << 96, sqrtP);
+        // accepted (owner decision): depth is informational at minRefLiqUsd = 5,000; see docs/PRICE_READER_V4.md §8
```

---

Findings List

| # | Confidence | Title |
|---|---|---|
| 1 | [90] | The first sample after a reset or a keeper gap is stored without the clamp |
| 2 | [85] | Open recording lets any caller pump, record and swap back in one transaction |
| 3 | [80] | Liquidity added and removed around the launch tx passes the depth gate |
| 4 | [75] | A narrow-range position held for one window inflates the reported depth |

---

## Leads

_Vulnerability trails with concrete code smells where the full exploit path could not be completed in one analysis pass. These are not false positives — they are high-signal leads for manual review. Not scored._

- ****Title missing** — the lead's line could not be read** — **location missing** — **Body missing** — pass 1 raised this lead and wrote no description.
- ****Title missing** — the lead's line could not be read** — **location missing** — **Body missing** — pass 1 raised this lead and wrote no description.
- ****Title missing** — the lead's line could not be read** — **location missing** — **Body missing** — pass 1 raised this lead and wrote no description.

---

> ⚠️ This review was performed by an AI assistant. AI analysis can never verify the complete absence of vulnerabilities and no guarantee of security is given. Team security reviews, bug bounty programs, and on-chain monitoring are strongly recommended. For a consultation regarding your projects' security, visit [https://www.pashov.com](https://www.pashov.com)
