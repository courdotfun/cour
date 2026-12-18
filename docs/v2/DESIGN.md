# COUR v2 — bonding curve as a Uniswap v4 hook · DESIGN (stage 1, no contract code)

Status: **APPROVED 2026-12-18** (owner) · supersedes the sketch in `docs/V2_CURVE_HOOK.md`.

> **Revisions 2026-12-18 (owner decisions + fork proof) — these override the text below where they differ.**
> - Decisions: D1 = B · D2 = only the initial buy is tax-free · D3 = official Universal Router, no COUR router ·
>   D4 = LP NFT → `0x…dEaD` · D5 = WHYPE only, UI auto-wraps · D6 = unpriced quotes allowed, badge "USD unavailable" ·
>   D7 = min buyback 0.40 % of the graduation raise · D8 = TWAP guard in both phases · D9 = exact-output rejected ·
>   D10 = open quotes + denylist + `customQuoteEnabled` default ON · D12 = **no allowlist**, public at mainnet ·
>   D13 = owner `0xBfD4F1E813A0287918517e2f8F2B57884bD7c488` · D11 = origin traced, see `docs/CHAIN_FACTS.md`.
> - **Direction (final): the new contracts ARE "COUR".** Publicly there is no v1/v2: no version labels, badges,
>   "v1 closed" pages, v1 endpoints/ABIs/events in frontend, docs, API (`/api/public/token/:address`, no `/v2`), kit,
>   SDK, ABIs, brand. Frontend/indexer read only the new Factory; the old indexer is switched off after the transition.
>   The new official $COUR is launched by the owner through the new Factory; the old $COUR address is never presented as
>   $COUR. No migration/snapshot. The only on-chain action on the old contracts: `setLaunchesPaused(true)` on the old
>   Factory via an `admin.html` button the owner clicks when the new contracts go live. "v1/v2" below = internal only.
>   §9–§11 are superseded accordingly (no v1 labels, merged views or legacy pages).
> - **Graduation is a FULL FILL in `beforeSwap`** (fork-proven, `docs/v2/PROOF_FORK.md`): the official V4Quoter
>   rejects partial fills, so the `afterSwap` partial-fill graduation of §4.4 is now only a defensive fallback.
> - **D4 changed 2026-12-18 (owner accepted the fallback):** the graduation LP is a full-range position owned by the
>   immutable COURHook (salt `LP_SALT`), locked forever — NOT an NFT at `0x…dEaD` (an in-swap PositionManager mint cannot
>   be funded for quotes the PoolManager does not hold yet; `docs/v2/STAGE2A.md`). Public copy: "LP locked forever (owned
>   by the immutable COUR hook, no withdrawal path)"; never "burned to 0x…dEaD". Every "NFT → 0x…dEaD" below is superseded.
> - Trader attribution everywhere (indexer, live trades, leaderboard, top users) = **`tx.from`**, never an event's `sender`.
Chain: Elysium 99901 (facts: `docs/CHAIN_FACTS.md`, Elysium section). v1 = tag `elysium-v1`, live, **never modified**.

---

## 0. Ringkasan (ID) dan keputusan yang butuh Anda

**Rekomendasi inti.** Curve v2 **tidak** saya buat sebagai "custom curve" di dalam hook (hook yang mengambil alih
seluruh swap). Curve-nya dipasang sebagai **satu posisi likuiditas terkonsentrasi milik hook** di pool v4 itu sendiri,
dari harga awal sampai harga graduation. Secara matematis, x·y=k dengan cadangan virtual di v1 **identik** dengan satu
posisi Uniswap v3/v4 di rentang [P_start, P_grad] dengan L = √k. Jumlah token yang bisa dibeli (~79,5%) dan quote yang
terkumpul juga sama persis (bukti §4.2). Hook v2 = hook fee v1 yang sudah diaudit (fee 1–10%, anti-snipe, TWAP), ditambah
pengelolaan fase curve dan graduation di tx yang sama.

Kenapa ini dan bukan custom curve:
- Pool-nya pool v4 **asli** sejak detik pertama. `slot0`, event `Swap` dari PoolManager, StateView dan Quoter semuanya
  benar, jadi explorer, DexScreener/GeckoTerminal, bot, dan router v4 mana pun melihat harga dan volume yang benar tanpa
  adapter. Dengan custom curve, PoolManager mencatat swap bernilai 0 dan harga `slot0` tidak bergerak. Tool pihak ketiga
  jadi "buta".
- Kode baru yang berisiko jauh lebih sedikit. Matematika swap dikerjakan PoolManager (sudah teraudit luas). Bagian fee
  memakai ulang kode hook v1.
