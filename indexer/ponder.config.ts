import { createConfig, factory } from "ponder";
import { getAbiItem } from "viem";

import { COURFactoryAbi } from "./abis/COURFactory";
import { COURFeeVaultAbi } from "./abis/COURFeeVault";
import { COURHookAbi } from "./abis/COURHook";
import { COURRouterAbi } from "./abis/COURRouter";
import { COURCurveAbi } from "./abis/COURCurve";
import { COURTokenAbi } from "./abis/COURToken";
import { PoolManagerAbi } from "./abis/PoolManager";
import {
  CHAIN_ID,
  CHAIN_NAME,
  FACTORY,
  FEE_VAULT,
  HOOK,
  ROUTER,
  POOL_MANAGER,
  START_BLOCK,
} from "./src/addresses";
import { POOL_ID_FILTER } from "./src/poolIds";
import { hyperRpcAlchemyTransport } from "./src/transport";

// Transport routing (see src/transport.ts):
//  • eth_getLogs / getBlockByNumber / getBlockByHash / blockNumber / chainId → Envio HyperRPC
//  • everything else (eth_call state reads) → Alchemy, with auto-fallback from HyperRPC.
// If ENVIO_HYPERRPC_TOKEN is absent we degrade gracefully to Alchemy-only (the
// previous behaviour) so a missing token never breaks the deploy — it just means
// HyperRPC is not used until the token is set.
const alchemyUrl = process.env.PONDER_RPC_URL_4663;
const hyperToken = process.env.ENVIO_HYPERRPC_TOKEN;
const hyperUrl = process.env.ENVIO_HYPERRPC_URL ?? "https://4663.rpc.hypersync.xyz";
// Public RH RPC = last-resort fallback for every method (so one provider failing
// never stalls the indexer). Free + non-archive; fine as a safety net.
const publicUrl = process.env.RH_PUBLIC_RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com";

const rpc =
  alchemyUrl && hyperToken
    ? hyperRpcAlchemyTransport({ hyperUrl, hyperToken, alchemyUrl, publicUrl })
    : alchemyUrl;

// The factory event that announces each new token + its curve clone.
const tokenLaunched = getAbiItem({ abi: COURFactoryAbi, name: "TokenLaunched" });

export default createConfig({
  // `database` is omitted: Ponder uses pglite for dev and reads DATABASE_URL for
  // prod automatically. docker-compose sets DATABASE_URL + runs `ponder start`.
  chains: {
    [CHAIN_NAME]: {
      id: CHAIN_ID,
      rpc,
      // FROZEN config (part of Ponder's build id — changing any of these forces a fresh
      // schema + re-backfill; done here with the cour12 schema). One config serves BOTH phases:
      //  • maxRequestsPerSecond: 50 — Robinhood Chain produces ~10 blocks/s, and Ponder's
      //    realtime engine fetches per block, so a low cap (10) processed only ~4.5 blocks/s →
      //    lag GREW. 50 gives headroom to catch up the realtime gap and then track the tip.
      //    HyperRPC's low tier can't serve this realtime rate, so those calls 429 and the
      //    transport's circuit breaker routes getLogs/blocks to Alchemy (paid, high throughput);
      //    HyperRPC's win is the one-time historical backfill (bulk getLogs), not realtime.
      //  • pollingInterval: 10s — realtime tip-poll frequency.
      //  • ethGetLogsBlockRange: 10_000 — fetch logs in 10k-block spans (COUR filters return
      //    few logs) → ~10x fewer getLogs calls on catch-up.
      maxRequestsPerSecond: 50,
      pollingInterval: 10_000,
      ethGetLogsBlockRange: 10_000,
    },
  },
  contracts: {
    // -------------------------------------------------------- static contracts
    COURFactory: {
      chain: CHAIN_NAME,
      abi: COURFactoryAbi,
      address: FACTORY,
      startBlock: START_BLOCK,
    },
    COURFeeVault: {
      chain: CHAIN_NAME,
      abi: COURFeeVaultAbi,
      address: FEE_VAULT,
      startBlock: START_BLOCK,
    },
    COURHook: {
      chain: CHAIN_NAME,
      abi: COURHookAbi,
      address: HOOK,
      startBlock: START_BLOCK,
    },
    COURRouter: {
      chain: CHAIN_NAME,
      abi: COURRouterAbi,
      address: ROUTER,
      startBlock: START_BLOCK,
    },
    PoolManager: {
      chain: CHAIN_NAME,
      abi: PoolManagerAbi,
      address: POOL_MANAGER,
      startBlock: START_BLOCK,
      // Only index COUR pools (topic filter on the indexed `id`/PoolId), NOT every
      // pool on the chain. Without this, backfill scans millions of chain-wide v4
      // swaps. See src/poolIds.ts (regenerate on new graduations).
      filter: [
        { event: "Swap", args: { id: POOL_ID_FILTER } },
        { event: "ModifyLiquidity", args: { id: POOL_ID_FILTER } },
        { event: "Initialize", args: { id: POOL_ID_FILTER } },
      ],
    },

    // ------------------------------------------------------- dynamic contracts
    // Curve clones: one per launched token. Address comes from TokenLaunched.curve.
    COURCurve: {
      chain: CHAIN_NAME,
      abi: COURCurveAbi,
      startBlock: START_BLOCK,
      address: factory({
        address: FACTORY,
        event: tokenLaunched,
        parameter: "curve",
        startBlock: START_BLOCK,
      }),
    },
    // Launched ERC-20s: indexed for Transfer → holder balances. Address from TokenLaunched.token.
    COURToken: {
      chain: CHAIN_NAME,
      abi: COURTokenAbi,
      startBlock: START_BLOCK,
      address: factory({
        address: FACTORY,
        event: tokenLaunched,
        parameter: "token",
        startBlock: START_BLOCK,
      }),
    },
  },
  // No `blocks:` interval handler. A per-block (or block-interval) handler makes Ponder's
  // realtime engine advance block-by-block, which can't keep up with this ~10 blocks/s chain
  // and inflates RPC cost. Stock-USD is instead valued from a 60s-cached PriceReader read at
  // trade time (src/lib.ts getStockUsdForTrade -> getStockUsdX18), so realtime indexing stays
  // getLogs-range-based and cheap.
});
