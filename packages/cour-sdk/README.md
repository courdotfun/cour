# @cour/sdk

Quote and trade COUR tokens (cour.fun) on Elysium (chain 99901) from TypeScript, with viem.
Full integration guide: https://cour.fun/docs/integrations

```ts
import { createPublicClient, createWalletClient, http, parseEther } from "viem";
import { getTokenState, quoteBuy, buy, sell, buyWithHype, sellToHype, isGraduated, getPoolKey, ELYSIUM } from "@cour/sdk";

const s = await getTokenState(pc, token);        // phase, progress, price in the quote asset, market cap, pool key
const q = await quoteBuy(pc, token, stockIn);    // V4Quoter on the token's pool (hook fee, anti-snipe tax inside)
await buy(pc, wc, token, stockIn, { slippageBps: 100 });   // Universal Router + Permit2 (approvals if needed)
await buyWithHype(pc, wc, token, parseEther("1"));         // HYPE → quote asset → token
```

Every COUR token trades in ONE Uniswap v4 pool whose hook is COURHook: the bonding curve is a hook-owned position in
that pool before graduation, the locked full-range LP after (LP locked forever, owned by the immutable COUR hook, no
withdrawal path). The same calls work for the token's whole life.

| Function | What it does |
|---|---|
| `getTokenState(pc, token)` | quote asset, creator, fee recipient, fee, mode, phase, progress, price/market cap, pool key + id |
| `isGraduated(pc, token)` | curve finished? |
| `getPoolKey(pc, token)` | the token's pool key as recorded by COURHook |
| `quoteBuy` / `quoteSell` | official V4Quoter on the token's pool, both phases; fee/tax breakdown at the latest block; `launchSecond: true` when buys are not possible yet |
| `buy` / `sell` | Universal Router V4_SWAP (Permit2), `amountOutMinimum` from the quote − slippage, gas = 1.5× estimate |
| `encodeSingleSwap` | the Universal Router calldata the SDK sends (one exact-input swap in one pool) |
| `hypeToPairAsset` / `pairAssetToHype` | WHYPE wrap/unwrap or Uniswap v4 swap via the Universal Router |
| `buyWithHype` / `sellToHype` | both legs |
| `launchTaxBps` | the contract's anti-snipe schedule in whole bps (t=1 2595, t=2 461, t=3 40, then 0) |
| `TOPICS` | topic0 of TokenLaunched (Factory), Trade + Graduated (COURHook), FeeTaken (FeeVault) |

Rules the contracts enforce (integrators):
- **Buys must use the extreme price limit** (the Universal Router does). A custom `sqrtPriceLimitX96` reverts with
  `PriceLimitNotSupported`. Protect yourself with `amountOutMinimum`. Exact-output swaps are not supported.
- **Gas:** send swaps with a buffer over the estimate — a swap landing in a block with a newer timestamp also writes
  the hook's TWAP accumulator.
- **Launching** (`Factory.createToken`): the Factory pulls the initial buy in the quote asset, or — without one — a
  0.01-unit probe that it returns in the same transaction. The launching wallet needs that balance and an allowance.
- `Trade.sender` is the swap caller (a router): attribute trades to the transaction sender.

No off-chain curve math: quotes come from the contracts, so they cannot drift from them.

## Test (Elysium fork)

```
anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8547
FORK_RPC=http://127.0.0.1:8547 npm run test:fork
```

Checks every quote against the executed trade (to the wei) on a live token, launches a fresh token (opening launches
by impersonating the owner on the fork only), checks the 0.01 probe refund and the anti-snipe quotes, buys it to
graduation, verifies topic0s and the pool id, then trades the graduated pool and two-hop pair-asset routes.
Last run: `test/out/fork-2026-12-19.log` (22/22 PASS).
