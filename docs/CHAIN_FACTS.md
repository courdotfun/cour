# Chain Facts (Robinhood Chain)

Arbitrum Orbit L2, gas token ETH, sub-second blocks (multiple blocks/second → use `block.timestamp`, never block numbers). Explorer: Blockscout (https://robinhoodchain.blockscout.com).

| Item | Value |
|---|---|
| Mainnet chainId | 4663 |
| Testnet chainId | 46630 |
| Testnet RPC | https://rpc.testnet.chain.robinhood.com |
| Mainnet RPC | `.env` `RH_RPC_URL` |

## Mainnet addresses (from spec §2; EIP-55 checksummed)

| Contract | Address |
|---|---|
| v4 PoolManager | 0x8366a39CC670B4001A1121B8F6A443A643e40951 |
| v4 PositionManager | 0x58daec3116aae6D93017bAAea7749052E8a04fA7 |
| v4 StateView | 0xf3334192D15450CDD385C8b70e03F9a6BD9e673b |
| v4 Quoter | 0x8dC178EFb8111bb0973dd9d722ebEFF267C98f94 |
| Universal Router (RH fork) | 0x8876789976DEcbFcbBbE364623c63652Db8c0904 |
| Universal Router 2.1.2 (alt) | 0x204FAca1764B154221e35c0d20aBb3c525710498 |
| Permit2 | 0x000000000022D473030F116dDEE9F6B43aC78BA3 |
| v3 Factory | 0x1f7d7550B1b028f7571E69A784071F0205FD2EfA |
| v3 NonfungiblePositionManager | 0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3 |
| v3 SwapRouter02 | 0xCaf681a66D020601342297493863E78C959E5cb2 |
| v3 QuoterV2 | 0x33e885eD0eC9BF04EcFB19341582AAdCB4c8A9E7 |
| Multicall | 0x282a3c4D320cC7f0d5EaF56b8029e4b88338F0a3 |
| WETH | 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73 |
| USDG (stablecoin) | 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168 |
| NVDA stock token | 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC |
| v3 NVDA/USDG pool (~$3M) | 0xd4EB21209C4D6093f80B5b84f5C45cc093EA14a3 |

## Verified on-chain 2026-10-29 (mainnet, chainId 4663, block ~100.3M)

RPC: `https://rpc.mainnet.chain.robinhood.com` (the public endpoint; the `.env.example` host
`rpc.chain.robinhood.com` is dead — the correct host has `mainnet.`). Verified with `cast`:

- **Code present at every spec address** (PoolManager, PositionManager, StateView, v3 Factory,
  SwapRouter02, Permit2, WETH, USDG, NVDA, NVDA/USDG pool). ✓
- **NVDA** (`0xd060…9EEC`): `decimals()=18`, `symbol()="NVDA"`, `name()="NVIDIA • Robinhood Token"`,
  `totalSupply()=86,899.41e18`, ERC-8056 `uiMultiplier()=1.000775e18`. ✓
- **USDG** (`0x5fc5…d168`): `decimals()=6`, `symbol()="USDG"`. **WETH** `symbol()="WETH"`.
- **NVDA/USDG v3 pool** (`0xd4EB…14a3`): `token0=USDG`, `token1=NVDA`, `fee=500` (0.05%),
  `liquidity=1.811e18`, `slot0.sqrtPriceX96=5.4195e33`, `tick=222674`, `observationCardinality=7200`,
  `observationIndex=4353`. Implied NVDA ≈ **$214** — sane. The canonical NVDA/USDG pool is the fee-500
  tier; the factory also lists NVDA/USDG pools at fee 100/3000/10000.
- **WETH/USDG pools** exist at all four tiers; most liquid is **fee=100**
  (`0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca`, L=1.995e18, token0=WETH). Recorded as `wethUsdgPool`
  in `script/config/rh-mainnet.json` for the buyWithETH route (WETH -(100)- USDG -(500)- NVDA).
- **PositionManager** (`0x58da…4fA7`): `name()="Uniswap v4 Positions NFT"`, `symbol()="UNI-V4-POSM"`,
  `nextTokenId()=4,057,600`, `poolManager()` and `permit2()` match the config. The vendored v4-periphery
  `PositionManager` ABI (nextTokenId / modifyLiquidities / ownerOf / getPositionLiquidity) matches the
  live contract — the graduation mint path (§2.3) targets the real contract.
- Spec addresses for `NVDA` and `NVDA/USDG pool` corrected to EIP-55 checksums.
- **TODO (not blocking the NVDA-only closed test):** enumerate the other canonical stock tokens
  (TSLA/AAPL/SPY/…) and their v3 USDG pools from `PoolCreated` events and add to the allowlist config.

### Stock-token enumeration (2026-12-10) — method + current blocker

Script: `app/scripts/enumerate-stocks.mjs` — scans v3 Factory (`0x1f7d…2EfA`) `PoolCreated`
events filtered to token0/token1 ∈ {USDG, WETH}, then verifies each candidate on-chain
(`decimals`, `symbol`, ERC-8056 `uiMultiplier`, pool `liquidity`) and prefers candidates with
≥2 fee-tier pools (real RH stock tokens are issued with multiple tiers; junk community tokens
have one). Price math verified: NVDA tick 222674 → $213.73 (≈ the recorded ~$214).

**Blocker (full history not enumerated in-session):** the chain is extremely pool-dense
(>50k USDG/WETH pools; a single 8M-block filtered `eth_getLogs` exceeds HyperRPC's 50k-result
cap and viem's 10MB body cap, and HyperRPC `getLogs` is slow server-side over wide ranges —
that workload is HyperSync's job). The available Envio token has **HyperRPC** access but **not
HyperSync** (403 "token does not have access to this product"). So the registry
(`app/lib/data/stockRegistry.ts`) currently ships **NVDA only** (verified). To expand: obtain a
HyperSync-enabled Envio token (fast path) or run the getLogs script to completion offline, then
add the passing tokens here + to the registry.

## EVM / transient storage — CANCUN CONFIRMED

The live v4 **PoolManager** (`0x8366…0951`) uses transient storage (TSTORE/TLOAD) extensively and is
deployed and actively used on mainnet (the NVDA/USDG pool has `observationIndex=4353` of a 7200-slot
ring — i.e. it has been swapped against many times). A contract that requires Cancun transient storage
could not function otherwise, so **Cancun / transient storage is supported on Robinhood Chain.** The
COUR `ReentrancyGuardTransient` guards and v4-core both rely on this. (A dedicated TSTORE/TLOAD probe is
also run on the anvil fork during the deploy rehearsal.)

## Quirks honoured

- Robinhood Universal Router's v4 struct has an extra `minHopPriceX36` field → COUR core never uses it; `COURRouter` and `COURFeeVault` swap against the PoolManager directly via `unlock`.
- Stock tokens are ERC-20 + ERC-8056; all COUR accounting uses **raw** amounts. Decimals are read via `decimals()`, never assumed (tested 6/8/18).
- Stock tokens may be paused → only transfers/claims revert transiently; accrual accounting never corrupts.

---

# Chain Facts (Elysium, chainId 99901) — COUR v1 live, v2 design input

Gas token HYPE. RPC `https://rpc.elysium.kinetiq.xyz` (public, rate limited). Explorer (Blockscout):
`https://elysium.kinetiq.xyz/explorer`. Uniswap addresses: Uniswap/contracts `deployments/99901.md` (official),
recorded in `script/config/elysium.json`.

## Uniswap v4 / Permit2 — re-checked on-chain 2026-12-17 (block ~26.63M, read-only `cast`)

| Contract | Address | Check |
|---|---|---|
| PoolManager | `0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1` | code 24,009 B; `protocolFeeController() = 0x0` (no protocol fee today); `owner() = 0xA9aE0c5eb238a519b7f5Af27415eb6Dd0744Da8D` (can set a controller later) |
| PositionManager | `0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518` | `poolManager()` = PoolManager ✓; selectors present in bytecode: `modifyLiquidities` `0xdd46508f`, **`modifyLiquiditiesWithoutUnlock` `0x4afe393c`** (needed for in-swap graduation), `nextTokenId` `0x75794a3c` |
| StateView | `0x27ed73ae0652fdcf71d6793412a7525f32be9dfe` | code 3,531 B |
| V4Quoter | `0x379f556c5a748bd7cc9baf0f7a344094ac1814f5` | code 6,118 B; `poolManager()` = PoolManager ✓ |
| Universal Router | `0xa13f7611115752deb2b13813bdde16a5073e4b45` | code 24,380 B (official; command set / version still to confirm before v2 SDK work) |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | code 9,152 B (canonical) |

## COUR v1 (tag `elysium-v1`) — LIVE, never modified by v2

Source of truth: `deployments/99901.json` = `app/lib/chain/deployment-99901.json` = `docs/INTEGRATION_KIT.md`.

| Contract | Address |
|---|---|
| Factory | `0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10` |
| Router | `0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6` |
| Hook | `0xc13a12318251A85D1819714d9972d8D4D4A8a0CC` |
| FeeVault | `0x4f07776ccca39C37263f903F817b6F207538BB7D` |
| PriceReaderV4 | `0xB95A3c6296ffb228EC4ce825F29F4CC3D4ACD006` |
| Curve impl / GraduationImpl | `0xa71d3e3F67FDEfd7910A27dB35759F4D1ede2df7` / `0xAa76ba8FfE95DaC40eDd0dA2B397eB48C8E46F39` |

State read 2026-12-17: Factory `owner() = 0xBfD4F1E813A0287918517e2f8F2B57884bD7c488`, `pendingOwner() = 0`,
`launchesPaused() = false`, `launchAllowlistEnabled() = false`, start/grad MC 4,000 / 60,000 USD, `minRefLiqUsd = 5,000`.
FeeVault `owner()` and `treasury()` = `0xBfD4…c488`.

**Factory `0x597e0FE5254FBeA0EE7C9b8345Aa98AD6fb68383` — label: unknown to the owner, NOT used by the app.**
Listed in `docs/ELYSIUM_DEPLOY_PLAN.md` (deploy table, with Router/FeeVault/PriceReader/Hook `0x4CFa…`, `0x9aA5…`, `0x7487…`,
`0xdd96…`). Origin traced read-only on 2026-12-18 (Blockscout `getcontractcreation` + git history; no call to the contract):
- created in tx `0x82fe52b6ea8f21b469df6af1728ab53cb49db40224103dcf0bd5dc52ab304264`, block 22,575,274,
  **2026-12-11 17:26:14 UTC**, by the COUR deployer `0x79024445A8C532ec460Da587a7008815858c8eD4` (the same deployer that
  created the live set);
- the live Factory `0x6F0B…ee10` was created by the same deployer ~4 h later (tx `0xdcb8f71e…cd2c7`, block 22,715,065,
  2026-12-11 21:37:56 UTC);
- git: `26a8a53` marks "old 99901 set DEPRECATED" (that first set used the keeper-based PriceReader) and `a6410ed`
  "FINAL set live on 99901 (PriceReaderV4 spot) … old set paused". The deploy-plan line "DeployCore: … Factory `0x82fe52b6…4264`"
  is this creation tx hash.
- Conclusion: the **first Elysium deployment (keeper PriceReader), superseded the same day by the PriceReaderV4 set, launches
  paused, ownership never handed over** (owner = deployer, read on 2026-12-17 before the "no calls" instruction).
  The old-Factory close-out (`setLaunchesPaused(true)`) targets `0x6F0B…ee10` only.

## Pair / quote assets with v4 routes

`script/config/elysium-pairs.json` (17 routes): WHYPE `0xba87…5e81` (18 dec, vs USDC), KNTQ `0xe45a…acf0` (18, vs HYPE),
wNVDAx/wSPYx/wQQQx (18), EQ stock tokens EQNVDA/EQTSLA/EQAAPL/EQGOOG/EQMETA/EQMSFT/EQAMZN/EQMU/EQSPCX/EQANT/EQSPY/EQQQQ (**8 dec**,
vs USDC, pools with their own dynamic-fee hooks). USDC `0xb47c…0b65` (6 dec) is the USD-stable leg.
