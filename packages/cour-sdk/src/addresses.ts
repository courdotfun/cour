import type { Address } from "viem";

/** COUR on Elysium (chain 99901). Final contract set, verified on the explorer. Deployment block 22714785. */
export const ELYSIUM = {
  chainId: 99901,
  rpc: "https://rpc.elysium.kinetiq.xyz",
  explorer: "https://elysium.kinetiq.xyz/explorer",
  deployBlock: 22714785n,
  // COUR
  factory: "0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10",
  router: "0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6",
  hook: "0xc13a12318251A85D1819714d9972d8D4D4A8a0CC",
  feeVault: "0x4f07776ccca39C37263f903F817b6F207538BB7D",
  priceReader: "0xB95A3c6296ffb228EC4ce825F29F4CC3D4ACD006",
  curveImpl: "0xa71d3e3F67FDEfd7910A27dB35759F4D1ede2df7",
  graduationImpl: "0xAa76ba8FfE95DaC40eDd0dA2B397eB48C8E46F39",
  // Uniswap v4 on Elysium (third party)
  poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1",
  universalRouter: "0xa13f7611115752deb2b13813bdde16a5073e4b45",
  v4Quoter: "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5",
  stateView: "0x27ed73ae0652fdcf71d6793412a7525f32be9dfe",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  whype: "0xba876237b0f021a6c6d852d6c26e107997cc5e81",
  usdc: "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65",
} as const satisfies Record<string, Address | number | string | bigint>;

/** Graduation pool constants (PoolKeyLib): LP fee 0 (the hook takes the creator fee), tick spacing 60. */
export const POOL_LP_FEE = 0;
export const POOL_TICK_SPACING = 60;

/**
 * Pair assets a COUR token can be paired with, and the Uniswap v4 pool the SDK uses to go
 * HYPE → asset (`quote: "HYPE"` = one hop from native HYPE; `"USDC"` = HYPE → USDC → asset via the
 * WHYPE/USDC pool). WHYPE itself is a 1:1 wrap. Source: script/config/elysium-pairs.json.
 */
export type PairRoute = { symbol: string; address: Address; decimals: number; quote: "HYPE" | "USDC" | "WRAP"; fee: number; tickSpacing: number; hooks: Address };
const Z = "0x0000000000000000000000000000000000000000" as const;
export const PAIR_ASSETS: PairRoute[] = [
  { symbol: "WHYPE", address: "0xba876237b0f021a6c6d852d6c26e107997cc5e81", decimals: 18, quote: "WRAP", fee: 3000, tickSpacing: 60, hooks: Z },
  { symbol: "KNTQ", address: "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0", decimals: 18, quote: "HYPE", fee: 3000, tickSpacing: 60, hooks: Z },
  { symbol: "wNVDAx", address: "0x11265018bf2d5a99fb71efae73ad670203c1df44", decimals: 18, quote: "HYPE", fee: 3000, tickSpacing: 60, hooks: Z },
  { symbol: "wSPYx", address: "0x437c847644ff22cbcf0ea56896aa25504aad93b4", decimals: 18, quote: "USDC", fee: 8388608, tickSpacing: 10, hooks: "0x541b3d6e43e7ceb60250f550466df49e5b98fde3" },
  { symbol: "wQQQx", address: "0x9039ebd84ee2a0e198eb265e692390762995872c", decimals: 18, quote: "USDC", fee: 8388608, tickSpacing: 10, hooks: "0x409c4c55cf32257ac0ba61c4b4ee11ea78097de3" },
  { symbol: "EQQQQ", address: "0x6c4a8a4712c8deb7d14b97a35c6e96d2e83ae1b7", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0xa8add739ae797d29f9d099638c899d1ea4e93de3" },
  { symbol: "EQSPY", address: "0xacc8303c19a7d686339304405e0519fc14f90b87", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0xe02b5cb1176030d9b1d449276d78a88a34957de3" },
  { symbol: "EQNVDA", address: "0x5ceff5c7316067b81b537a9ae011d6882f0a558a", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0x005a4e0cbf74c3f02f112143b3d04f175833bde3" },
  { symbol: "EQTSLA", address: "0x7559191f12413d122493fe43de6d0b4544c6579f", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0x7f66f32a7da585a8d59617a84d98414bc2d1bde3" },
  { symbol: "EQAAPL", address: "0x60f8bf68d4b85cb9079fe68742edad328d35f004", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0x50a5dfee4383d0d5a4dad45077f1f5f412c13de3" },
  { symbol: "EQGOOG", address: "0x3adb8e7a4eda0a1581b59aa168aa5dbcb2880f51", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0xa995db850294e9f8f1147aff59b4edcd47c93de3" },
  { symbol: "EQMETA", address: "0x6a62e27ea23a933990e3b444cc23809314e9991b", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0x82a2dbc9bd75358d2096f9a157bb7fa387b7fde3" },
  { symbol: "EQMSFT", address: "0x05a297057bc92cea0259d87901a65284e2e32026", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0x26cc42082572e71fa1747e7113ff463a751f3de3" },
  { symbol: "EQAMZN", address: "0xa98485140bc6d87c74b5fd59d11f086221cef0bc", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0x9c5dca6557005a06e099bd05fc6c705af627fde3" },
  { symbol: "EQMU", address: "0x85854e22a602fff395240d0739d42e51f542018a", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0xc5ca6d737d9598a7d5ac3f3d24819675f8503de3" },
  { symbol: "EQSPCX", address: "0x8264c91cedfe6cc078116083d5a3e198c16b1898", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0xf14ae20e9a018e5b4b2a549902b2992c3c2c7de3" },
  { symbol: "EQANT", address: "0x529f5b123d6782f0a09f59587bc87d86adc65652", decimals: 8, quote: "USDC", fee: 8388608, tickSpacing: 50, hooks: "0x2ee5c05815c88f837864e7831b3adf9680fd3de3" },
];
/** WHYPE/USDC pool used as the first hop for USDC-quoted assets. */
export const WHYPE_USDC_HOP = { fee: 3000, tickSpacing: 60, hooks: Z } as const;
