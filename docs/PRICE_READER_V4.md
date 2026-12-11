# COURPriceReaderV4 — Elysium pricing

> **FINAL DESIGN (owner decision 2026-12-12, supersedes the recorder/keeper sections further down,
> which are kept as history):** price = the LIVE spot of the pair asset's primary Uniswap v4 pool,
> **no keeper**. Guards: depth ≥ $5K (Factory), 3% cross-check vs a second pool with ≥ $5K depth
> (WHYPE, KNTQ, wNVDAx, wQQQx), per-asset freeze (admin.html), external slot for the HyperCore
> adapter. Manipulation risk accepted and measured — docs/RISKS.md R-ELY-1. Read only at launch
> (`createToken`) and for the buyback minimum; never by trades or graduation.


Status 2026-12-12: implemented (`src/elysium/COURPriceReaderV4.sol`), unit + fuzz + Elysium-fork
tested, Slither triaged, internal multi-agent audit run. **Not independently audited** — owner
accepted that risk (decision E4, docs/DECISIONS.md).

## 1. Why a new reader
- The frozen Factory reads the reader through an **immutable** (`priceReaderC`) and FeeVault's
  `wire()` is one-time → no setter. A new reader = a new Elysium set (the 12 Dec set is superseded,
  nothing was launched on it).
