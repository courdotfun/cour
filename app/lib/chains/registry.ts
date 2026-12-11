// Multi-chain registry — the ONLY place chain ids, contract addresses, pair assets,
// explorers and RPCs are defined for the app. Components and features must resolve
// everything through here (no hardcoded chainId / addresses elsewhere).
//
// Same COUR mechanism on every chain (launch → curve → graduation, creator fee 1–10%
// with the 80/20 four-mode split, anti-snipe, initial buy, buy/sell). Only the network
// and its PAIR ASSETS differ. "Pair asset" is the generic internal name for what the UI
// calls a Stock (Robinhood stock tokens) — a chain may pair with other assets.
//
// Robinhood Chain (4663) is the only ACTIVE chain. Elysium (99901) is PREPARED: listed so
// the network menu can show it honestly as "Coming soon", but it has no COUR contracts
// and every action on it is blocked. Activating a chain = docs/MULTICHAIN.md.
import deploymentJson from "../chain/deployment.json";
import elyDeployJson from "../chain/deployment-99901.json";
import elyPairsJson from "./elysium-pairs.json";

export type Hex = `0x${string}`;

export interface CourContracts {
  factory: Hex;
  feeVault: Hex;
  hook: Hex;
  router: Hex;
  priceReader: Hex;
  poolManager: Hex;
  positionManager: Hex;
}

/** On-chain USD price source for a pair asset (read by /api/stocks + PriceReader). */
export type PriceSource =
  | { kind: "v3-twap"; pool: Hex; quote: "USDG" | "USDC" | "WETH"; quoteDecimals: number; feeTier: number }
  /** Elysium: v4 pool recorded by COURPriceReaderV4 (launch price); display reads the pool spot */
  | { kind: "v4-recorded"; poolId: Hex; quote: "USDC" | "HYPE"; quoteDecimals: number; assetIs0: boolean; fee: number; tickSpacing: number; hooks: Hex };

export interface PairAsset {
  symbol: string;
  name: string;
  address: Hex;
  decimals: number;
  /** UI label family: "stock" renders as Stock/Token in the UI. */
  kind: "stock";
  /** Can be used as the pairing asset for a NEW launch (mirrors the on-chain allowlist). */
  launchable: boolean;
  price: PriceSource;
}

export interface ChainConfig {
  id: number;
  /** stable slug (indexer `/status` key, URLs, localStorage) */
  key: string;
  name: string;
  /** subtitle in the network menu */
  tagline: string;
  active: boolean;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  /** official public RPC — for wallet_addEthereumChain only (reads go through /api/rpc). */
  rpcUrl: string;
  explorer: { name: string; url: string };
  /** second explorer (shown as an extra link where there is room); optional */
  explorerAlt?: { name: string; url: string };
  /** null = COUR not deployed on this chain yet. */
  contracts: CourContracts | null;
  pairAssets: PairAsset[];
  /** well-known non-COUR addresses used by the UI */
  extra: Partial<Record<"usdg" | "weth" | "v3SwapRouter02" | "v3QuoterV2" | "v4Quoter" | "v4StateView" | "nativeUsdPool", Hex>>;
}

const d = deploymentJson as Record<string, any>;
// Official PUBLIC RPC — only handed to wallets (wallet_addEthereumChain). The browser never reads
// through it: all app reads go via the same-origin proxy /api/rpc (server-side upstreams, paid keys
// stay server-only). Never put a keyed URL here or in any NEXT_PUBLIC_* variable.
const ROBINHOOD_RPC = "https://rpc.mainnet.chain.robinhood.com";