- Kekurangannya: harga awal/graduation dibulatkan ke tick (spacing 60, ±0,3%), dan butuh "clamp" supaya harga tidak bisa
  digeser gratis di luar rentang curve (§4.5). Keduanya bisa dites.

Ringkasan fitur lain:
- Graduation di ~79,5% terjual, **di dalam swap yang sama**. Posisi curve ditarik oleh hook, lalu likuiditas full-range
  di-mint sebagai **NFT ke 0x…dEaD** lewat PositionManager (fungsi `modifyLiquiditiesWithoutUnlock` sudah saya cek ada di
  kontrak Elysium). Pool-nya tetap sama (satu poolId seumur hidup).
- Quote asset bebas (ERC-20), dengan validasi on-chain + denylist. Harga USD hanya kalau ada rute likuid. Untuk aset tanpa
  harga, target curve memakai satuan quote (§5).
- Fee, mode, split 20/80, initial buy ≤50%, launch fee 0, dan anti-snipe sama seperti v1.
- v1 ditutup dengan fungsi yang **sudah ada**: `setLaunchesPaused(true)` di Factory v1 `0x6F0B…ee10`. Fungsi itu hanya
  memblokir `createToken`; trading, claim, buyback, dan graduation token v1 tidak tersentuh. Tombolnya saya siapkan di
  `script/owner/admin.html`, dan Anda yang klik.

### Keputusan yang butuh Anda (rekomendasi saya ditandai ✅)

| # | Pertanyaan | Pilihan | Rekomendasi |
|---|---|---|---|
| D1 | Mekanisme curve | (A) custom curve / NoOp hook · (B) curve = posisi likuiditas milik hook | ✅ **B** (§4) |
| D2 | Pembebasan anti-snipe untuk creator | v1: hanya **initial buy** yang bebas pajak; buy creator berikutnya di 5 detik pertama tetap kena pajak. Brief menyebut "creator + initial buy" | ✅ **samakan dengan v1** (hanya initial buy). Kalau creator juga harus bebas, perlu Router COUR + `hookData` tepercaya (§4.7) |
| D3 | Router v2 | bangun Router COUR · pakai **Universal Router resmi** + SDK | ✅ **Universal Router**: membuktikan "router pihak ketiga" sendiri, dan kontrak yang diaudit lebih sedikit |
| D4 | Posisi graduation | NFT PositionManager → 0x…dEaD · posisi milik hook tanpa jalur penarikan | ✅ **NFT → dEaD** (sama seperti v1, terlihat di explorer/scanner LP lock); fallback: posisi milik hook |
| D5 | HYPE native sebagai quote | izinkan `address(0)` · hanya **WHYPE** (UI auto-wrap) | ✅ **WHYPE saja** di v2.0 |
| D6 | Quote tanpa harga USD | target dalam satuan quote, dipilih creator (Q = 15 tetap) · tolak | ✅ **izinkan**, dengan badge "USD unavailable" (§5.3) |
| D7 | Minimum buyback | $50 via PriceReader (v1) · **0,40% dari raise graduation** (≈ $50 di parameter default, berlaku juga untuk aset tanpa harga) | ✅ **0,40% raise** (satu aturan untuk semua) |
| D8 | Guard TWAP buyback di fase curve | v1 hanya pasca-graduation · **dua fase** | ✅ **dua fase** (lebih ketat dari v1) |
| D9 | Exact-output swap | v1 menolak · dukung | ✅ **tolak di v2.0** (sama dengan v1, kode sudah teraudit); dukung di rilis berikutnya |
| D10 | Kebijakan quote custom | terbuka + denylist + saklar owner `customQuoteEnabled` (hanya untuk launch baru) | ✅ terbuka sesuai brief, saklar default **ON** |
| D11 | Alamat Factory `0x597e…8383` di `ELYSIUM_DEPLOY_PLAN.md` | (on-chain: milik deployer lama, sudah paused; bukan yang dipakai app) | mohon konfirmasi: deployment lama? saya beri label "superseded" |
| D12 | Audit eksternal | brief: audit internal + paket auditor | ✅ tambahan saran: **launch bertahap** (allowlist creator selama 1–2 minggu pertama) sampai ada review eksternal. Keputusan Anda |
| D13 | Owner v2 | `0xBfD4…c488` (owner v1 saat ini) | mohon konfirmasi alamatnya |

---

## 1. Scope

In scope: Factory v2, Hook v2, FeeVault v2, PriceReader v2, Token v2 (same ERC-20 as v1), deploy/admin scripts, tests,
internal audit, integration + frontend changes (§10, §11). **Not touched:** any v1 contract, v1 owner functions (prepared
as buttons only), v1 token behaviour.

