// Stock tokens (pair assets such as EQNVDA, wNVDAx) bought / sold with native HYPE on Uniswap v4 through the
// Universal Router (lib/features/v4swap.ts: one hop for HYPE-quoted pools, HYPE → USDC → asset otherwise; WHYPE is a
// 1:1 wrap). Quotes: the official V4Quoter.
import type { Hex } from "../data/types";
import { assetToNative, nativeToAsset, quoteAssetToNative, quoteNativeToAsset } from "./v4swap";
import type { OnPhase } from "./trade";

export type StockSide = "buy" | "sell";

/** Exact-input quote: buy = native in → stock out; sell = stock in → native out. */
export async function quoteStock(chainId: number, stock: Hex, side: StockSide, amountIn: bigint): Promise<bigint> {
  return side === "buy" ? quoteNativeToAsset(chainId, stock, amountIn) : quoteAssetToNative(chainId, stock, amountIn);
}

export async function swapStock(a: { chainId: number; stock: Hex; side: StockSide; amountIn: bigint; minOut: bigint; deadlineSecs?: number; onPhase?: OnPhase }): Promise<Hex> {
  const r =
    a.side === "buy"
      ? await nativeToAsset({ chainId: a.chainId, asset: a.stock, amountIn: a.amountIn, minOut: a.minOut, onPhase: a.onPhase })
      : await assetToNative({ chainId: a.chainId, asset: a.stock, amountIn: a.amountIn, minOut: a.minOut, onPhase: a.onPhase });
  a.onPhase?.("done", { hash: r.hash });
  return r.hash;
}
