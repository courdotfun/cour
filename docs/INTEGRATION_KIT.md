# COUR integration kit

<!-- Source of https://cour.fun/docs/integrations (and, between the trade markers, /docs/trade-via-contract).
     Edit here, then run `node app/scripts/gen-docs-kit.mjs` (writes app/lib/docs/kit.gen.ts).
     Every address, topic0 and code path below was checked on 14 Dec 2026 against Elysium mainnet logs and
     an Elysium fork (packages/cour-sdk/test/fork.test.ts, 22/22 pass). Items not checked are marked ⚠. -->

**COUR is a token launchpad on Elysium (chain 99901).** Anyone can launch a token paired with **HYPE, KNTQ or a stock token**. Each token trades on its own **bonding curve** until about 79.5 % of the supply is sold, then **graduates** to a **Uniswap v4** pool with the COUR hook. The graduation liquidity is **burned** (the LP NFT goes to `0x…dEaD`), so nobody can pull it.

::metrics 99901=Elysium chain id|1B=Fixed supply, 18 decimals|$4K → $60K=Curve market cap|1–10 %=Creator fee per token

| COUR | |
|---|---|
| App | [cour.fun](https://cour.fun) · token page `https://cour.fun/token/<address>` |
| Network | Elysium, chain id 99901, gas in HYPE, public RPC `https://rpc.elysium.kinetiq.xyz` (rate limited: use your own node or a provider key in production) |
| Pair assets | WHYPE, KNTQ, wNVDAx, wSPYx, wQQQx and 12 EQX stock tokens ([list](/docs/pair-assets)) |
| Token standard | ERC-20 + Permit, no owner, no mint, no blacklist, no pause, no transfer tax |
| One call to trade | `COURRouter.buy / sell`: works before AND after graduation |

## Contracts

All verified on the Elysium explorer (source + ABI). Final set, deployment block 22714785.

| Contract | Address | Role |
|---|---|---|
| Factory | [`0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10`](https://elysium.kinetiq.xyz/explorer/address/0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10) | launches tokens, emits `TokenLaunched` and `Graduated`, `curveOf(token)` |
| Router | [`0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6`](https://elysium.kinetiq.xyz/explorer/address/0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6) | `buy` / `sell` / `quoteBuy` / `quoteSell` for any COUR token |
| Hook (Uniswap v4) | [`0xc13a12318251A85D1819714d9972d8D4D4A8a0CC`](https://elysium.kinetiq.xyz/explorer/address/0xc13a12318251A85D1819714d9972d8D4D4A8a0CC) | takes the creator fee on graduated pools |
| FeeVault | [`0x4f07776ccca39C37263f903F817b6F207538BB7D`](https://elysium.kinetiq.xyz/explorer/address/0x4f07776ccca39C37263f903F817b6F207538BB7D) | holds fees, emits `FeeTaken` for curve trades |
| PriceReaderV4 | [`0xB95A3c6296ffb228EC4ce825F29F4CC3D4ACD006`](https://elysium.kinetiq.xyz/explorer/address/0xB95A3c6296ffb228EC4ce825F29F4CC3D4ACD006) | USD price of pair assets at launch |
| Curve implementation | [`0xa71d3e3F67FDEfd7910A27dB35759F4D1ede2df7`](https://elysium.kinetiq.xyz/explorer/address/0xa71d3e3F67FDEfd7910A27dB35759F4D1ede2df7) | each token's curve is an EIP-1167 clone of this |

Uniswap v4 on Elysium (third party): PoolManager [`0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1`](https://elysium.kinetiq.xyz/explorer/address/0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1), Universal Router [`0xa13f7611115752deb2b13813bdde16a5073e4b45`](https://elysium.kinetiq.xyz/explorer/address/0xa13f7611115752deb2b13813bdde16a5073e4b45), V4Quoter [`0x379f556c5a748bd7cc9baf0f7a344094ac1814f5`](https://elysium.kinetiq.xyz/explorer/address/0x379f556c5a748bd7cc9baf0f7a344094ac1814f5), StateView [`0x27ed73ae0652fdcf71d6793412a7525f32be9dfe`](https://elysium.kinetiq.xyz/explorer/address/0x27ed73ae0652fdcf71d6793412a7525f32be9dfe), Permit2 [`0x000000000022D473030F116dDEE9F6B43aC78BA3`](https://elysium.kinetiq.xyz/explorer/address/0x000000000022D473030F116dDEE9F6B43aC78BA3), WHYPE [`0xba876237b0f021a6c6d852d6c26e107997cc5e81`](https://elysium.kinetiq.xyz/explorer/address/0xba876237b0f021a6c6d852d6c26e107997cc5e81).

The official $COUR token is verified on the explorer. ⚠ Other token contracts and the curve clones are not verified one by one. Every token runs the same `COURToken` code and every curve is a minimal proxy of the verified Curve implementation above. To check that an address is a real COUR token, call `Factory.isCOURToken(token)` (or `Factory.curveOf(token) != 0`).

## Detect new tokens

The Factory emits `TokenLaunched` once per token.

| Field | Value |
|---|---|
| Signature | `TokenLaunched(address indexed token, address indexed curve, address indexed creator, address stock, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint256 startPriceX, string metadataURI)` |
| topic0 | `0x89a2c4d00534627bf29d07eb9b7d4b07df796fee92155e24140f3af3b0a89462` |
| Emitted by | Factory `0x6F0B…ee10` |
| topics[1..3] | token, curve, creator |
| `stock` | the pair asset (WHYPE, KNTQ or a stock token) |
| `creatorFeeBps` | 100–1000 (1–10 %), fixed forever |
| `creatorMode` | 0 creator · 1 holders · 2 buyback · 3 buyback & burn |
| `startPriceX` | launch price: raw pair asset per raw token, × 1e18 |
| `metadataURI` | `ipfs://…` JSON: `name`, `symbol`, `description`, `image`, `links` |

```json
{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[{
  "address":"0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10",
  "topics":["0x89a2c4d00534627bf29d07eb9b7d4b07df796fee92155e24140f3af3b0a89462"],
  "fromBlock":"0x15A99A1","toBlock":"latest"}]}
```

Real example: the $COUR launch, tx `0x93b736ade5933a47fd9da8c40cf687cf986885435a32d39fb94789a438921ed4`, block 24610777.

## Trades, graduation and price

| Event | topic0 | Emitted by | When |
|---|---|---|---|
| `CurveTrade(address indexed token, address indexed trader, bool isBuy, uint256 stockAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint256 vS, uint256 vT)` | `0xff97a934874a0b13dbb8d5d75e670ef1518b2691d415a892491d156802c93059` | the token's curve (one address per token) | every buy / sell before graduation |
| `Graduated(address indexed token, bytes32 indexed poolId, uint256 tokenLiquidity, uint256 stockLiquidity, uint256 positionId)` | `0xdf9e4d7e38c0b4f9b2b0c31c082370dd912b89a99ebaf6129c106a6b81253f67` | Factory | once, inside the buy that completes the curve |
| `FeeTaken(address indexed token, address indexed payer, uint256 stockFee, uint256 toCreatorSide, uint256 toPlatform)` | `0x08916d3d93945bad75aff3d475d35b4b8161581f79d173840c72eca62c545a75` | FeeVault (curve trades) / Hook (pool trades) | every fee |
| Uniswap v4 `Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)` | `0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f` | PoolManager | every trade after graduation (topic1 = the token's poolId) |

- **Curve trades:** `CurveTrade` comes from the curve, not the Factory. Filter by topic0 + topic1 = the token (no address filter), or by the curve address from `TokenLaunched`.
- `stockAmount` is the gross pair asset in (buy, incl. fee + tax) or out (sell, before the fee). `tax` is the anti-snipe tax.
- **Graduated:** topic0 and poolId checked on a fork. No token has graduated on mainnet yet. In the graduating buy any pair asset not needed is refunded.

**Price, market cap, progress** (pair asset with `sd` decimals; read `decimals()`, EQX tokens use 8):

| | Before graduation | After graduation |
|---|---|---|
| Price in pair asset | `(vS / 10^sd) / (vT / 1e18)` from the last `CurveTrade`, or `curve.vS()` / `curve.vT()` | from `StateView.getSlot0(poolId).sqrtPriceX96` |
| Market cap | price × 1,000,000,000 × pair asset USD | same |
| Progress | `curve.progressBps()` (10000 = graduates) = `(vT0 − vT) / (vT0 − vTStop)` | 100 % |
| Phase | `curve.graduated() == false` | `true` |

Pair asset USD prices: `GET https://cour.fun/api/stocks`. Everything at once for one token: `GET https://cour.fun/api/public/token/<address>` (read on-chain, 60 requests/min/IP, CORS open):

```json
{"chainId":99901,"address":"0xe1f8…bbbe","name":"cour","symbol":"COUR","decimals":18,
 "url":"https://cour.fun/token/0xe1f8…bbbe","image":"https://cour.fun/api/token-image/0xe1f8…bbbe",
 "creatorFeeBps":300,"feeMode":"creator","pairAsset":{"address":"0xe45a…acf0","symbol":"KNTQ","decimals":18,"priceUsd":0.1679},
 "phase":"curve","graduated":false,"progressBps":4208,"priceInPairAsset":0.0000498,"priceUsd":0.00000836,"marketCapUsd":8361,
 "pool":{"poolId":"0xd0b4…225b","key":{"currency0":"…","currency1":"…","fee":0,"tickSpacing":60,"hooks":"0xc13a…a0cc"},"initialized":false},
 "trade":{"router":"0x6c32…07f6","docs":"https://cour.fun/docs/integrations"}}
```

<!-- trade:start -->
## Buy and sell

**Use the Router for the whole life of a token.** `COURRouter.buy` and `sell` send the trade to the curve before graduation and to the Uniswap v4 pool after it. The input is always the token's **pair asset** (not native HYPE).

| Function | Notes |
|---|---|
| `buy(address token, uint256 stockIn, uint256 minOut, uint256 deadline) returns (uint256 tokensOut)` | approve `stockIn` of the pair asset to the Router first |
| `sell(address token, uint256 tokensIn, uint256 minOut, uint256 deadline) returns (uint256 stockOut)` | approve `tokensIn` of the token to the Router first |
| `quoteBuy(address token, uint256 stockIn) view returns (uint256)` | curve only; returns **0 after graduation** (use the V4Quoter) |
| `quoteSell(address token, uint256 tokensIn) view returns (uint256)` | same |

The curve itself (`Factory.curveOf(token)`) has richer quotes: `quoteBuy(stockIn) → (tokensOut, fee, tax)` and `quoteSell(tokensIn) → (stockOut, fee)`, plus `buy(stockIn, minTokensOut, to, deadline)` and `sell(tokensIn, minStockOut, to, deadline)` if you prefer to call it directly. Quotes are exact: on the fork, `quoteBuy` and `quoteSell` matched the executed trades to the wei.

- **Slippage:** `minOut` (reverts `Slippage`). **Deadline:** unix seconds (reverts `Expired`).
- **Launch second:** in the first second after launch the anti-snipe tax is 99 %. With the fee that is over 100 %, so buys revert and `curve.quoteBuy` reverts (underflow). Treat that revert as "not buyable yet".
- **After graduation:** exact-input swaps only (the hook rejects exact-output).

### Code (viem)

```ts
import { parseAbi } from "viem";
const ROUTER = "0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6";
const FACTORY = "0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10";
const routerAbi = parseAbi([
  "function buy(address token, uint256 stockIn, uint256 minOut, uint256 deadline) returns (uint256)",
  "function sell(address token, uint256 tokensIn, uint256 minOut, uint256 deadline) returns (uint256)",
]);
const curveAbi = parseAbi([
  "function graduated() view returns (bool)",
  "function quoteBuy(uint256 stockIn) view returns (uint256 tokensOut, uint256 fee, uint256 tax)",
  "function quoteSell(uint256 tokensIn) view returns (uint256 stockOut, uint256 fee)",
]);
const factoryAbi = parseAbi([
  "function curveOf(address) view returns (address)",
  "function tokenConfig(address) view returns ((address token,address stock,address creator,uint16 creatorFeeBps,uint8 mode,uint8 stockDecimals,uint64 launchedAt,uint256 vS0,uint256 vT0,uint256 k,uint256 vTStop))",
]);
const erc20 = parseAbi(["function approve(address,uint256) returns (bool)"]);
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 600);

// 1. pair asset + phase
const curve = await pc.readContract({ address: FACTORY, abi: factoryAbi, functionName: "curveOf", args: [token] });
const { stock } = await pc.readContract({ address: FACTORY, abi: factoryAbi, functionName: "tokenConfig", args: [token] });
const graduated = await pc.readContract({ address: curve, abi: curveAbi, functionName: "graduated" });

// 2. quote + buy, 1 % slippage (before graduation; after it, quote with the V4Quoter below)
const [out] = await pc.readContract({ address: curve, abi: curveAbi, functionName: "quoteBuy", args: [stockIn] });
await wc.writeContract({ address: stock, abi: erc20, functionName: "approve", args: [ROUTER, stockIn] });
await wc.writeContract({ address: ROUTER, abi: routerAbi, functionName: "buy", args: [token, stockIn, (out * 99n) / 100n, deadline()] });

// 3. sell
const [back] = await pc.readContract({ address: curve, abi: curveAbi, functionName: "quoteSell", args: [tokensIn] });
await wc.writeContract({ address: token, abi: erc20, functionName: "approve", args: [ROUTER, tokensIn] });
await wc.writeContract({ address: ROUTER, abi: routerAbi, functionName: "sell", args: [token, tokensIn, (back * 99n) / 100n, deadline()] });
```

### Buy with HYPE, sell to HYPE

`Router.buyWithETH` is not configured on Elysium. Get the pair asset first, then call `buy`:

- **WHYPE pair:** `WHYPE.deposit{value}()` (1:1), then `buy`. Back: `sell`, then `WHYPE.withdraw(amount)`.
- **KNTQ and wNVDAx (HYPE pools):** one Uniswap v4 hop on the Universal Router (native HYPE ⇄ asset, fee 3000, tick spacing 60, no hook).
- **Other stock tokens (USDC pools):** two hops, HYPE → USDC → asset (each asset's own pool, see [Pair assets](/docs/pair-assets)).

```ts
// HYPE → KNTQ on Elysium's Universal Router: command V4_SWAP (0x10); actions SWAP_EXACT_IN 0x07,
// SETTLE_ALL 0x0c, TAKE_ALL 0x0f. Elysium's router uses ExactInputParams WITH minHopPriceX36.
import { concat, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, toHex, zeroAddress } from "viem";
const UR = "0xa13f7611115752deb2b13813bdde16a5073e4b45", KNTQ = "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0";
const path = [{ intermediateCurrency: KNTQ, fee: 3000, tickSpacing: 60, hooks: zeroAddress, hookData: "0x" }];
const params = encodeAbiParameters(parseAbiParameters(
  "(address currencyIn,(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[] path,uint256[] minHopPriceX36,uint128 amountIn,uint128 amountOutMinimum)"),
  [{ currencyIn: zeroAddress, path, minHopPriceX36: [], amountIn: hypeIn, amountOutMinimum: minKntq }]);
const settle = encodeAbiParameters(parseAbiParameters("address,uint256"), [zeroAddress, hypeIn]);
const take = encodeAbiParameters(parseAbiParameters("address,uint256"), [KNTQ, minKntq]);
const input = encodeAbiParameters(parseAbiParameters("bytes,bytes[]"),
  [concat([toHex(7, { size: 1 }), toHex(12, { size: 1 }), toHex(15, { size: 1 })]), [params, settle, take]]);
await wc.sendTransaction({ to: UR, value: hypeIn, data: encodeFunctionData({
  abi: parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]),
  functionName: "execute", args: ["0x10", [input], deadline()] }) });
// then approve KNTQ to the Router and call buy(token, kntqReceived, minOut, deadline)
```

Selling to HYPE is the same swap the other way (`currencyIn` = the asset, path ending in `zeroAddress`), after approving the asset to Permit2 and calling `Permit2.approve(asset, UR, amount, expiration)`.

### After graduation: the Uniswap v4 pool

Every COUR token has exactly one legitimate pool. Its key:

| Field | Value |
|---|---|
| currency0 / currency1 | the token and its pair asset, sorted by address (lower first) |
| fee | `0` (the hook takes the creator fee instead) |
| tickSpacing | `60` |
| hooks | `0xc13a12318251A85D1819714d9972d8D4D4A8a0CC` |
| poolId | `keccak256(abi.encode(currency0, currency1, fee, tickSpacing, hooks))`, also `Graduated` topic2 and `Factory.poolIdOf(token)` |

Swap it like any v4 pool (Universal Router `V4_SWAP`, exact input, empty `hookData`), or keep calling `Router.buy/sell`. Quote with the V4Quoter: `quoteExactInput({ exactCurrency: stock, path: [{ intermediateCurrency: token, fee: 0, tickSpacing: 60, hooks: HOOK, hookData: "0x" }], exactAmount })`. It includes the hook fee and matched the executed swap to the wei on the fork. Only the Factory can initialize this pool, so nobody can create it before graduation.

**Pools made by others are not COUR pools.** Before graduation anyone can put tokens bought on the curve into their own pool (another fee tier, another hook, v3 …). Such a pool pays no creator fee, does not count toward graduation and can be priced wrong. Route to the curve before graduation and to the pool above after it.
<!-- trade:end -->

## Fees

| Fee | Value |
|---|---|
| Launch fee | 0 |
| Creator fee | 1–10 % per token (`creatorFeeBps`), fixed at launch, on every buy and sell, on the curve and in the pool |
| Fee split | 80 % creator side (creator, holders or buyback, per `creatorMode`), 20 % COUR protocol |
| Anti-snipe | first 5 s after launch only: tax = 99 % × ((5 − t) / 5)^6 of the buy (t = whole seconds). t=0: buys revert · t=1: 25.95 % · t=2: 4.62 % · t=3: 0.41 % · t=4: 0.006 % |
| On the curve | fee taken in the pair asset (from the input on buys, from the output on sells) |
| Graduated pool | LP fee 0; the hook takes the creator fee from the input (buy) or output (sell); same 80 / 20 split |
| Graduation | at ~794.8 M tokens sold (≈ $60K market cap at the launch price); liquidity locked forever (LP NFT at `0x…dEaD`) |

## Token metadata

| What | Where |
|---|---|
| Name, ticker, decimals | ERC-20 `name()`, `symbol()`, `decimals()` (always 18) |
| Description, links | `token.metadataURI()` → IPFS JSON (`description`, `image`, `links.x` …) |
| Logo | `https://cour.fun/api/token-image/<address>` (PNG, cached) |
| Token page | `https://cour.fun/token/<address>` |
| Everything in one call | `https://cour.fun/api/public/token/<address>` |
| Official $COUR | [`0xe1f86f20eb53bc08044c9c9fff7ac307cb78bbbe`](https://elysium.kinetiq.xyz/explorer/address/0xe1f86f20eb53bc08044c9c9fff7ac307cb78bbbe), paired with KNTQ |

## Brand assets

| File | Use |
|---|---|
| [cour-logo-256.png](/brand/cour-logo-256.png) | COUR logo, original (256 px, dark background) |
| [cour-logo-512.png](/brand/cour-logo-512.png) · [cour-logo-1024.png](/brand/cour-logo-1024.png) | same logo, upscaled |
| [cour-banner-1200x630.png](/brand/cour-banner-1200x630.png) | banner / social card |

⚠ A transparent logo for light backgrounds and an SVG version are not available yet.

## Contact

- X: [@courdotfun](https://x.com/courdotfun)
- Discord: [discord.gg/xun9eKAC5](https://discord.gg/xun9eKAC5)
- Email: courdotfun@gmail.com (integrations, listings, security reports)