Non-goals for v2.0: exact-output swaps (D9), native HYPE quote (D5), dynamic LP fee, limit orders, governance, upgradeability.
Like v1, v2 contracts are **immutable**. Admin can only gate FUTURE launches; it can never change an existing token's fee,
mode, recipient, curve, balances or trading.

## 2. Architecture

```
                 createToken(params)                         any v4 router / aggregator / COUR UI
 creator ───────────────► FactoryV2 ──────────────┐          (Universal Router, Quoter, bots)
                           │ 1 deploy TokenV2      │                       │ swap(key, params, hookData)
                           │ 2 PM.initialize @P0 ──┼──► PoolManager ◄──────┘
                           │ 3 unlock: hook adds   │      │  ▲    pool key: (TOKEN, QUOTE, fee 0, ts 60, HookV2)
                           │   curve position      │      │  │
                           │ 4 vault.register      │      ▼  │ beforeInitialize / beforeAddLiquidity /
                           │ 5 initial buy (swap)  │   HookV2 ┘ beforeSwap / afterSwap / beforeDonate
                           └───────────────────────┘      │
                                                          ├─ fee 1–10% + anti-snipe tax → ERC-6909 claims → FeeVaultV2
                                                          ├─ TWAP accumulator (5 min) for the buyback guard
                                                          └─ at P_grad (same swap): remove curve position →
                                                             mint full-range LP NFT → 0x…dEaD → phase = POOL
 FeeVaultV2: 20 % platform / 80 % by mode (CREATOR · HOLDERS · BUYBACK · BUYBACK_BURN); buyback = swap on the same pool
 PriceReaderV2: USD price of a quote asset if a liquid route exists, else "unpriced" (never a made-up price)
```

| Contract | Role | Admin powers (owner = Ownable2Step) |
|---|---|---|
| **FactoryV2** | validates quote, deploys TokenV2 (CREATE2), initializes the ONE official pool, registers it in hook + vault, runs the optional initial buy | pause launches, quote denylist, `customQuoteEnabled`, default start/grad MC (USD), min precision; **future launches only** |
| **HookV2** (singleton, CREATE2-mined) | curve phase gatekeeping, creator fee + launch tax, initial-buy/buyback exemptions, TWAP, clamp, graduation, events | **none** |
| **FeeVaultV2** | fee accrual per token (6909 claims), 20/80 split, CREATOR/HOLDERS/BUYBACK/BURN, claims, guarded buyback | `setTreasury`; nothing per token |
| **PriceReaderV2** | per-asset USD routes (same logic as v1 `COURPriceReaderV4`) + non-reverting `tryUsd` | set/freeze routes |
| **TokenV2** | ERC-20 + Permit, 1e9 supply, no owner/mint/pause/blacklist/tax; HOLDERS hook into vault (as v1) | none |
| Router v2 | **not built** if D3 = Universal Router (SDK builds UR calldata incl. wrap + multi-hop) | — |

Why a **singleton** hook (not one per token): aggregators whitelist hooks by address; one audited address is routable,
thousands of clones are not. Isolation between tokens is by per-pool accounting (invariant I-6).

Hook flags: `beforeInitialize`, `beforeAddLiquidity`, `beforeSwap`, `afterSwap`, `beforeDonate`,
`beforeSwapReturnDelta`, `afterSwapReturnDelta`. Address mined with the CREATE2 deployer `0x4e59…956C` exactly as v1
(`script/DeployCore.s.sol` nonce-prediction trick so hook ↔ factory can reference each other).

## 3. Lifecycle

1. **Launch** (one tx, `createToken`): checks (§5.1) → TokenV2 minted 1e9 to the hook → `PM.initialize(key, sqrtP_start)` (hook
   accepts only `sender == FactoryV2`, fee 0, tickSpacing 60, its own address, a registered token) → in the factory's
   `unlock`: hook adds the **curve position** [tick_start, tick_grad] holding exactly the sellable supply (≈ 79.48 %); the rest
   (≈ 20.52 %) stays in the hook as the graduation reserve → `vault.register` → optional initial buy = a normal swap whose
   `sender == FactoryV2` (fee yes, tax no, ≤ 50 % supply, must not graduate) → `TokenLaunchedV2`.
2. **Curve phase**: anyone swaps through the PoolManager; liquidity is only the hook's curve position; nobody else can add
   liquidity or donate.
