// Browser bundle for the v8 port: exposes COUR's tested chain layer (the same modules the
// React app used) as window.COURChain, so public/v8/bridge.js can give v8's buttons real
// transactions without re-implementing ABIs. Built by scripts/build-v8-chain.mjs →
// public/v8/cour-chain.js. Reads go through /api/rpc (lib/chain/client.ts), writes through
// the user's wallet; the network guard (lib/chain/guard.ts) switches/adds the chain first.
import { connect, disconnect, getWallet, onWalletChange } from "@/lib/chain/wallet";
import { loadMarket, quoteTrade } from "@/lib/features/quote";
import { buy, buyWithETH, sell } from "@/lib/features/trade";
import { quoteStock, swapStock } from "@/lib/features/stockswap";
import { isV4Chain, quoteNativeToAsset, nativeToAsset, unwrapNative, wrappedNative, quoteAssetToNative, assetToNative, permitStepsNeeded } from "@/lib/features/v4swap";
import { loadFeeState, claimCreator, claimHolder, executeBuyback, MODE } from "@/lib/features/claims";
import { createToken, launchQuotePull, launchesPaused, randomSalt, uploadImageToIpfs, uploadMetadata, pinataConfigured } from "@/lib/features/launch";
import { friendlyError } from "@/lib/ui/errors";
import { explorerTxUrl, explorerAddressUrl, getChain, findPairAsset, DEFAULT_CHAIN_ID } from "@/lib/chains/registry";
import { toRaw, fromRaw } from "@/lib/ui/format";
import { approveConnection, getClientSession, signOut, siweSignIn } from "@/lib/auth-client";
import { ensureChain, walletChainId } from "@/lib/chain/wallet";

(window as unknown as { COURChain: unknown }).COURChain = {
  DEFAULT_CHAIN_ID,
  connect, disconnect, getWallet, onWalletChange,
  loadMarket, quoteTrade, buy, buyWithETH, sell,
  quoteStock, swapStock,
  isV4Chain, quoteNativeToAsset, nativeToAsset, unwrapNative, wrappedNative, quoteAssetToNative, assetToNative, permitStepsNeeded,
  loadFeeState, claimCreator, claimHolder, executeBuyback, MODE,
  createToken, launchQuotePull, launchesPaused, randomSalt, uploadImageToIpfs, uploadMetadata, pinataConfigured,
  friendlyError, explorerTxUrl, explorerAddressUrl, getChain, findPairAsset,
  toRaw, fromRaw,
  approveConnection, getClientSession, signOut, siweSignIn, ensureChain, walletChainId,
};
