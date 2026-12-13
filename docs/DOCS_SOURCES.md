# Docs sources — where every number on cour.fun/docs comes from

Docs content: `app/lib/docs/v2.ts` (Markdown) · diagrams: `app/public/docs-app.js`.
"Live" = read on Elysium mainnet on 12 Dec 2026 with `cast call` against the final set (`deployments/99901.json`).

| Number in the docs | Value | Source |
|---|---|---|
| Supply | 1,000,000,000 (18 dec) | `src/libraries/Constants.sol` `TOTAL_SUPPLY` |
| Start market cap | $4,000 | live `Factory.startMcUsd()` = 4000 (default `Constants.START_MC_USD`) |
| Graduation market cap | $60,000 | live `Factory.gradMcUsd()` = 60000 (`GRAD_MC_USD`) |
| Price × at graduation | 15 | `Constants.Q_NUM / Q_DEN`; recomputed from vT0/vTStop = 15.00 |
| vT0 / vTStop | 1,071,428,571.43 / 276,641,667.59 | curve config of COINK (indexer `/token/0x564b…c1a3`: `vT0`, `vTStop`) — identical for every token at these params |
| Tokens sold at graduation | 794,786,904 (79.5 %) | vT0 − vTStop |
| Pair value paid in at graduation | ≈ $12,313 | vS0·(vT0/vTStop − 1) with vS0 = $4,000/1e9·vT0 (constant product), before fees |
| Creator fee range | 1–10 % | `CREATOR_FEE_MIN_BPS = 100`, `CREATOR_FEE_MAX_BPS = 1000` |
| Fee split | 80 % / 20 % | `CREATOR_SHARE_BPS = 8000`, `PLATFORM_SHARE_BPS = 2000`; `COURFeeVault.notify` |
| Initial buy cap | 50 % of supply | `MAX_INITIAL_BUY_TOKENS = TOTAL_SUPPLY / 2` |
| Initial buy cannot graduate | — | `COURCurve` `InitialBuyTooLarge` when `r.graduates && !allowGraduation` |
| Initial buy: fee yes, tax no | — | `COURCurve.sol` comment line 95 + `chargeTax=false` for the factory path; COINK launch buy paid 0.0003 WHYPE fee (CurveTrade event) |
| Launch fee | 0 | `LAUNCH_FEE = 0`; live `setLaunchParams(…, 0)` |
| Anti-snipe | 5 s, 99 % × ((5−t)/5)⁶ | `LAUNCH_TAX_WINDOW = 5`, `LAUNCH_TAX_START_BPS = 9900`, `LaunchTax.taxBps` (POW 6, DEN 5⁶) |
| Anti-snipe table (1–4 s) | 25.95 / 4.62 / 0.41 / 0.006 % | 99·(4/5)⁶, 99·(3/5)⁶, 99·(2/5)⁶, 99·(1/5)⁶ |
| Tax split like fee | — | `COURCurve.sol` `feeTotal = feeUsed + taxUsed` → `notify`; hook `fee += LaunchTax.taxOn` |
| Pool after graduation | full range, tick spacing 60, LP fee 0 | `POOL_TICK_SPACING = 60`, `POOL_LP_FEE = 0`, `GraduationImpl` |
| LP NFT burned | `0x…dEaD` | `Constants.DEAD`; `Graduated` event `positionId = 0` |
| Dust to protocol | — | `GraduationImpl.sol:116` `creditPlatform` |
| Hook fee after graduation | creator fee on every swap | `COURHook` beforeSwap (buy, from input) / afterSwap (sell, from output) |
| Minimum pool depth for a launch | $5,000 | live `Factory.minRefLiqUsd()` = 5000 (`script/config/elysium.json`) |
| Cross-check | 3 % | `script/config/elysium-pairs.json` `maxDevBps = 300`; `PriceReaderV4` |
| Freeze / external source | per asset | `PriceReaderV4.setFrozen / setExternalSource` |
| Minimum buyback | $50 | live `FeeVault.minBuybackUsd()` = 50 (`DEFAULT_MIN_BUYBACK_USD`) |
| Holders not eligible | curve, PoolManager, Router, vault, 0x…dEaD, 0x0 | `COURFeeVault._eligible` |
| Fee-recipient handover | 2 steps | `setFeeRecipient` → `acceptFeeRecipient` |
| Owner / treasury | `0xBfD4F1E813A0287918517e2f8F2B57884bD7c488` | live `owner()` on 4 contracts, `FeeVault.treasury()` (evidence `docs/evidence/2026-12-12/elysium-handover-verified.txt`) |
| Contract addresses, deploy block | 22714785 | `deployments/99901.json` → `app/lib/chain/deployment-99901.json` |
| Pair assets (17), decimals, quote | table on /docs/pair-assets | `app/lib/chains/elysium-pairs.json` (generated from `script/config/elysium-pairs.json`) |
| Elysium network data | chain 99901, RPC, explorer | `app/lib/chains/registry.ts` |
| Slippage 1 % | — | app: `SLIPPAGE_BPS = 100` (`public/v8/bridge.js`) |
| API endpoints | list on /docs/api | `app/app/api/ix/[...path]/route.ts` allowlist + `app/app/api/*` routes; `trader=` filter in `hyperindex/server/api.mjs` |
| HYPE price in the curve diagram | live | `/api/stocks` (WHYPE) — shown only when available |
| Security status | internal review only | repo: tests, fork tests, `docs/evidence/2026-12-12/slither-price-reader-v4.txt`, `audit-price-reader-v4.md` (internal) |
