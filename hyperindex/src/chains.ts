// Per-chain deployment registry for the HyperIndex indexer (multi-chain).
//
// Single source of truth for protocol addresses PER CHAIN inside the indexer. Every
// handler resolves addresses through `chainCfg(chainId)` — nothing is hardcoded to one
// chain. To add a chain: see docs/MULTICHAIN.md (add an entry here + a `chains:` entry in
// config.yaml, then flip `skip: false`).
//
// Addresses are lowercase (config.yaml sets `address_format: lowercase`, so every address
// HyperIndex hands to handlers is lowercase too; comparisons are plain string equality).

export type Hex = `0x${string}`;

export interface ChainCfg {
  id: number;
  /** Stable key used in API output (`/status`, `chainName`). */
  key: string;
  name: string;
  /** false = prepared in config but not indexed (config.yaml `skip: true`). */
  active: boolean;
  startBlock: number;
  hypersyncUrl: string;
  /** Env var holding the (archive-capable) RPC used for eth_call effects. */
  rpcEnv: string;
  /** Public RPC — last-resort fallback for eth_call effects. */
  publicRpc?: string;
  factory: Hex;
  feeVault: Hex;
  hook: Hex;
  router: Hex;
  priceReader: Hex;
  poolManager: Hex;
}

const ZERO: Hex = "0x0000000000000000000000000000000000000000";

/** Rehearsal-only env override (lowercased); production never sets these. */
const ov = (k: string, d: Hex): Hex => ((process.env[k] || d).toLowerCase() as Hex);

export const CHAINS: Record<number, ChainCfg> = {
  // Robinhood Chain — LIVE. Mirrors deployments/4663.json.
  4663: {
    id: 4663,
    key: "robinhood",
    name: "Robinhood Chain",
    // the Elysium-only service (E1/E2) runs with ENVIO_SKIP_4663=true (config.yaml skip)
    active: process.env.ENVIO_SKIP_4663 !== "true",
    startBlock: Number(process.env.ENVIO_START_BLOCK_4663 || 106215255),
    hypersyncUrl: "https://robinhood.hypersync.xyz",
    rpcEnv: "ENVIO_RPC_URL_4663",
    publicRpc: "https://rpc.mainnet.chain.robinhood.com",
    factory: ov("ENVIO_FACTORY_4663", "0x771a90ff8e9be8dc9091494d9466c35d162c0f4c"),
    feeVault: ov("ENVIO_FEE_VAULT_4663", "0x69263a34bebdef24db3384bfdf9c52794b3a0c76"),
    hook: ov("ENVIO_HOOK_4663", "0xd516b7f1f5f8556b731c5eaa1f0b0e19b080a0cc"),
    router: ov("ENVIO_ROUTER_4663", "0x835afd54f9ba20b18b6807b44886123e85a586f9"),
    priceReader: ov("ENVIO_PRICE_READER_4663", "0xf7c914e7b7580a7653dcc3b7574bf041f615e359"),
    poolManager: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
  },
  // Elysium — PREPARED, NOT ACTIVE. COUR is not deployed there yet; COUR addresses stay zero
  // until deployment (docs/ELYSIUM_DEPLOY_PLAN.md). Uniswap v4 PoolManager on Elysium (official):
  // 0xe2e105d3f7209a9da11f83ccf3e7398a753823f1 — fill poolManager + the rest from
  // deployments/99901.json after the deploy, set active: true, and flip config.yaml skip:false.
  99901: {
    id: 99901,
    key: "elysium",
    name: "Elysium",
    active: true,
    startBlock: Number(process.env.ENVIO_START_BLOCK_99901 || 22714785),
    hypersyncUrl: "https://elysium.hypersync.xyz",
    rpcEnv: "ENVIO_RPC_URL_99901",
    publicRpc: "https://rpc.elysium.kinetiq.xyz",
    factory: ov("ENVIO_FACTORY_99901", "0x6f0b7f6d5818998b0000eeed4d1fefbed7cbee10"),
    feeVault: ov("ENVIO_FEE_VAULT_99901", "0x4f07776ccca39c37263f903f817b6f207538bb7d"),
    hook: ov("ENVIO_HOOK_99901", "0xc13a12318251a85d1819714d9972d8d4d4a8a0cc"),
    router: ov("ENVIO_ROUTER_99901", "0x6c3229f0bc33bd8d3709c0215d62bbf099c907f6"),
    priceReader: ov("ENVIO_PRICE_READER_99901", "0xb95a3c6296ffb228ec4ce825f29f4cc3d4acd006"),
    poolManager: "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1",
  },
};

export function chainCfg(chainId: number): ChainCfg {
  const c = CHAINS[chainId];
  if (!c) throw new Error(`[cour-hx] unknown chainId ${chainId} — add it to src/chains.ts`);
  return c;
}

export function activeChains(): ChainCfg[] {
  return Object.values(CHAINS).filter((c) => c.active);
}

export const DEAD: Hex = "0x000000000000000000000000000000000000dead";
export { ZERO };

/** Addresses never counted as "holders" for a token on `chainId` (protocol plumbing). */
export function isExcludedHolder(chainId: number, addr: string, tokenCurve?: string | null): boolean {
  const a = addr.toLowerCase();
  const c = CHAINS[chainId];
  if (a === ZERO || a === DEAD) return true;
  if (c && (a === c.factory || a === c.feeVault || a === c.hook || a === c.router || a === c.poolManager)) {
    return true;
  }
  if (tokenCurve && a === tokenCurve.toLowerCase()) return true;
  return false;
}
