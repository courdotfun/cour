# @cour/sdk

Quote and trade COUR tokens (cour.fun) on Elysium (chain 99901) from TypeScript, with viem.
Full integration guide: https://cour.fun/docs/integrations

```ts
import { createPublicClient, createWalletClient, http, parseEther } from "viem";
import { getTokenState, quoteBuy, buy, sell, buyWithHype, sellToHype, isGraduated, getPoolKey, ELYSIUM } from "@cour/sdk";

const s = await getTokenState(pc, token);        // phase, progress, price in pair asset, market cap, pool key
const q = await quoteBuy(pc, token, stockIn);    // curve: exact contract quote; pool: v4 Quoter (hook fee incl.)
await buy(pc, wc, token, stockIn, { slippageBps: 100 });   // approves the Router if needed
await buyWithHype(pc, wc, token, parseEther("1"));         // HYPE → pair asset → token
```

| Function | What it does |
|---|---|
| `getTokenState(pc, token)` | config + curve state + price/market cap (curve or pool) + pool key |
| `isGraduated(pc, token)` | curve finished? |
| `getPoolKey(token, stock)` | the one legitimate v4 pool key + poolId (fee 0, tickSpacing 60, COUR hook) |
| `quoteBuy` / `quoteSell` | curve view (exact) before graduation, V4Quoter after; `launchSecond: true` when buys are not possible yet |
| `buy` / `sell` | through COURRouter (works in both phases) |
| `hypeToPairAsset` / `pairAssetToHype` | WHYPE wrap/unwrap or Uniswap v4 swap via the Universal Router |
| `buyWithHype` / `sellToHype` | both legs |
| `TOPICS` | topic0 of TokenLaunched, CurveTrade, Graduated, FeeTaken |

No off-chain curve math: quotes come from the contracts, so they cannot drift from them.

## Test (Elysium fork)

```
anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8547
FORK_RPC=http://127.0.0.1:8547 npm run test:fork
```

Checks every quote against the executed trade (to the wei) on a live token, launches a fresh token, checks the
anti-snipe quotes, buys it to graduation, verifies topic0s and the pool id, then trades the graduated pool.
Last run: `test/out/fork-2026-12-14.log` (22/22 PASS).
