# Elysium (99901) — deploy plan + record

> **DEPLOYED 2026-12-12** (owner go-ahead). Contracts are live and verified, configured with WHYPE.
> Ownership is **still with the deployer** until the owner's MetaMask address is known. See §8.
> The app keeps Elysium **inactive** (`registry.active=false`) until §5 steps 8–9 are done.

Prepared 2026-12-11. Nothing was deployed and no transaction was sent on Elysium. All facts
below were checked on-chain (RPC `https://rpc.elysium.kinetiq.xyz`) or from official sources.

## 0. Verdict
**Technically deployable, NOT ready to launch.** Uniswap v4 (our frozen contracts' hard
dependency) is officially deployed on Elysium, so **no contract change / re-audit is needed**.
But the pair-asset side is weak:
- the only pair asset with an on-chain USD price source is **WHYPE**, and its reference pool is
  shallow: **~$5.6K of real balances** (~2,616 USDC + ~48.1 WHYPE). Our `minRefLiqUsd` guard
  measures **in-range virtual** liquidity, which reads **~$155.8K** for this pool, so the $50K
  guard PASSES even though real depth is thin. A thin reference pool is cheaper to push around
  (we read a 30-min TWAP, which helps, but it doesn't remove the risk);
- **kHYPE**, **stock tokens** (wNVDAx, wSPYx, EQNVDA), and **KNTQ** have no usable liquid v3
  pool against USDC/WHYPE → **not usable** (§3);
- a **COUR token does not exist** on any chain (§3).

Recommendation: keep Elysium **inactive** until (a) the WHYPE/USDC reference pool has real depth
(e.g. ≥ $50K actual balances), or you explicitly accept the thin-pool risk, and (b) HyperSync is
upgraded to **Starter** (the Free quota is shared with Robinhood). The deploy itself is cheap and
scripted (§5–§6).

## 1. Chain facts (verified)
| Item | Value | How verified |
|---|---|---|
| Chain | Elysium (Kinetiq) — Arbitrum Orbit L2 settling to HyperEVM; gas token **HYPE** (18 dec) | chainlist + RPC |
| chainId | **99901** (testnet 99801) | `eth_chainId` = 99901 |
| RPC | `https://rpc.elysium.kinetiq.xyz` | live, head ≈ 21.74M, timestamps current |
| Explorer | `https://elysium.kinetiq.xyz/explorer` | links used by Uniswap's official deployment file |
| Explorer API (verification) | `https://elysium.kinetiq.xyz/explorer/api` — **Etherscan-compatible** (`getabi`/`getsourcecode` return verified Uniswap sources) | probed |
| HyperSync | `https://elysium.hypersync.xyz` (also `99901.hypersync.xyz`) — works with our token | `/height` |
| EVM | Cancun-capable (v4 PoolManager needs TSTORE; it's deployed) → our `evm_version = "cancun"` OK | code present |
| Gas price | ~0.503 gwei (2026-12-11) | `eth_gasPrice` |
| HYPE price | ≈ $62.86 (WHYPE/USDC 0.05% spot) | slot0 |

## 2. Uniswap + infra (official: Uniswap/contracts `deployments/99901.md`) — all have bytecode
| Contract | Address |
|---|---|
| v4 PoolManager | `0xe2e105d3f7209a9da11f83ccf3e7398a753823f1` |
| v4 PositionManager | `0x1d1c51b9d07fd27d36412a2b66cc23d19eb3e518` |
| v4 Quoter | `0x379f556c5a748bd7cc9baf0f7a344094ac1814f5` |
| v4 StateView | `0x27ed73ae0652fdcf71d6793412a7525f32be9dfe` |
| Universal Router | `0xa13f7611115752deb2b13813bdde16a5073e4b45` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |
| v3 Factory | `0x1707327f626496a7b5b3872e7e4d2879df7d7a9f` |
| v3 NonfungiblePositionManager | `0xf025e0fe9e331a0ef05c2ad3c4e9c64b625cda6f` |
| v3 SwapRouter02 | `0x2d01411773c8c24805306e89a41f7855c3c4fe65` |
| v3 QuoterV2 | `0x204faca1764b154221e35c0d20abb3c525710498` |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` |
| CREATE2 deployer (hook mining) | `0x4e59b44847b379578588920cA78FbF26c0B4956C` |
| **Safe v1.4.1** singleton / L2 / ProxyFactory / FallbackHandler / MultiSendCallOnly | `0x41675C09…461a` / `0x29fcB43b…C762` / `0x4e1DCf7A…ec67` / `0xfd0732Dc…Ec99` / `0x9641d764…02e2` — canonical, all present |

**Not used — Elysium has no Safe (K2, 2026-12-11); listed for reference only.** `app.safe.global` support for 99901 is unverified → plan to drive the Safe like on Robinhood
(`script/safe/` + EIP-712 signing in MetaMask).

## 3. Pair assets
v3 pools on Elysium enumerated via HyperSync (597 pools from the official v3 Factory), real
balances read on-chain.

| Asset | Address | Dec | Price source | Usable? |
|---|---|---|---|---|
| **WHYPE** (wrapped HYPE) | `0xba876237b0f021a6c6d852d6c26e107997cc5e81` | 18 | WHYPE/USDC v3 0.05% `0xda1d723b149736fd1d33373d5596612070c9efbc`, cardinality 1800, 30-min observe OK; real ~$5.6K, in-range virtual ~$155.8K | **Yes (thin)**: the only one |
| USDC (USD-stable role, PriceReader `usdg`) | `0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65` | 6 | quote asset | quote only |
| USDT | `0x4eaab2a347aaefd7f676fb400f27fb0f6ddacccc` | **18** (unusual) | USDT/USDC pools ~$1.2K | No |
| kHYPE (Kinetiq staked HYPE) | `0x248888d396a546a69a188f3deb476964e581e9d0` | 18 | only v3 pool kHYPE/WHYPE 0.01% is **empty** | **No** |
| KNTQ "Kinetiq Governance Token" | `0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0` | 18 | no WHYPE/USDC liquidity (only exotic pairs) | **No** (confirm the official address with Kinetiq) |
| KNTQ "Kinetiq Token" | `0xd9218d7570b577de77f2a10ca99697b99169c7bb` | 18 | 950M tokens vs empty WHYPE side, looks like an **imitation** | **No** |
| Stock tokens: wNVDAx `0x11265018…df44`, wSPYx `0x437c8476…93b4`, EQNVDA `0x5ceff5c7…558a` | — | — | paired only with memecoins (~0.1 token) or empty | **No** |
| COUR token | — | — | **does not exist** on any chain | Needs your decision (separate launch/tokenomics) |

App-side gap: when the pair asset **is** the wrapped native (WHYPE), the frozen router's
`buyWithETH` has no path to route (`ethInPath` would be WHYPE→WHYPE). The app must offer
"wrap HYPE → WHYPE, then buy" as two transactions. That's app work only, no contract change.

## 4. What was prepared (no deploy)
- `script/config/elysium.json`: every address above + pair asset + launch params (marked DRAFT).
- `script/01_DeployCore.s.sol`: now **chain-parameterised** (`COUR_DEPLOY_CONFIG`), aborts if the
  config chainId ≠ RPC chainId, writes `deployments/<chainId>.json`. Robinhood default unchanged.
- `script/02b_ConfigurePairAsset.s.sol`: generic post-deploy config (wrapped-native/USD pool,
  pair asset + reference pool, optional ETH-in path, deployer allowlisted, **production** launch
  params from the config).
- App registry `app/lib/chains/registry.ts`: Elysium filled (RPC, explorer, HYPE, Uniswap
  periphery, WHYPE candidate) and still **inactive** (`active:false`, `contracts:null`, not launchable).
- HyperIndex: `src/chains.ts` + `config.yaml` Elysium entry still `skip: true`, with activation notes.
- Full rehearsal on a LOCAL anvil fork of Elysium (chainId 99901): see §6b.

## 5. Deploy checklist (when you decide to go)
Owner = you, run from your machine; nothing here runs without you.
1. **Decide** the pair-asset question (§0/§3): accept WHYPE with its thin reference pool, wait
   for liquidity, or obtain an official KNTQ/kHYPE/stock pool with real depth.
2. **HyperSync Starter** active (shared quota; see `docs/INDEXER_LAG.md` numbers).
3. **Deployer**: fresh key generated 2026-12-11 → `0x79024445A8C532ec460Da587a7008815858c8eD4`
   (key only in the gitignored `.env` as `ELYSIUM_DEPLOYER_PK`). Owner funds it with **1 HYPE**
   (deploy ≈ 0.01 HYPE at today's gas; 100× buffer for L1 posting-fee spikes + configure + handover).
4. **Owner = the owner's MetaMask EOA — NO Safe on Elysium (decision K2, 2026-12-11).** No Safe
   deploy, no per-signer HYPE.
5. Dry-run then deploy:
   ```
   COUR_DEPLOY_CONFIG=script/config/elysium.json forge script script/01_DeployCore.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz            # dry-run
   COUR_DEPLOY_CONFIG=script/config/elysium.json forge script script/01_DeployCore.s.sol --rpc-url ... --broadcast --verify \
     --verifier etherscan --verifier-url https://elysium.kinetiq.xyz/explorer/api --etherscan-api-key any
   COUR_DEPLOY_CONFIG=script/config/elysium.json forge script script/02b_ConfigurePairAsset.s.sol --rpc-url ... --broadcast
   ```
   (Verify one contract first; if the explorer rejects the Etherscan verifier, use
   `--verifier blockscout --verifier-url https://elysium.kinetiq.xyz/explorer/api`.)
6. Smoke on Elysium (launch tiny token from the allowlisted deployer, buy/sell, graduation path on
   a fork first — reuse `app/test/e2e-wallet/*` with `--chain-id 99901`).
7. Hand ownership to the owner's EOA (two-step: deployer `transferOwnership(EOA)` → **you call
   `acceptOwnership()` from MetaMask** on each Ownable2Step contract). Allowlist decision at launch.
8. Indexer: fill `hyperindex/src/chains.ts` + `config.yaml` (start_block from
   `deployments/99901.json`, `block_throttle`), set `skip:false`/`active:true`, deploy.
9. App: registry `contracts` from `deployments/99901.json`, WHYPE `launchable:true`,
   `active:true`; implement the wrap-HYPE buy step; run the DB **contract** migration
   (`docs/MULTICHAIN.md` §3); e2e on a 99901 fork; deploy.
10. Open the Elysium allowlist only when you sign it (same as Robinhood).

## 6. Cost estimate
| Item | Estimate |
|---|---|
| Core deploy + configure + handover (Safe gas no longer needed, K2) | ≈ 20.6M gas (Robinhood actuals: DeployCore 19.69M, configure 0.39M, Safe 0.31M, handover 0.18M) × ~0.503 gwei ≈ **0.0104 HYPE ≈ $0.65**; fund **1 HYPE** for safety |
| Contract verification | free (explorer API) |
| HyperSync | **Starter ≈ $70/month** (required: Free 15 q/min is shared with Robinhood, which already uses ~7.6 q/min) |
| RPC for eth_call effects | public RPC works; a paid Elysium RPC (QuickNode/Chainstack/Alchemy list 99901) recommended for prod |

## 6b. Rehearsal on a local Elysium fork (2026-12-11) — ALL OK
Run on `anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901` with a dev key; every
transaction stayed on the local fork (nothing sent to Elysium; fork artifacts deleted afterwards).
| Step | Result |
|---|---|
| `01_DeployCore` with `COUR_DEPLOY_CONFIG=script/config/elysium.json` | ✅ ONCHAIN EXECUTION COMPLETE & SUCCESSFUL — hook mined via the CREATE2 deployer; est. **25.88M gas** |
| `02b_ConfigurePairAsset` | ✅ 0.33M gas — `stockAllowed(WHYPE)=true`, `stockUsd(WHYPE)=$62.93`, **`refLiquidityUsd=$155,729`** (> $50K guard although real balances ≈ $5.6K), allowlist ON |
| Wrap HYPE → WHYPE, `createToken` (pair WHYPE, 1% fee, CREATOR) | ✅ token + curve deployed |
| `router.buy` 2 WHYPE (after the 5 s anti-snipe window) / `router.sell` 50% | ✅ / ✅ |
| Buy 350 WHYPE → **graduation** (v4 pool on Elysium's official PoolManager with the COUR hook, LP via PositionManager/Permit2 → burned) | ✅ `graduated=true`, poolId `0x6474…512a` |
| Post-graduation `router.buy` 1 WHYPE / `router.sell` 1M tokens on the v4 pool | ✅ +1,043,052 tokens / ✅ +0.939 WHYPE |
Conclusion: the frozen contracts work unchanged on Elysium. The open issues are economic (thin
reference pool) and product ones (pair-asset choice, wrap step), not technical.
Gas estimate updated: ≈ 26.2M gas (deploy 25.88M + configure 0.33M) + handover ≈ 0.2M → at
0.503 gwei ≈ **0.0134 HYPE (~$0.85)**; fund 1 HYPE.

## 7. What you need to prepare / decide
- **Decision:** pair asset & risk acceptance (WHYPE thin pool) — or wait for liquidity.
- **Decision:** what "token COUR" means (doesn't exist; new token = separate design/legal).
- **Official addresses** from Kinetiq for KNTQ/kHYPE if you want them as pair assets, plus
  their intended liquidity (a deep v3 pool vs USDC or WHYPE is required by PriceReader).
- **Funds:** 1 HYPE for the deployer (`0x79024445A8C532ec460Da587a7008815858c8eD4`); a little HYPE
  in the owner's MetaMask for `acceptOwnership` gas. No Safe (K2).
- **HyperSync Starter** subscription before activation.
- **Legal:** geo/eligibility for a new chain + its assets.

## 8. Deployment record (2026-12-12)
Source = tag `audit-freeze-v1` (`git diff audit-freeze-v1 -- src foundry.toml remappings.txt` empty),
solc 0.8.26, via_ir, 44444444 runs, cancun. Deployer `0x79024445A8C532ec460Da587a7008815858c8eD4`
(funded 1 HYPE by the owner). Addresses: `deployments/99901.json`.

| Contract | Address | Verified |
|---|---|---|
| COURFactory | `0x597e0FE5254FBeA0EE7C9b8345Aa98AD6fb68383` | ✅ |
| COURRouter | `0x4CFa30Eac33Ef40B4651d83E39909dC614CdDa84` | ✅ |
| COURFeeVault | `0x9aA52E110eA7Eb891748a8CB1fefc31D8CB7F096` | ✅ |
| COURPriceReader | `0x7487993bdf078eE04d6b23bbC01a4C81C4477431` | ✅ |
| COURHook | `0xdd9655036E0c2C34346387c41962ee112dB4A0cC` | ✅ |
| COURCurve (impl) | `0xEDEedb52CD940c245fFba878AabF716547649C48` | ✅ |
| GraduationImpl | `0xCC586C8E1Bc2F6008a4A72411d6869B88470FAc2` | ✅ |

Verification: `bash deployments/verify-99901.sh` (**blockscout** verifier against
`https://elysium.kinetiq.xyz/explorer/api`. The etherscan verifier refuses without a key).

Transactions (all status 1), blocks 22,575,146–22,576,102:
- DeployCore: PriceReader `0x91540759…df97`, FeeVault `0x8dba6628…be58`, Curve `0xf92b6e9f…cc7e`,
  GraduationImpl `0x3540ebec…3480`, Hook `0xc1c46cc0…32c3`, Factory `0x82fe52b6…4264`,
  Router `0xd9b72d80…d7b3`, FeeVault wire `0x46df640d…b987`, PriceReader wire `0x2538aba0…047d`.
- ConfigurePairAsset: bumpCardinality `0xd70396ef…d357`, setWethUsdgPool `0xbe2366ab…2142`,
  setStock(WHYPE) `0x3e8911f8…eb75`, setLaunchAllowlist(deployer) `0x72622092…6ce0`,
  setLaunchParams `0xc683536b…737e`.
Full hashes: `broadcast/01_DeployCore.s.sol/99901/run-latest.json`, `broadcast/02b_…/99901/run-latest.json`.

State after deploy (read on-chain): owner of Factory/PriceReader/FeeVault/Router = deployer,
pendingOwner = 0; `launchAllowlistEnabled = true` (deployer only); `launchesPaused = false`;
`stockAllowed(WHYPE) = true`; FeeVault `treasury` = deployer. Deployer balance 0.990 HYPE
(deploy + configure cost ≈ 0.010 HYPE).

### Handover (pending: owner's MetaMask address)
1. `bash script/elysium/handover.sh 0xOWNER`: setTreasury(owner), allowlist **open**
   (`setLaunchAllowlistEnabled(false)`, deployer removed), `transferOwnership(owner)` ×4.
2. Owner opens `script/elysium/accept.html` (MetaMask, file://) → `acceptOwnership()` ×4.
3. `bash script/elysium/handover.sh 0xOWNER --sweep`: checks owner() on all 4, sends the
   remaining HYPE to the owner. Then delete `ELYSIUM_DEPLOYER_PK` from `.env`.