3. **Graduation** (inside the swap that reaches P_grad): partial fill up to P_grad (parity with v1's refund), then the hook
   removes the curve position (now all quote), restores the price to exactly P_grad, mints a full-range position with the
   graduation reserve + raised quote as an NFT to `0x…dEaD`, sets phase = POOL, emits `GraduatedV2`.
4. **Pool phase**: plain v4 pool + creator fee hook (identical to v1 post-graduation). Third-party LPs allowed.

## 4. Curve mechanism

### 4.1 Options

| | (A) Custom curve / NoOp hook | (B) Curve = hook-owned liquidity position ✅ | (C) v1 style: separate curve, pool at graduation |
|---|---|---|---|
| How | `beforeSwap` returns a delta that consumes the whole swap; hook prices on its own x·y=k, tokens/quote as 6909 claims | PoolManager's own CLAMM math over ONE position [P0, P_grad], L = √k; hook only adds fee/tax and manages phases | as v1 |
| Open market from launch | yes, but PoolManager `Swap` events show 0 amounts, `slot0` frozen unless synced by an extra self-swap; tools need COUR-specific `HookSwap` support | **yes, native**: real `Swap` events, real `slot0`, StateView/Quoter/aggregator simulation all correct | **no** (goal fails) |
| `sqrtPriceLimitX96` | PoolManager does **not** check it when the hook consumes all (checked after the `amountSpecified == 0` early return, `Pool.sol:320`) → hook must re-implement limits/partial fills | native | n/a |
| New risky code | full custom pricing + delta accounting + partial fills + exact-in/out | fee code from v1 hook (audited) + curve-position add/remove + clamp + graduation | none |
| Exactness vs v1 curve | exact (same CurveMath) | exact up to tick rounding: P0/P_grad on multiples of 60 ticks (≤ ±0.3 % price, graduation stays ≈ 79.5 %) | exact |
| Gas per swap (est., to measure) | ~ v1 hook + curve math + 6909 mint/burn + optional slot0 sync swap | ~ v1 hook + one extra `afterSwap` check | — |

**Recommendation: (B).** It is the only option where "any v4 router/aggregator/terminal" is true without asking them
to support a COUR-specific event, and it moves the pricing math into the most-audited code on the chain.

### 4.2 Why (B) is mathematically the v1 curve

v1 per token: `T0 = S·Q/(Q−1)`, `V = T0 − S`, `vT0 = T0`, `vS0 = startMc·T0/S` (in quote units), `k = vS0·vT0`,
`vTStop = √(V·T0)`, Q = 15. Price p = vS/vT (quote per token).

A concentrated position with liquidity L on [p_a, p_b] holds, at price p, tokens `L(1/√p − 1/√p_b)` and quote
`L(√p − √p_a)`. Take `L = √k`, `p_a = vS0/vT0` (start), `p_b = k/vTStop²` (graduation, = Q·p_a):
- tokens at p_a: `√k/√p_a − √k/√p_b = vT0 − vTStop` = v1 sellable amount = **0.7948·S** (graduation at ~79.5 % ✓)
- quote at p_b: `√k·√p_b − √k·√p_a = k/vTStop − vS0` = v1 raise ✓
- along the way the position follows `(vS0 + q)·(vT0 − t) = k` = the v1 curve ✓

So the leftover reserve `S − (vT0 − vTStop)` (≈ 0.2052·S) valued at p_b equals the raise: the v1 identity that makes the
full-range graduation LP balanced (`CurveMath.sol` header) still holds. Rounding: L from `LiquidityAmounts` (down),
ticks rounded so the curve starts at or above the USD target and ends at or before the exact stop (curve-favouring); all
dust goes to the graduation LP or `0x…dEaD`, as in v1.

Defaults stay: start MC $4K, graduation MC $60K (Q = 15), at the launch-time USD price (§5.2).

### 4.3 Swap paths (curve phase)

Input = quote (buy) / token (sell); price direction depends on `tokenIsZero` (handled as in v1 `PoolKeyLib`).
- **Buy, exact-in**: `beforeSwap` computes `tax = LaunchTax.taxOn(gross)` (v1 lib, unchanged) and
  `fee = ceil(gross·feeBps)`. **First-second rule:** if `fee + tax ≥ gross` → revert `AntiSnipe()` (v1 behaviour: at dt = 0
  the 99 % tax + ≥ 1 % fee is ≥ 100 %). The hook computes `needed` = net quote to reach P_grad from the current price with
  the PoolManager's own `SqrtPriceMath` (same rounding as the swap step). If `gross − fee − tax > needed` (a graduating
  buy), fee and tax are charged pro-rata on the consumed part only (v1 `feeUsed/taxUsed`). Fee + tax are taken via the
  `BeforeSwapDelta` and minted as ERC-6909 claims **to FeeVaultV2** (`PM.mint`), so no ERC-20 moves inside the hook.
