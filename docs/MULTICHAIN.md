# COUR — multi-chain (indexer + app)

Status 2026-12-10: **Robinhood Chain (4663) ACTIVE**, **Elysium (99901) PREPARED / INACTIVE**
(no COUR contracts; shown as "Coming soon"; every action on it is blocked).
Same mechanism on every chain (launch → curve → graduation, creator fee 1–10% with the
80/20 four-mode split, anti-snipe, initial buy, buy/sell). Only the network and its
**pair assets** differ. "Pair asset" is the internal generic name; UI labels stay Stock/Token.

## 1. Where chains are defined (single sources of truth)
| Layer | File | What |
|---|---|---|
| App | `app/lib/chains/registry.ts` | chain id/key/name, RPC, explorer, COUR contracts, pair assets (+ price source), extra addresses, `active` flag |
| Indexer (handlers + API) | `hyperindex/src/chains.ts` | per-chain addresses, start block, HyperSync URL, RPC env name, `active` |
| Indexer (data sources) | `hyperindex/config.yaml` | `chains:` entries (`skip: true` = prepared/inactive) |
| Contracts | `deployments/<chainId>.json` | deploy output (registry reads `deployments/4663.json` via `app/lib/chain/deployment.json`) |

Nothing else may hardcode a chainId or a COUR address (components/features resolve via the registry).

## 2. Indexer (Envio HyperIndex, `hyperindex/`)
- Per-chain entities: `disable_default_cross_chain: true` → every table has `chain_id`, PK `(id, chain_id)`.
- REST API (`hyperindex/server/api.mjs`) = Ponder's shapes + `chainId` on every row + optional
  `?chainId=` filter on every endpoint (default all chains). `/status` keyed by chain `key`.
- `/chains`, `/ready` (all active chains ≤ `READY_MAX_LAG_S`), `/lag-history` (24h gate).
- HyperSync endpoints: Robinhood `https://robinhood.hypersync.xyz`, Elysium `https://elysium.hypersync.xyz`
  (both verified with our `ENVIO_API_TOKEN`, 2026-12-10).
- HyperSync **Free** = 15,000 units/60 s, 1,000 per query (~15 queries/min, shared by ALL
  chains and all tools using the token). Each active chain costs ~2 queries per fetch round →
  `block_throttle` per chain must keep the total under budget (see `config.yaml`). Adding a
  second active chain on Free likely requires a higher throttle or the Starter tier.

## 3. App (`app/`)
- **Network guard** (`app/lib/chain/guard.ts`) before every on-chain action:
  wallet live chainId == session chainId == target chainId, else switch/add network and
  re-sign SIWE, else block. The tx UI shows the network badge + exact target contract (`TxTarget`).
- **SIWE bound to (wallet, chainId)**: `/api/auth/verify` accepts only LIVE registry chains
  and checks the domain; the session JWT carries `chainId`; `chainChanged` / `accountsChanged`
  invalidate the session (`app/lib/auth-client.ts`).
- **Header network chip** = v8 `.net-menu` driven by the registry; selecting a chain switches
  the wallet and signs for that chain; inactive chains are not selectable ("Coming soon").
- **API chain filter**: `?chainId=` on `/api/stocks`, `/api/search`, and `/api/ix/*` (proxied to the indexer).
- **App DB** (`app/db/schema.ts`): `chain_id` on `profiles`, `follows`, `token_updates`.
  - EXPAND (done, migration `0001_multichain_expand`, applied 2026-12-10): `chain_id DEFAULT 4663`
    + unique indexes `(chain_id, address)` / `(chain_id, follower, target)` / index `(chain_id, token)`.
    Writes use the session's chainId and target the `(chain_id, …)` unique index.
  - CONTRACT (do when the 2nd chain goes live): drop the old single-column PKs
    (`profiles_pkey(address)`, `follows_follower_target_pk`) and promote the unique indexes to PKs,
    so the same address can have a row per chain. `stock_snapshots` (monitor-owned) is keyed by
    token address, which is already chain-specific; add `chain_id` there together with a monitor change.

## 4. Add / activate a chain — checklist
Prerequisites (all must be TRUE before writing any config):
1. Uniswap v4 **PoolManager**, **PositionManager**, **Permit2** deployed and verified on the chain.
2. Pair assets: ERC-20s with an **on-chain USD price source** (liquid v3 pool vs a USD stable/WETH,
   TWAP-capable) that `PriceReader` can read.
3. Block explorer (for links + verification), reliable RPC (archive for `eth_call` effects), HyperSync support
   (`https://<id>.hypersync.xyz` or a named endpoint).
4. A Safe (2-of-3) on that chain for ownership; owners funded for gas.
Then:
5. Deploy COUR (`script/DeployCore.s.sol`) → `deployments/<id>.json`. (Contracts are frozen at
   `audit-freeze-v1`; a new chain deploys the SAME bytecode.) Hand ownership to the chain's Safe.
6. Indexer: fill `hyperindex/src/chains.ts` (addresses, startBlock, `active: true`) and the chain's
   `config.yaml` entry (contract addresses, `start_block`, `block_throttle`), set `skip: false`, add
   `ENVIO_RPC_URL_<id>` to the Railway service. Re-check the HyperSync budget (§2). Deploy.
7. Verify: `node hyperindex/scripts/verify-onchain.mjs` against that chain's RPC; `/status` shows the chain.
8. App: in `app/lib/chains/registry.ts` set `contracts`, `pairAssets`, `rpcUrl`, `explorer`, `active: true`.
   Run the DB CONTRACT step (§3). `RPC_URL_<id>` on Vercel for server reads.
9. Launch allowlist / StockSet for the chain's pair assets via that chain's Safe (user signs).

## 5. Elysium (99901) — current state
Prepared only: registry entry (`active: false`, `contracts: null`), indexer registry entry (zero
addresses, `active: false`), `config.yaml` chain with `skip: true`. HyperSync reachable. **No
contracts deployed; prerequisites 1–4 not yet verified.** Do not deploy without the user.