type ElyDeploy = { factory?: Hex; feeVault?: Hex; hook?: Hex; router?: Hex; priceReader?: Hex; poolManager?: Hex; positionManager?: Hex; block?: number };
const ELY = elyDeployJson as unknown as ElyDeploy;
const ELY_NAMES: Record<string, string> = {
  WHYPE: "HYPE (wrapped)", KNTQ: "Kinetiq", wNVDAx: "NVIDIA xStock", wSPYx: "S&P 500 xStock", wQQQx: "Nasdaq 100 xStock",
  EQQQQ: "Nasdaq 100 (EQX)", EQSPY: "S&P 500 (EQX)", EQNVDA: "NVIDIA (EQX)", EQTSLA: "Tesla (EQX)", EQAAPL: "Apple (EQX)",
  EQGOOG: "Alphabet (EQX)", EQMETA: "Meta (EQX)", EQMSFT: "Microsoft (EQX)", EQAMZN: "Amazon (EQX)", EQMU: "Micron (EQX)",
  EQSPCX: "SpaceX (EQX)", EQANT: "Anthropic (EQX)",
};
type ElyRoute = { symbol: string; asset: Hex; decimals: number; poolId: Hex; quoteSymbol: "USDC" | "HYPE"; assetIs0: boolean; fee: number; tickSpacing: number; hooks: Hex };
const ELY_PAIRS: PairAsset[] = (elyPairsJson as unknown as { routes: ElyRoute[] }).routes.map((r) => ({
  symbol: r.symbol,
  name: ELY_NAMES[r.symbol] ?? r.symbol,
  address: r.asset.toLowerCase() as Hex,
  decimals: r.decimals,
  kind: "stock" as const,
  launchable: !!ELY.factory,
  price: { kind: "v4-recorded" as const, poolId: r.poolId, quote: r.quoteSymbol, quoteDecimals: r.quoteSymbol === "USDC" ? 6 : 18, assetIs0: r.assetIs0, fee: r.fee, tickSpacing: r.tickSpacing, hooks: r.hooks },
}));

export const CHAINS: readonly ChainConfig[] = [
  {
    id: 4663,
    key: "robinhood",
    name: "Robinhood Chain",
    tagline: "Stock Tokens and community tokens",
    active: true,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrl: ROBINHOOD_RPC,
    explorer: { name: "Robin Etherscan", url: "https://robin.etherscan.io" },
    explorerAlt: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" },
    contracts: {
      factory: d.factory,
      feeVault: d.feeVault,
      hook: d.hook,
      router: d.router,
      priceReader: d.priceReader,
      poolManager: d.poolManager,
      positionManager: d.positionManager,
    },
    // Only NVDA is on the on-chain launch allowlist today (docs/CHAIN_FACTS.md).
    pairAssets: [
      {
        symbol: "NVDA",
        name: "NVIDIA",
        address: d.nvda,
        decimals: 18,
        kind: "stock",
        launchable: true,
        price: { kind: "v3-twap", pool: d.nvdaUsdgPool, quote: "USDG", quoteDecimals: 6, feeTier: 500 },
      },
    ],
    // docs/CHAIN_FACTS.md (verified on-chain): Uniswap periphery used for quotes.
    extra: {
      usdg: d.usdg,
      weth: d.weth,
      v3SwapRouter02: "0xCaf681a66D020601342297493863E78C959E5cb2",
      v3QuoterV2: "0x33e885eD0Ec9bF04EcfB19341582aADCb4c8A9E7",
      v4Quoter: "0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94",
      v4StateView: "0xF3334192D15450CdD385c8B70e03f9A6bD9E673b",
      nativeUsdPool: "0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca", // WETH/USDG 0.01% (native ETH price)
    },
  },
  {
    // Kinetiq's Elysium (Arbitrum Orbit L2 settling to HyperEVM; gas = HYPE). Facts verified
    // on-chain 2026-12-11 — see docs/ELYSIUM_DEPLOY_PLAN.md. COUR is deployed (2026-12-12,
    // deployments/99901.json) but stays inactive here until handover + indexer + wrap step (§5).
    id: 99901,
    key: "elysium",
    name: "Elysium",
    tagline: "HYPE, KNTQ and stock tokens",
    // live as soon as lib/chain/deployment-99901.json holds the FINAL set (scripts/sync-elysium.mjs)
    active: !!ELY.factory,
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrl: "https://rpc.elysium.kinetiq.xyz",
    explorer: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/explorer" },
    contracts: ELY.factory
      ? { factory: ELY.factory, feeVault: ELY.feeVault!, hook: ELY.hook!, router: ELY.router!, priceReader: ELY.priceReader!, poolManager: ELY.poolManager!, positionManager: ELY.positionManager! }
      : null,
    // 17 pair assets (script/config/elysium-pairs.json): WHYPE, KNTQ, 3 xStocks, 12 EQX stocks.
    // launchable mirrors the Factory's stockAllowed (activated by the owner in admin.html).
    pairAssets: ELY_PAIRS,
    extra: {
      usdg: "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65", // USDC (USD-stable role)
      weth: "0xba876237b0f021a6c6d852d6c26e107997cc5e81", // WHYPE (wrapped-native role)
      v3SwapRouter02: "0x2d01411773c8c24805306e89a41f7855c3c4fe65",
      v3QuoterV2: "0x204faca1764b154221e35c0d20abb3c525710498",
      v4Quoter: "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5",
      v4StateView: "0x27ed73ae0652fdcf71d6793412a7525f32be9dfe",
      nativeUsdPool: "0xda1d723b149736fd1d33373d5596612070c9efbc", // WHYPE/USDC 0.05% (native HYPE price)
    },
  },
];