- **Sell, exact-in**: no tax; fee on the quote output in `afterSwap` via `afterSwapReturnDelta`, minted to the vault (v1).
- **Exact-out**: revert `ExactOutputNotSupported()` (D9, v1 parity).
- **Exemptions**: `sender == FactoryV2` (initial buy: fee yes, tax no), `sender == FeeVaultV2` (buyback: no fee, no tax), as v1.

### 4.4 Graduation in the same swap

**Production path (fork-proven): `beforeSwap`, full fill.** When `gross − fee ≥ needed` and the trader's
`sqrtPriceLimitX96` allows P_grad, the hook (a) mints the fee, (b) self-swaps `needed` quote on its own pool with limit
P_grad (own callbacks skipped by v4 `noSelfCall`), receiving the remaining curve tokens, (c) graduates (steps 1, 3–5 below;
the price is already exactly P_grad), and (d) returns `BeforeSwapDelta(+(qIn + fee), −tOut)`: the trader receives the
curve tokens through the unspecified delta and the rest of the input swaps against the new full-range LP in the same
swap. Fee/tax are on the full input (all of it is used). Quotable by the official V4Quoter.

Fallback path (partial fill, below): only if the price reaches P_grad without the crossing branch (rounding edge).

`afterSwap` sees `sqrtP` at or beyond P_grad (the buy filled the curve to P_grad; any unfilled input was never taken from
the trader — partial fill, same economic result as v1's refund):
1. set a transient `graduating` flag (pool-scoped);
2. hook removes its curve position (self-call, so no hook callback) → positive quote delta (the raise);
3. liquidity is now 0 → hook self-swaps a dust amount with `sqrtPriceLimit = P_grad` to put the price back exactly on P_grad
   (zero liquidity = no value moves);
4. hook converts the delta to ERC-20 (`take`) and calls `PositionManager.modifyLiquiditiesWithoutUnlock`
   (MINT_POSITION full range, owner `0x…dEaD`, SETTLE_PAIR via Permit2 from the hook). PositionManager's `modifyLiquidity`
   hits `beforeAddLiquidity`, which allows it only under the `graduating` flag. LP size from the **accounting** amounts
   (raise, reserve), never `balanceOf` (v1 L-4, donation-proof); any excess → DEAD (token) / platform (quote);
5. phase = POOL, `GraduatedV2(token, poolId, tokenLiquidity, quoteLiquidity, positionId)`.

Fallback (D4): if the in-swap PositionManager call proves problematic in fork tests, step 4 becomes a direct
`PM.modifyLiquidity` by the hook (owner = hook; the hook has **no** removal path) — same locking guarantee, not an NFT.

### 4.5 Clamp (no free price moves)

Outside [P0, P_grad] the pool has zero liquidity, where a swap moves the price for free. P_grad is unreachable without
graduating (4.4). Below P0: a sell larger than the remaining sold supply partially fills and could leave `slot0` below P0
for free (TWAP manipulation). `afterSwap` therefore self-swaps the price back to P0 whenever it ends below P0
(zero liquidity, no value moves). Invariant I-9.

### 4.6 Liquidity and donations

`beforeAddLiquidity`: revert in curve phase unless `graduating`; allowed in pool phase. `beforeDonate`: revert in curve
phase (donated fees would land on the hook's position and distort the graduation LP); allowed after. No remove hook
is needed: in curve phase nobody else has a position, and the locked LP is owned by `0x…dEaD`.

### 4.7 Anti-snipe and the creator (D2)

The hook only sees `sender` (the router), not the person. v1 exempts only the initial buy. Options for D2 = "creator
exempt too": (a) a COUR router passes the creator in `hookData` and the hook trusts `hookData` only when
`sender == COURRouterV2` (sound, costs a router + audit); (b) `tx.origin == creator` (rejected: unsafe pattern). Recommended:
keep v1 behaviour; the creator's tax-free entry is the initial buy (≤ 50 %), atomic with the launch.

### 4.8 TWAP

Same accumulator as v1 `COURHook._updateObs` (5-min anchors), now meaningful in both phases because `slot0` is real.

## 5. Quote assets

### 5.1 Validation at launch (FactoryV2)

Reject when: no code; `decimals()` reverts or ∉ [6, 18] (EQ stocks = 8, USDC = 6 ✓); quote == token; on the owner
**denylist**; `customQuoteEnabled == false` and the asset is not on the curated list; **transfer probe** fails — the factory
pulls `probe = max(initialBuy, 10^dec/100)` from the creator and requires `received == sent` both ways (catches
fee-on-transfer; not rebasing). ERC-777-style callbacks are tolerated because the hook never moves ERC-20s inside swaps
(fees are 6909 claims) and every external entry point has a reentrancy guard.

What cannot be detected on-chain (documented risk, UI warning "custom quote asset"): rebasing, later-upgradeable logic,
pause/blacklist (USDC-like, EQ stocks may pause). Blast radius: only pools quoted in that asset — PoolManager accounting is
per currency, and COUR's per-pool accounting (I-6) keeps one bad asset from touching other tokens.

UI tiers: **Verified** chips (WHYPE, KNTQ, USDC, wNVDAx/wSPYx/wQQQx, EQ stocks), **Custom** (address input + checks + risk
confirmation). Denylist and the switch affect future launches only.

### 5.2 USD price

PriceReaderV2 = v1 `COURPriceReaderV4` logic (spot of a configured primary pool, depth gate, optional cross-check, freeze,
external source) + `tryUsd(asset) → (bool ok, uint256 priceX18)`. Priced = a route is configured, not frozen, depth
≥ `minRefLiqUsd`. Off-chain (API/indexer): `priceUsd = null` and `usdAvailable = false` when unpriced — never invented.
Known v1 risk carried over (owner decision 2026-12-12): a large swap in the launch tx can move the spot used for that launch.

### 5.3 Curve parameters

- **Priced quote:** v1 rule — `vS0` from start MC $4K at the launch-time USD price; graduation at Q = 15 ($60K).
  The creator cannot override.
- **Unpriced quote (D6):** the creator sets `startMcQuote` (raw quote units); Q = 15 is fixed. On-chain: `vS0 ≥ 10^6` raw
  units (precision), `k` and tick range within bounds, `TokenLaunchedV2.priced = false`. UI shows "graduation at
  ≈ N QUOTE · USD unavailable". Rationale: there is no safe USD anchor, the parameters are public and immutable, and a
  creator who picks a tiny target only creates a thin pool of their own token.

## 6. Fees, modes, buyback

- Fee 1–10 % in the quote asset; v1 split code: `plat = floor(20 %)`, creator side = remainder; modes CREATOR / HOLDERS /
  BUYBACK / BUYBACK_BURN, immutable; `feeRecipient` two-step change (v1).
- Storage of fees: ERC-6909 claims owned by FeeVaultV2. Claims (`claim`, `claimHolder`, `claimPlatform`) = vault `unlock`
  → `burn` → `take` to the recipient. A paused quote only blocks that claim; accrual never moves tokens (v1 property).
- HOLDERS: the token notifies the vault before balance changes (v1). Excluded from eligibility: `0x0`, `0x…dEaD`,
  vault, hook, PoolManager, PositionManager (the unsold supply sits in the PoolManager/hook, so it is never eligible).
- **Buyback** (creator-triggered, tokens to the creator or to `0x…dEaD`): the vault swaps on the SAME pool in both phases
  (paying with its 6909 claims; `sender == vault` → no fee/tax). Guards, all must pass:
  1. min notional: **0.40 % of the token's graduation raise** in quote units (= $50 at default params; works for unpriced
     quotes) — D7;
  2. ≤ 2 % of the pool's in-range quote reserve per call (curve phase: the curve position's quote; pool phase: v1 formula);
  3. spot within 3 % of the hook's 5-min TWAP, and the TWAP window must be full — **in both phases** (D8).

