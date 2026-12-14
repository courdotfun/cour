# COUR v2 — bonding curve as a Uniswap v4 hook (draft design, no contract code)

Status: **draft for Q1 2027** (roadmap Q1, month 3). Nothing here is deployed or final. `elysium-v1` stays as it is;
v2 would be a new, separately audited contract set that new launches can opt into.

## Why

Today (v1) a token trades on its own curve contract until graduation. Every wallet, bot, terminal and aggregator
that only speaks Uniswap v4 cannot see or route it until it graduates, so they need a custom adapter
(see `docs/INTEGRATION_KIT.md`). If the curve lives **inside a v4 pool as a hook**, the token is a normal v4 pool
from its first block: any v4 router, quoter, indexer or terminal can price and trade it with no COUR-specific code.

## Idea in one paragraph

At launch the Factory initializes ONE v4 pool `(token, pairAsset, fee 0, tickSpacing T, hooks = COURCurveHook)`.
The pool holds no LP liquidity during the curve phase. The hook implements `beforeSwap` with
`beforeSwapReturnDelta` (a "custom curve" / NoOp hook): it prices the swap on the same virtual constant-product
curve as v1 (`vS · vT = k`), takes the pair asset in, sends tokens out from the hook's own inventory, and returns a
delta so the PoolManager settles the user exactly as if a normal swap happened. When the sold amount reaches the
graduation point, the hook (in the same transaction, or the next swap) adds full-range liquidity at the graduation
price to the SAME pool, burns the position, and switches itself to "pool mode" (plain v4 swaps + creator-fee hook,
as in v1). One pool id for the whole life of the token.

## Design points to settle

| Topic | Proposal | Open question |
|---|---|---|
| Pricing | identical v1 `CurveMath` (virtual reserves, start $4K → $60K MC, `vTStop`) so behaviour and docs stay the same | keep USD-anchored start via PriceReader, or fixed pair-asset start? |
| Custody in curve phase | tokens + pair asset held by the hook (or a per-token vault it controls), accounted per pool id | one hook for all tokens (cheaper, shared risk) vs per-token clone (isolation) |
| Quotes | v4 Quoter works as-is (it simulates `beforeSwap`), so every aggregator gets correct curve quotes for free | gas of `beforeSwap` must stay low enough for aggregator gas caps |
| Exact output | support it (v1 hook rejects it) so v4 UIs that default to exact-out work | rounding: always favour the curve |
| Fees | creator fee 1–10 % + 80/20 split, taken in the hook as in v1 | anti-snipe tax on the first 5 s: keep, but the launch second must not revert inside routers (return a 0-out quote instead?) |
| Graduation | migrate inventory to full-range liquidity in the same pool; LP NFT to `0x…dEaD` | do it inside the crossing swap (gas spike for the buyer) or via a permissionless `graduate()` the next block |
| Holder rewards (HOLDERS mode) | PoolManager stays excluded from eligible supply (as v1) | the hook address must also be excluded |
| Price manipulation | curve price can only move along the curve during curve phase (no external liquidity can be added: `beforeAddLiquidity` reverts until graduation) | donate() must revert too |
| Indexing | events: `CurveTrade` emitted by the hook + standard v4 `Swap` from PoolManager | keep `CurveTrade` field layout for backward compatibility |
| Hook address | CREATE2-mined for the flag bits (beforeInitialize, beforeAddLiquidity, beforeSwap, afterSwap, beforeDonate, both returnDelta flags) | same deploy-order trick as v1 (`script/DeployCore.s.sol`) |

## What does NOT change for users

Same supply (1e9), same curve shape, same fees and split, same graduation point and burned LP, same pair assets.
The visible difference: from the first block the token is a Uniswap v4 pool, so it shows up in v4 tools and
aggregators without an adapter.

## Risks

- Custom-curve hooks are new; most v4 security incidents so far are in hooks. Needs a full external audit and a
  long fork/fuzz campaign (invariants: `k` never decreases in curve phase, hook inventory always covers the curve,
  graduation price = curve end price, no path to drain inventory via `donate`/liquidity callbacks).
- Aggregators may cap gas per hop or blacklist unknown hooks; talk to them before launch.
- Two contract sets (v1 + v2) in the app and indexer until v1 tokens have all graduated or gone quiet.

## Rough plan

1. Spec + invariants (2 wk) → 2. hook + factory v2 with tests/fuzz on an Elysium fork (4–6 wk) →
3. external audit (4–6 wk) → 4. testnet + aggregator dry-run (2 wk) → 5. opt-in launch on mainnet.
