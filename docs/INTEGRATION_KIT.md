# COUR integration kit

<!-- Source of https://cour.fun/docs/integrations (and, between the trade markers, /docs/trade-via-contract).
     Edit here, then run `node app/scripts/gen-docs-kit.mjs` (writes app/lib/docs/kit.gen.ts).
     Every address, topic0 and code path below is the deployed set (deployments/99901-next.json, verified on the
     explorer, MIT) and was checked on an Elysium fork with packages/cour-sdk/test/fork.test.ts (22/22 pass,
     test/out/fork-2026-12-19.log). Numbers come from src/libraries/Constants.sol or a mainnet read. -->

**COUR is a token launchpad on Elysium (chain 99901).** Every COUR token trades in **one Uniswap v4 pool** whose hook is the **COUR hook**. Before graduation the bonding curve is a position held by the hook in that pool; when the curve sells out, the hook adds a full-range position in the same pool. That liquidity is **locked forever in the COUR hook** (owned by the immutable hook, no withdrawal path). The same pool and the same calls work for the token's whole life.

::metrics 99901=Elysium chain id|1B=Fixed supply, 18 decimals|≈ 15×=Market cap from launch to graduation|1–10 %=Creator fee per token

| COUR | |
|---|---|
| App | [cour.fun](https://cour.fun) · token page `https://cour.fun/token/<address>` |
| Network | Elysium, chain id 99901, gas in HYPE, public RPC `https://rpc.elysium.kinetiq.xyz` (rate limited, and it rejects large JSON-RPC batches: use your own node or a provider key in production) |
| Pair assets | any ERC-20 with 6–18 decimals (see [Pair assets](/docs/pair-assets)) |
| Token standard | ERC-20 + Permit, no owner, no mint, no blacklist, no pause, no transfer tax |
| To trade | the official Uniswap **Universal Router** (`V4_SWAP`) and **V4Quoter**: one exact-input swap in the token's pool |

## Contracts

All verified on the Elysium explorer (source + ABI, MIT). Deployment block 27276822.

| Contract | Address | Role |
|---|---|---|
| Factory | [`0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD`](https://elysium.kinetiq.xyz/explorer/address/0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD) | launches tokens, emits `TokenLaunched`, `isCOURToken(token)`, `poolIdOf(token)` |
| Hook (Uniswap v4) | [`0x4A8BfC5Df054fFD262bD4b0A07D202f7638Be8Ec`](https://elysium.kinetiq.xyz/explorer/address/0x4A8BfC5Df054fFD262bD4b0A07D202f7638Be8Ec) | holds the curve and the locked LP, charges fee + anti-snipe tax, emits `Trade` and `Graduated`, `poolKeyOf` / `poolState` / `progressBps` |
| FeeVault | [`0x9F4aD4f0bcFdd17F8015366F3C869A0944C1DcEe`](https://elysium.kinetiq.xyz/explorer/address/0x9F4aD4f0bcFdd17F8015366F3C869A0944C1DcEe) | fee accounting and claims, emits `FeeTaken`, `tokenData(token)` |
| PriceReader | [`0x68b8158366DC8eBE25D03C54c3dc0c090E00d04e`](https://elysium.kinetiq.xyz/explorer/address/0x68b8158366DC8eBE25D03C54c3dc0c090E00d04e) | USD price of a pair asset, read **only at launch** |

Uniswap v4 on Elysium (third party): PoolManager [`0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1`](https://elysium.kinetiq.xyz/explorer/address/0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1), Universal Router [`0xa13f7611115752deb2b13813bdde16a5073e4b45`](https://elysium.kinetiq.xyz/explorer/address/0xa13f7611115752deb2b13813bdde16a5073e4b45), V4Quoter [`0x379f556c5a748bd7cc9baf0f7a344094ac1814f5`](https://elysium.kinetiq.xyz/explorer/address/0x379f556c5a748bd7cc9baf0f7a344094ac1814f5), StateView [`0x27ed73ae0652fdcf71d6793412a7525f32be9dfe`](https://elysium.kinetiq.xyz/explorer/address/0x27ed73ae0652fdcf71d6793412a7525f32be9dfe), Permit2 [`0x000000000022D473030F116dDEE9F6B43aC78BA3`](https://elysium.kinetiq.xyz/explorer/address/0x000000000022D473030F116dDEE9F6B43aC78BA3), WHYPE [`0xba876237b0f021a6c6d852d6c26e107997cc5e81`](https://elysium.kinetiq.xyz/explorer/address/0xba876237b0f021a6c6d852d6c26e107997cc5e81).

Every token runs the same `COURToken` code, compiled from the verified sources; COUR submits each new token for explorer verification (MIT) after launch. To check that an address is a real COUR token, call `Factory.isCOURToken(token)`.

## Detect new tokens

The Factory emits `TokenLaunched` once per token.

| Field | Value |
|---|---|
| Signature | `TokenLaunched(address indexed token, bytes32 indexed poolId, address indexed creator, address quote, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint160 startSqrtPriceX96, uint256 startMcQuote, uint256 graduationRaise, bool usdPriced, string metadataURI)` |
| topic0 | `0x9b0a2386fd3b892cade5eb9eb4fd12ece185c5a1d80b865be68625ef19fb4c42` |
| Emitted by | Factory `0x23f3…c3fD` |
| topics[1..3] | token, poolId, creator |
| `quote` | the pair asset |
| `creatorFeeBps` | 100–1000 (1–10 %), fixed forever |
| `creatorMode` | 0 creator · 1 holders · 2 buyback · 3 buyback & burn (fixed forever) |
| `startMcQuote` | start market cap in the pair asset (raw units) |
| `graduationRaise` | pair asset the curve holds when it sells out (raw units) |
| `usdPriced` | `true` when the pair asset had a USD price at launch (start market cap $4,000) |
| `metadataURI` | `ipfs://…` JSON: `name`, `symbol`, `description`, `image`, `links` — set by the launcher, treat as untrusted |

```json
{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[{
  "address":"0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD",
  "topics":["0x9b0a2386fd3b892cade5eb9eb4fd12ece185c5a1d80b865be68625ef19fb4c42"],
  "fromBlock":"0x1A03616","toBlock":"latest"}]}
```

## Trades, graduation and price

| Event | topic0 | Emitted by | When |
|---|---|---|---|
| `Trade(address indexed token, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint160 sqrtPriceX96)` | `0xe89daa9d1b4df5065ace41fcda035c774cf5f249c4720917af5a7b3f81ae3940` | Hook | every buy / sell, before and after graduation |
| `Graduated(address indexed token, bytes32 indexed poolId, uint256 tokenLiquidity, uint256 quoteLiquidity, uint128 liquidity)` | `0x9f701a4334b59dd58c98f71a6f2e478a654257267378c8642728bb4951d5ec3d` | Hook | once, inside the buy that sells out the curve |
| `FeeTaken(address indexed token, uint256 amount, uint256 toCreatorSide, uint256 toPlatform)` | `0x40f9135b052ab3989f5d166e503a95b20d932a5bcd98ff125b387fe1d31e64c2` | FeeVault | every creator fee |
| Uniswap v4 `Swap(bytes32 indexed id, …)` | `0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f` | PoolManager | every swap (topic1 = the token's poolId) |

- `Trade.sender` is the swap caller (a router), **not the trader**: attribute trades to the transaction sender (`tx.from`).
- `quoteAmount`: buy = pair asset paid including fee and tax; sell = pair asset received after the fee. `tax` is the anti-snipe tax.
- A buy larger than what is left on the curve sells out the curve, emits `Graduated` and fills the rest in the new locked position, in the same swap.

**Price, market cap, progress** (pair asset with `qd` decimals; always read `decimals()`):

| | Value |
|---|---|
| Price in pair asset | `StateView.getSlot0(poolId).sqrtPriceX96` (or `Trade.sqrtPriceX96`) → `p = (sqrtPriceX96 / 2^96)^2` is currency1 per currency0 in raw units; price = `p` if the token is currency0, else `1/p`, then × `10^(18 − qd)` |
| Market cap | price × 1,000,000,000 (× the pair asset's USD price, when it has one) |
| Progress | `Hook.progressBps(token)` (10000 = graduated) |
| Phase | `Hook.graduated(token)` |
| Pair asset to graduate | `Hook.quoteToGraduate(token)` |

Everything at once for one token: `GET https://cour.fun/api/public/token/<address>` (read on-chain, 60 requests/min/IP, CORS open). It returns `404 {"error":"not_a_cour_token"}` for any address the Factory did not launch. Fields: `name`, `symbol`, `image`, `metadataURI`, `official`, `listed`, `creator`, `feeRecipient`, `creatorFeeBps`, `feeMode`, `launchedAt`, `quote {address, symbol, decimals, usdPriced, priceUsd}`, `phase`, `graduated`, `progressBps`, `priceInQuote`, `priceUsd`, `marketCapUsd`, `pool {poolId, key, poolManager, hook, sqrtPriceX96, tick}`, `trade {universalRouter, permit2, v4Quoter, rules}`. USD fields are `null` when the pair asset has no USD price on COUR.

Token list (Uniswap token-lists schema): `GET https://cour.fun/tokenlist.json`.

<!-- trade:start -->
## Buy and sell

**Every COUR token is one Uniswap v4 pool.** Trade it with the official Universal Router: command `V4_SWAP` (`0x10`) with the actions `SWAP_EXACT_IN_SINGLE` (`0x06`), `SETTLE_ALL` (`0x0c`), `TAKE_ALL` (`0x0f`). The same call works before and after graduation. The input of a buy and the output of a sell is the token's **pair asset** (not native HYPE).

Rules the contracts enforce:
- **Buys must use the extreme price limit.** The Universal Router does. A custom `sqrtPriceLimitX96` on a buy reverts with `PriceLimitNotSupported()`, because the fee and the tax are charged on the whole input before the swap. Protect yourself with `amountOutMinimum`.
- **Exact-output swaps are not supported.** Sells are not otherwise restricted.
- **Gas:** send swaps with a buffer over the estimate (the app uses 1.5×). A swap that lands in a block with a newer timestamp also updates the hook's price history, which an estimate on the latest block does not include.
- **Launch second:** buys revert in the first second after a launch (see Fees). Treat that revert as "not buyable yet".

**Quote** with the V4Quoter on the token's pool: `quoteExactInputSingle({ poolKey, zeroForOne, exactAmount, hookData: "0x" })`. It runs the real swap, so the result includes the creator fee and the anti-snipe tax; on the fork it matched the executed trade to the wei.

### Code (viem)

```ts
import { concat, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, toHex, maxUint256 } from "viem";
const HOOK = "0x4A8BfC5Df054fFD262bD4b0A07D202f7638Be8Ec";
const UR = "0xa13f7611115752deb2b13813bdde16a5073e4b45";
const QUOTER = "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5";
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const hookAbi = parseAbi([
  "function poolKeyOf(address) view returns ((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks))",
]);
const quoterAbi = parseAbi([
  "function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData)) returns (uint256 amountOut,uint256 gasEstimate)",
]);
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

// 1. the token's pool; a buy goes pair asset → token
const key = await pc.readContract({ address: HOOK, abi: hookAbi, functionName: "poolKeyOf", args: [token] });
const zeroForOne = key.currency0.toLowerCase() !== token.toLowerCase(); // buy: pair asset in
const [cin, cout] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];

// 2. quote (simulated: the quoter reverts internally by design)
const { result: [out] } = await pc.simulateContract({ address: QUOTER, abi: quoterAbi, functionName: "quoteExactInputSingle",
  args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }] });
const minOut = (out * 99n) / 100n; // 1 % slippage

// 3. approvals, once per asset: ERC-20 → Permit2, Permit2 → Universal Router
await wc.writeContract({ address: cin, abi: parseAbi(["function approve(address,uint256) returns (bool)"]), functionName: "approve", args: [PERMIT2, maxUint256] });
await wc.writeContract({ address: PERMIT2, abi: parseAbi(["function approve(address token,address spender,uint160 amount,uint48 expiration)"]),
  functionName: "approve", args: [cin, UR, (1n << 160n) - 1n, Math.floor(Date.now() / 1000) + 30 * 86400] });

// 4. swap — Elysium's Universal Router uses ExactInputSingleParams WITH minHopPriceX36
const params = encodeAbiParameters(parseAbiParameters(
  "((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 amountIn,uint128 amountOutMinimum,uint256 minHopPriceX36,bytes hookData)"),
  [{ poolKey: key, zeroForOne, amountIn, amountOutMinimum: minOut, minHopPriceX36: 0n, hookData: "0x" }]);
const settle = encodeAbiParameters(parseAbiParameters("address,uint256"), [cin, amountIn]);
const take = encodeAbiParameters(parseAbiParameters("address,uint256"), [cout, minOut]);
const input = encodeAbiParameters(parseAbiParameters("bytes,bytes[]"),
  [concat([toHex(0x06, { size: 1 }), toHex(0x0c, { size: 1 }), toHex(0x0f, { size: 1 })]), [params, settle, take]]);
const data = encodeFunctionData({ abi: parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]),
  functionName: "execute", args: ["0x10", [input], deadline()] });
const gas = ((await pc.estimateGas({ account, to: UR, data })) * 3n) / 2n;
await wc.sendTransaction({ to: UR, data, gas });
// sell: the same with zeroForOne flipped (token in, pair asset out)
```

The TypeScript SDK in the COUR repository (`packages/cour-sdk`) wraps exactly these calls: `quoteBuy`, `quoteSell`, `buy`, `sell`, `buyWithHype`, `sellToHype`.

### Buy with HYPE, sell to HYPE

Get the pair asset first, then swap it in the token's pool:

- **WHYPE pair:** `WHYPE.deposit{value}()` (1:1). Back: `WHYPE.withdraw(amount)`.
- **KNTQ and wNVDAx:** one Uniswap v4 hop from native HYPE (fee 3000, tick spacing 60, no hook).
- **Other assets:** through their own pools (for example HYPE → USDC → asset).

```ts
// HYPE → KNTQ: command V4_SWAP (0x10); actions SWAP_EXACT_IN 0x07, SETTLE_ALL 0x0c, TAKE_ALL 0x0f
const KNTQ = "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0", ZERO = "0x0000000000000000000000000000000000000000";
const path = [{ intermediateCurrency: KNTQ, fee: 3000, tickSpacing: 60, hooks: ZERO, hookData: "0x" }];
const p = encodeAbiParameters(parseAbiParameters(
  "(address currencyIn,(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[] path,uint256[] minHopPriceX36,uint128 amountIn,uint128 amountOutMinimum)"),
  [{ currencyIn: ZERO, path, minHopPriceX36: [], amountIn: hypeIn, amountOutMinimum: minKntq }]);
const s = encodeAbiParameters(parseAbiParameters("address,uint256"), [ZERO, hypeIn]);
const t = encodeAbiParameters(parseAbiParameters("address,uint256"), [KNTQ, minKntq]);
const inp = encodeAbiParameters(parseAbiParameters("bytes,bytes[]"),
  [concat([toHex(0x07, { size: 1 }), toHex(0x0c, { size: 1 }), toHex(0x0f, { size: 1 })]), [p, s, t]]);
await wc.sendTransaction({ to: UR, value: hypeIn, data: encodeFunctionData({
  abi: parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]),
  functionName: "execute", args: ["0x10", [inp], deadline()] }) });
// then buy the COUR token with the KNTQ received (code above)
```

Selling to HYPE is the same swap the other way (`currencyIn` = the asset, path ending in the zero address), after the Permit2 approvals for the asset.

### The pool

Every COUR token has exactly one COUR pool. Its key (also `Hook.poolKeyOf(token)`):

| Field | Value |
|---|---|
| currency0 / currency1 | the token and its pair asset, sorted by address (lower first) |
| fee | `0` (the hook charges the creator fee instead) |
| tickSpacing | `60` |
| hooks | `0x4A8BfC5Df054fFD262bD4b0A07D202f7638Be8Ec` |
| poolId | `keccak256(abi.encode(key))`, also `TokenLaunched` topic2 and `Factory.poolIdOf(token)` |

The pool is created by the Factory in the launch transaction. Before graduation only the COUR hook can add liquidity to it; after graduation anyone can (LP fee 0), and every swap in it still pays the creator fee. Pools made by others (another fee tier, another hook, v3 …) are not COUR pools: they pay no creator fee, do not count toward graduation and can be priced wrong. Route to the pool above.
<!-- trade:end -->

## Launch a token (contract)

`Factory.createToken(params)` launches a token and its pool in one transaction (launch fee 0).

- **Pair asset:** any ERC-20 with 6–18 decimals. If it has a USD price on COUR (a price route), the token starts at a **$4,000** market cap and the launcher passes `startMcQuote = 0`. Otherwise the launcher sets the start market cap in the pair asset (`startMcQuote`); the token has no USD values on COUR. A routed asset whose price check fails cannot be used for launches until it passes again.
- **The Factory pulls pair asset from the launching wallet:** the initial buy, or — without one — a 0.01-unit probe (10^decimals / 100) that it returns in the same transaction. The wallet needs that balance and an allowance to the Factory.
- **Initial buy:** optional, at most 50 % of the supply, cannot sell out the curve; pays the creator fee but no anti-snipe tax.
- **Fee and mode** are set at launch and can never change.

## Fees

| Fee | Value |
|---|---|
| Launch fee | 0 |
| Creator fee | 1–10 % per token (`creatorFeeBps`), fixed at launch, on every buy and sell, before and after graduation |
| Fee split | 80 % creator side (creator, holders or buyback, per `creatorMode`), 20 % COUR protocol |
| Where | the hook takes it in the pair asset: from the input on buys, from the output on sells. Pool LP fee is 0 |
| Anti-snipe tax | buys only, on top of the creator fee: buys blocked in the first second, then 25.95 % (t=1), 4.61 % (t=2), 0.40 % (t=3), 0 from t=4 (t = whole seconds since launch). **100 % goes to the COUR treasury** |
| Graduation | when the curve sells out: 79.46 % of the supply sold, price ≈ 15× the launch price (14.97×); liquidity locked forever in the COUR hook |

## Token metadata

| What | Where |
|---|---|
| Name, ticker, decimals | ERC-20 `name()`, `symbol()`, `decimals()` (always 18) |
| Description, links | `token.metadataURI()` → IPFS JSON (`description`, `image`, `links`) — set by the launcher, treat as untrusted |
| Logo | `https://cour.fun/api/token-image/<address>` (PNG, JPEG, WebP or GIF only; 404 for addresses the Factory did not launch) |
| Token page | `https://cour.fun/token/<address>` |
| Everything in one call | `https://cour.fun/api/public/token/<address>` (`official: true` only for the official $COUR) |

## Brand assets

| File | Use |
|---|---|
| [cour-logo-256.png](/brand/cour-logo-256.png) | COUR logo, original (256 px, dark background) |
| [cour-logo-512.png](/brand/cour-logo-512.png) · [cour-logo-1024.png](/brand/cour-logo-1024.png) | same logo, upscaled |
| [cour-banner-1200x630.png](/brand/cour-banner-1200x630.png) | banner / social card |

## Contact

- X: [@courdotfun](https://x.com/courdotfun)
- Discord: [discord.gg/xun9eKAC5](https://discord.gg/xun9eKAC5)
- Email: courdotfun@gmail.com (integrations, listings, security reports)