## 7. Threats and mitigations

| Threat | Mitigation | Test |
|---|---|---|
| Hook permission bits / salt | flags checked in the constructor (v1 pattern); deploy script mines the salt and asserts `getHookPermissions` | unit |
| Fake / duplicate official pool | `beforeInitialize` only from FactoryV2 with the canonical key; the factory registers the poolId; API/kit tell integrators to trust only `TokenLaunchedV2.poolId`. Pools of the token with OTHER hooks/fees can exist (plain ERC-20) — same as v1 — and are never "official" | unit + fork |
| Third-party LP or donate during the curve | `beforeAddLiquidity` / `beforeDonate` revert in curve phase | unit, invariant |
| Free price moves in zero-liquidity regions (TWAP manipulation) | clamp below P0 (§4.5); above P_grad ⇒ graduation | invariant I-9 |
| Reentrancy | hooks callable only by PoolManager; no ERC-20 transfers inside the hook during normal swaps (6909); pool-scoped transient lock around graduation; vault/factory `ReentrancyGuardTransient` | unit (malicious quote with callbacks) |
| Delta accounting (unsettled deltas, CurrencyNotSettled) | every hook path nets to zero; fuzz all paths with the PoolManager's own settlement checks | fuzz |
| Donation / inflation | LP sized from accounting, not `balanceOf` (v1 L-4); stray balances swept to DEAD/platform | unit |
| Sandwich on the curve | normal AMM risk: users/aggregators set `amountOutMinimum`; fee 1–10 % per leg makes small sandwiches unprofitable | doc |
| Sniping | first-second revert, 99 % → 0 tax over 5 s (v1 `LaunchTax`), initial buy atomic with the launch | unit, fork |
| Buyback sandwich / TWAP manipulation | 2 % cap + 3 % TWAP deviation + full-window requirement, both phases | fuzz |
| Malicious quote asset | §5.1 checks + per-pool isolation; denylist for future launches | unit (FoT, reverting, callback, 0/19 decimals) |
| Rounding | v4 rounding favours the pool; launch math rounds for the curve (v1 rules); invariants on solvency | fuzz |
| Gas griefing / aggregator gas caps | O(1) hook paths; graduation is the only heavy swap (estimate 450–650k gas, to measure); HOLDERS adds the v1 per-transfer cost | gas report |
| Protocol fee switched on by the PoolManager owner (`protocolFeeController = 0x0` today) | a protocol fee (≤ 0.1 %) would skim the curve slightly; accounting uses actual deltas, never assumed amounts; documented | fork test with fee on |
| Contract size (EIP-170) | heavy graduation code in a stateless library/impl (v1 `GraduationImpl` pattern) | build |