/** E1/E2 (2026-12-12): Elysium is the default and only network shown unless
 *  NEXT_PUBLIC_ENABLE_ROBINHOOD=true. Falls back to Robinhood while the final Elysium set is not
 *  deployed yet (lib/chain/deployment-99901.json empty). */
export const ROBINHOOD_ENABLED = process.env.NEXT_PUBLIC_ENABLE_ROBINHOOD === "true" || !ELY.factory;
export const DEFAULT_CHAIN_ID = ROBINHOOD_ENABLED ? 4663 : 99901;
/** chains the UI may show (switcher, docs, footer): Robinhood hidden in Elysium mode */
export const VISIBLE_CHAIN_IDS: number[] = ROBINHOOD_ENABLED ? [4663, 99901] : [99901];

export function getChain(chainId: number): ChainConfig | undefined {
  return CHAINS.find((c) => c.id === chainId);
}

export function requireChain(chainId: number): ChainConfig {
  const c = getChain(chainId);
  if (!c) throw new Error(`Unsupported network (chainId ${chainId})`);
  return c;
}

/** Active chain with deployed contracts, or throw a user-facing error. */
export function requireActiveChain(chainId: number): ChainConfig & { contracts: CourContracts } {
  const c = requireChain(chainId);
  if (!c.active || !c.contracts) throw new Error(`${c.name} is not live on COUR yet`);
  return c as ChainConfig & { contracts: CourContracts };
}

export function activeChains(): ChainConfig[] {
  return CHAINS.filter((c) => c.active && c.contracts);
}

export function isActiveChainId(chainId: unknown): chainId is number {
  return typeof chainId === "number" && activeChains().some((c) => c.id === chainId);
}

export const defaultChain = (): ChainConfig & { contracts: CourContracts } => requireActiveChain(DEFAULT_CHAIN_ID);

export function pairAssets(chainId: number): PairAsset[] {
  return getChain(chainId)?.pairAssets ?? [];
}

export function launchablePairAssets(chainId: number): PairAsset[] {
  return pairAssets(chainId).filter((a) => a.launchable);
}

export function findPairAsset(chainId: number, symbolOrAddress: string): PairAsset | undefined {
  const s = symbolOrAddress.toLowerCase();
  return pairAssets(chainId).find((a) => a.symbol.toLowerCase() === s || a.address.toLowerCase() === s);
}

export function explorerTxUrl(chainId: number, hash: string): string {
  const c = getChain(chainId);
  return c?.explorer.url ? `${c.explorer.url}/tx/${hash}` : "";
}
export function explorerAddressUrl(chainId: number, addr: string): string {
  const c = getChain(chainId);
  return c?.explorer.url ? `${c.explorer.url}/address/${addr}` : "";
}

/** Parse an optional ?chainId= query value: undefined = all chains, NaN/inactive = null. */
export function parseChainIdParam(v: string | null | undefined): number | undefined | null {
  if (v === null || v === undefined || v === "" || v === "all") return undefined;
  const n = Number(v);
  return Number.isInteger(n) && getChain(n) ? n : null;
}
