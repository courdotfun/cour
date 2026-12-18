# Price routes (COURPriceReader) — internal

Internal document. A route gives a pair asset a USD price **for launches only**: a launch with that asset starts at
the contract's USD start market cap ($4,000). Trades, fees, graduation and buybacks never read the PriceReader.
Pair assets without a route are launched with the creator's start market cap in that asset ("USD unavailable", D6).

## Live routes (mainnet, PriceReader `0x68b8158366DC8eBE25D03C54c3dc0c090E00d04e`)

| Asset | Price pool | Cross-check | Set (tx) |
|---|---|---|---|
| WHYPE | native HYPE / USDC 0.30 %, no hook | — | deploy, block 27,276,878 |
| KNTQ | native HYPE / KNTQ 0.30 %, no hook | KNTQ / USDC dynamic-fee pool, hook `0xe41d…fde3`, max deviation 3 % | `0x3f81f811…e5`, block 27,334,320 |
| wNVDAx | native HYPE / wNVDAx 0.30 %, no hook | — | `0x30e6f6a7…7f`, block 27,334,178 |
| EQSPCX | EQSPCX / USDC dynamic-fee pool, hook `0xf14a…7de3` | — | `0x767144be…49`, block 27,334,482 |

Owner decision 2026-12-19: route KNTQ; wNVDAx and EQSPCX were also sent (36 s apart) and the owner chose to **keep**
them (option a), with monitoring. All four verified on a mainnet fork: a launch with the asset is USD-priced and starts
at $4,000.00 (`app/scripts/route-apply-check.mjs VERIFY_LIVE=1`). Survey that informed the choice (contract depth +
real cost of a 10 % move): `docs/evidence/2026-12-19/route-survey.json` (`app/scripts/route-survey.mjs`).

## Rules of the contract that matter operationally

- **A route cannot be removed.** `setRoute` can only point it at another pool.
- **Fail closed.** If a routed asset cannot be priced (depth < `minRefLiqUsd` = $5,000, cross-check deviation, frozen),
  the Factory **refuses** launches with it — it never falls back to "USD unavailable".
- **Freeze** (`setFrozen(asset, true)`) = launches with that asset refused; unfreeze restores the route. It is an
  emergency brake, not a removal. admin.html → "Freeze / unfreeze a price route" (type the symbol to unlock).
- Price = the pool's **spot** (no TWAP): moving it shifts the start market cap of launches made at that moment only.

## Finding: the third-party hooks are upgradeable proxies (2026-12-19)

The EQSPCX price pool hook `0xf14ae20e9a018e5b4b2a549902b2992c3c2c7de3` and the KNTQ cross-check pool hook
`0xe41df35e1f2eb36ced3639bc817fd2a03afdfde3` are both **100-byte EIP-1967 proxies** pointing to the **same
implementation** `0xbb1776161aadf73702ca1d2b5dfd44332b5e2ddf` (20,403 bytes; admin slot empty → upgrade logic lives in
the implementation, UUPS-style). Whoever controls that implementation can change the behaviour of BOTH pools at once
without the hook address changing. Consequences: the EQSPCX price and the KNTQ cross-check could move or fail →
launches with EQSPCX / KNTQ refused (fail closed) or priced off a changed pool.

Baselines (block 27,340,326): proxy code hash `0x570238f1…52cfec` (both), implementation code hash
`0xf4e7623a…1655de`.

## Monitoring (Railway service `monitor`, `ROUTE_WATCH=1`, every 5 min — `monitor/src/routeWatch.ts`)

| Check | Alert |
|---|---|
| depth of every route leg (`legDepthUsd`, the contract's metric) < $20,000 / < $10,000 | WARN / CRITICAL |
| `tryUsd(asset)` fails (launches with the asset refused now) | CRITICAL |
| route frozen | WARN |
| proxy code, implementation slot or implementation code of a watched hook changed | CRITICAL — message carries `oldImplementation → newImplementation` |
| new PriceReader admin event (RouteSet / FrozenSet / CrossCheckSet / ExternalSourceSet) | WARN |

Alert delivery: Telegram (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` on the monitor service, set by the owner); without
them alerts are only in the Railway logs. The owner decides any freeze in admin.html.