## 8. Invariants (Foundry invariant + fuzz, CI profile 10k runs)

- I-1 `totalSupply == 1e9·1e18` forever; no mint/burn paths.
- I-2 Curve solvency: tokens held by the pool for the token ≥ tokens a full sell-back can return; quote in the curve position ≥ everything sellers can take out (v4 position math + clamp).
- I-3 Fee split: `toPlatform == floor(fee·20 %)`, `creatorSide == fee − toPlatform`, Σ owed ≤ Σ 6909 claims held by the vault per quote.
- I-4 Mode, fee bps, quote, poolId of a token never change after launch.
- I-5 Anti-snipe: buys at dt = 0 revert (except initial buy); tax(dt) matches `LaunchTax`; sells untaxed; vault/factory exemptions only.
- I-6 Per-pool isolation: no action on pool A changes balances/accounting of pool B (incl. same quote asset).
- I-7 Graduation happens exactly once, in the swap that reaches P_grad, at sold ≈ 79.5 % (tolerance from tick rounding); LP position owned by COURHook (salt `LP_SALT`, full range); no path reduces its liquidity (dedicated invariant).
- I-8 No liquidity other than the curve position exists before graduation; no donate before graduation.
- I-9 Curve-phase price ∈ [P0, P_grad] after every swap.
- I-10 Zero balances: factory, hook (except the graduation reserve before graduation), and any COUR helper hold no stray funds after each call; no unsettled deltas.
- I-11 Third-party router parity: the same trade via Universal Router and via a minimal custom `unlock` caller gives identical results.

Quote matrix (fork + mocks): USDC-like 6 dec, 18-dec mock, WHYPE, KNTQ, EQ stock (8 dec, pausable), fee-on-transfer,
callback token, reverting `decimals`, 0 and 19 decimals, no code. Fork tests run on an Elysium fork via the official
Universal Router and V4Quoter.

Deliverables of stage 2: `docs/v2/AUDIT.md` (internal audit with the pashov auditor skill, findings + fixes),
auditor package (`docs/v2/AUDITOR_BRIEF.md`, scope, invariants, known risks), `forge coverage`, `forge test --gas-report`.

## 9. Closing launches on v1 (no v1 change)

v1 Factory `0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10` already has `setLaunchesPaused(bool)` (onlyOwner). In v1 code it is
read **only** in `createToken`, so trading, sells, claims, buybacks and graduation of existing v1 tokens keep working.
Plan: after v2 is live and verified, the owner clicks **"Close v1 launches"** in `script/owner/admin.html`
(MetaMask, shows calldata `setLaunchesPaused(true)` + an `eth_call` simulation as the owner). Frontend + docs show v1 as
"v1 (closed for new launches)". Reversible by the owner (`false`). Nothing else on v1 is called.

## 10. Integration changes (before v2 is announced)

- **Docs** `/docs`: new v2 pages (curve-as-hook, quote assets, fees/modes, anti-snipe, graduation, risks); v1 pages kept,
  labelled "v1 (closed for new launches)".