- Pair assets on Elysium trade on **Uniswap v4**, which has no TWAP. Elysium has **no oracle**
  (no Chainlink / Pyth / RedStone deployment; Kinetiq's HyperCore precompile is not live).
  Montra prices its quote assets off-chain from Hyperliquid books — not usable on-chain.
- Same interface (`ICOURPriceReader`), so Factory / Curve / Hook / FeeVault / Router are
  byte-identical to `audit-freeze-v1`.

## 2. Where the price is used (threat surface)
| Reader | When | Effect of a wrong price |
|---|---|---|
| `Factory.createToken` → `refLiquidityUsd`, `stockUsd` | once, at launch | the curve's start / graduation targets are sized in pair-asset units from this USD price. A pumped price → a curve that graduates at the wrong USD value |
| `FeeVault` buyback | `executeBuyback` | `minBuybackUsd` floor only |

Graduation itself is driven by the curve's own pair-asset balance — **a flash swap in a v4 pool
after launch cannot trigger a graduation**. The attack to defend is a manipulated price *at launch*.

## 3. Mechanism
- Per asset a **route**: V3 (Uniswap v3 TWAP, same math as v1) or **V4 recorded**.
- **Recorder**: keepers call `recordMany(assets)`; each `record` samples the pool's spot tick
  (StateLibrary/extsload on the PoolManager), **clamps** it to ±`maxJumpTicks` of the previous
  sample and accumulates tick·seconds in a 96-slot ring buffer; at most once per `minInterval`.
  A gap longer than `window` restarts the history.
- `stockUsd` = time-weighted mean of the stored ticks over `window` (30 min), then quote legs:
  `asset → (USDC | native HYPE → WHYPE route → USDC | KNTQ → HYPE → USDC)`, depth ≤ 3.
- Orientation comes from the **pool key** (`assetIsCurrency0`), not address sorting (native
  HYPE is `address(0)` in v4 while the route is keyed by WHYPE).

## 4. Guards (fail closed: the launch reverts, never a bad price)
| Guard | Default | Error |
|---|---|---|
| newest sample age | `maxStale` 600 s | `PriceStale` |
| history covers the window | 1800 s | `TwapNotReady` |
| \|spot − TWAP\| | 300 bps (deep pools) / 200 bps (< $100K depth) | `PriceDeviation` |
| tick move stored per sample | 100 / 50 ticks (≈1% / 0.5%) | clamp |
| depth (`refLiquidityUsd`, in-range virtual reserves ×2, donation-resistant) | Factory `minRefLiqUsd` | `ThinReferencePool` |
| owner freeze per asset | — | `Frozen` |
| recording | keepers only (owner can open it) | `NotAuthorized` |

UI: an asset whose guard fails shows **"Temporarily unavailable"** with the reason (stale /
moving fast / thin), read from the same view calls.

## 5. Routes (`script/config/elysium-pairs.json`, measured 2026-12-12)
Discovered with `eth_getLogs` over every v4 `Initialize` for each asset + StateView depth
(`app/scripts/ely-depth.mjs`, raw: `docs/evidence/2026-12-12/elysium-depth-all-pools.json`).
Addresses: EQX registry (docs.eqxlabs.io/developers/token-registry), xStocks/KNTQ from
Elysium projects' configs, cross-checked on-chain (KNTQ = `0xe45a…acf0` "Kinetiq Governance
Token", the one MONTRA's official pool uses; `0xd921…` "Kinetiq Token" is an imitation).

| Asset | Dec | Pool | Depth | Price |
|---|---|---|---|---|
| WHYPE | 18 | HYPE/USDC 0.3% | $2.66M | $58.85 |
| KNTQ | 18 | KNTQ/HYPE 0.3% | $3.71M | $0.1697 |
| EQSPCX | 8 | /HYPE 0.3% | $1.73M | $141.46 |
| wSPYx | 18 | /HYPE 0.3% | $691K | $713.81 |
| wNVDAx | 18 | /HYPE 0.3% | $418K | $127.66 |
| wQQQx | 18 | /USDC dyn-fee hook | $180K | $640.77 |
| EQANT | 8 | /USDC dyn-fee hook | $83K | $118.00 |
| EQMU | 8 | /USDC dyn-fee hook | $37K | $747.99 |
| EQNVDA | 8 | /USDC dyn-fee hook | $28K | $126.61 |
| EQSPY, EQQQQ, EQMETA, EQTSLA, EQAAPL, EQAMZN, EQGOOG, EQMSFT | 8 | /USDC dyn-fee hook | $6.5K–$10.7K | see JSON |

**Owner decision needed:** the global `minRefLiqUsd` is $50K today; 8 EQ stocks sit at
$6.5K–$10.7K. "All pairs from day one" requires ≈ **$5K**. Below $50K the safety comes from
the recorder (TWAP + clamp + deviation), not from depth.

Hooked pools: most EQX liquidity sits in dynamic-fee pools with their own hook contracts. A hook
cannot write `slot0`, but it can trade inside a swap. The deviation guard and the clamp bound
what that can do to a launch price; prices cross-check (EQNVDA $126.6 vs wNVDAx $127.7).

## 6. Keeper
- One tx per `minInterval` (120 s) calling `recordMany(all assets)`; ~15 samples per window.
- Gas ≈ 17 × ~20–45K per call (1 packed slot + head/count per asset) ⇒ order of 0.5–0.8M gas per
  call → at ~0.5–1 gwei ≈ 0.25–0.6 HYPE/day. Fund the keeper wallet with **5 HYPE** (~1–2 weeks)
  and alert below 1 HYPE.
- Runs as a Railway service (monitor); separate key, keeper-only role (cannot change routes).
- If the keeper stops: after `maxStale` launches revert `PriceStale` (fail closed) and the UI
  shows "Temporarily unavailable"; nothing is mis-priced.

## 7. Tests (evidence in docs/evidence/2026-12-12/)
- Unit, real v4 PoolManager, native HYPE as currency0, 8-dp stock: 11/11 incl. 1000-run fuzz
  (`test/elysium/PriceReaderV4.t.sol`).
- Elysium fork (`test/fork/ElysiumV4Fork.t.sol`, `ELY_RPC_URL`): full set deployed; all 17 pairs
  price + launch + buy + sell; graduation with WHYPE (18 dp) and EQNVDA (8 dp) + post-graduation
  pool buy; a 2,000-HYPE one-block pump of the real KNTQ pool makes `createToken` revert
  `PriceDeviation` and the stored sample is clamped (`elysium-v4-fork-test.log`).
- Slither: 13 results, all expected patterns (`slither-price-reader-v4.txt`).


## 8. Internal audit (pashov solidity-auditor, 12 agents in 3 batches, 2026-12-12) — outcome
| Finding (agents) | Status |
|---|---|
| Unclamped first/restart sample sets the TWAP anchor (1,2,4,5,8) | **Fixed**: restart clamped to maxJump × elapsed intervals; first sample of every route recorded in the deploy broadcast |
| `openRecording` lets anyone pump→record→unpump (1,2,4) | **Fixed**: removed; keepers/owner only |
| JIT liquidity passes the depth gate in the launch tx (2,3,4) | **Fixed**: depth = min RECORDED liquidity over the window |
| Deviation check vs live spot is movable in-tx (1,3,4) | **Fixed**: price only from recorded samples; spot is a revert-only guard (2×maxDev) |
| setV4Route accepts any pool / orientation (6) | **Fixed**: takes the PoolKey, checks asset+quote, derives orientation |
| V3 branch reads live liquidity (5,6,8) | **Fixed**: V3 routes removed |
| setGuards over old samples; 3-hop depth off-by-one (8) | **Fixed** |
| Sandwich of every keeper tx biases samples / slow ramp (5,6,7,8) | **Mitigated** (needs same-block ordering control around every keeper tx — Elysium sequencer is FCFS with a private mempool): span + newest-vs-mean guards; keeper **anchor** refuses samples > 5% off an independent price (Hyperliquid HYPE mid + HIP-3 `xyz` stock oracles for 12 assets; cross-pool EQSPY↔wSPYx, EQQQQ↔wQQQx); random jitter. KNTQ has no anchor (pool $3.7M deep) |
| Narrow-range liquidity held over the window inflates `refLiquidityUsd` 400–2000× (9,10,11) | **Accepted / informational**: with `minRefLiqUsd = $5,000` (owner decision) the depth gate is nominal by design; protection against a held manipulated price is the recorded TWAP + clamp + span + keeper anchor (a pool held away from the market is not recorded → pair stale → launches revert) |
| Spot guard griefing (move spot > 6% to block a launch) (3,9) | **Accepted**: revert-only, costs the attacker a held off-market price |
| EQX dynamic-fee hooks control their pools' liquidity/trades (11) | **Accepted risk, documented**: third-party hooks; bounded by clamp/guards/anchor; owner can `setFrozen` or re-route |