- **Contracts**: v2 addresses in docs + `docs/CHAIN_FACTS.md`, verified on the Elysium explorer (link per contract).
- **ABIs**: `abis/v2/{FactoryV2,HookV2,FeeVaultV2,PriceReaderV2,TokenV2}.json`; v1 moved/copied to `abis/v1/`.
- **Events v2** (differences vs v1 marked):
  - `TokenLaunchedV2(token, poolId, creator, quote, feeBps, mode, feeRecipient, startSqrtPriceX96, startMcQuote, priced, metadataURI)` — *new: poolId, quote, priced; no `curve` address*
  - `CurveTrade(poolId, token, sender, isBuy, quoteAmount, tokenAmount, fee, tax, sqrtPriceX96, progressBps)` — *sender = router (not the end user; use tx.from), no vS/vT*
  - Uniswap v4 `Swap` from the PoolManager — *new: real amounts from the first trade*
  - `GraduatedV2(token, poolId, tokenLiquidity, quoteLiquidity, positionId)` — same meaning as v1
  - `FeeTaken`, `FeeClaimed`, `HolderClaimed`, `PlatformClaimed(quote,…)`, `BuybackExecuted`, `FeeRecipientChanged` — same fields as v1, emitted by FeeVaultV2
  - decode examples (viem) in the docs.
- **Public API**: `/api/public/v2/token/:address` with `version`, `quoteAsset{address,symbol,decimals,priced}`, `hook`,
  `poolId`, `poolKey`, `priceInQuote`, `priceUsd|null`, `progressBps`, `phase` (curve|pool), `feeBps`, `feeMode`,
  `antiSnipeEndsAt`, `graduationTarget{quote,usd|null}`. The current endpoint keeps working and adds `version: "v1"`.
  Changelog + request/response examples.
- **Integration kit**: v1 vs v2 detection (`FactoryV2.isCOURToken(token)` / `TokenV2.factory()`), pool key, Universal
  Router examples (exact-in, multi-hop, WRAP_ETH), Quoter usage, "List COUR v2 tokens in 10 minutes", brand assets.
- **SDK** `@cour/sdk`: v2 quote/trade/launch helpers.
- **Indexer** (HyperIndex 99901): FactoryV2 + HookV2 + FeeVaultV2 + PoolManager `Swap` filtered to COUR poolIds; v1 stays.

## 11. Frontend (v9 style, Elysium theme)

- Launch page = v2 only: quote chips (HYPE→WHYPE auto-wrap, KNTQ, USDC, stock tokens) + custom ERC-20 address with live
  checks and a risk confirmation; fee 1–10 %; mode; initial buy; risk confirmation; preview of start/graduation
  (USD or "USD unavailable").
- Token page: **v1 / v2 badge**; v1 actions unchanged; v2 trades via Universal Router (+ quote via V4Quoter).
- Live trades, Explore, leaderboard, portfolio merge v1 + v2.
- Copy: everything that says trading is only on COUR before graduation → v2: "open market from launch".

## 12. Stage plan

| Stage | Output | Gate |
|---|---|---|
| 1 (this) | DESIGN.md, CHAIN_FACTS update | **owner approval + D1–D13** |
| 2a | contracts + unit/fuzz/invariant + Elysium fork tests | all green, coverage report |
| 2b | internal audit (`docs/v2/AUDIT.md`), fixes, gas report, auditor package, tag `audit-freeze-v2` | owner review |
| 2c | integration (docs/ABIs/API/kit/indexer) + frontend on preview | owner review |
| 3 | mainnet deploy from `audit-freeze-v2` (fresh deployer hot key in `.env`, never printed), verify, small-amount E2E, `admin.html` (treasury, params, close v1), ownership handover (owner accepts in MetaMask), sweep deployer HYPE to owner, delete key | **explicit owner GO in chat** |
| 4 | publish docs/API/kit, promote frontend | owner OK |

Rough effort (estimate): 2a ≈ 2 weeks, 2b ≈ 1 week, 2c ≈ 1 week (parallel with 2b).

## 13. Assumptions and open facts (to verify, not guessed)

- Elysium Universal Router `0xa13f…4b45`: exact command set/version (V4_SWAP with hookData, WRAP_ETH) — check before SDK work.
- `modifyLiquiditiesWithoutUnlock` presence verified by selector; behaviour inside a hook callback to be proven on a fork (D4 fallback ready).
- Aggregator support is **not automatic**: most v4-aware aggregators whitelist hooks. v2 makes integration possible
  without an adapter; listings still need outreach.
- Block-builder/MEV behaviour on Elysium unknown; sandwich mitigations assume a public mempool.
- PoolManager owner could enable a protocol fee later (`protocolFeeController = 0x0` today).
- Gas numbers in this doc are estimates until the stage-2 gas report.
