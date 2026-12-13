// Elysium (and any chain whose pair assets trade on Uniswap v4): get the pair asset with the native
// coin (HYPE), then buy through COURRouter. The frozen router's buyWithETH is v3-only, so the app
// does it in two steps: (1) WHYPE.deposit for the WHYPE pair, or a Universal Router V4_SWAP
// HYPE → asset (one hop when the asset's pool is HYPE-quoted, HYPE → USDC → asset otherwise);
// (2) router.buy with the amount actually received.
// Encoding verified on an Elysium fork against the deployed Universal Router 0xa13f…4b45: it uses
// the v4-periphery layout WITH minHopPriceX36 (ExactInputParams). All 16 assets swap.
import { encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, concat, toHex, zeroAddress } from "viem";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { guardAction } from "../chain/guard";
import { getChain, findPairAsset, pairAssets } from "../chains/registry";
import { erc20Abi } from "../chain/abi";
import { waitOk, deadlineFrom, DEFAULT_DEADLINE_SECS, type OnPhase } from "./trade";
import type { Hex } from "../data/types";

const UNIVERSAL_ROUTER: Record<number, Hex> = { 99901: "0xa13f7611115752deb2b13813bdde16a5073e4b45" };
const V4_QUOTER: Record<number, Hex> = { 99901: "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5" };
const urAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
const quoterAbi = parseAbi([
  "function quoteExactInput((address exactCurrency,(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[] path,uint128 exactAmount) params) returns (uint256 amountOut, uint256 gasEstimate)",
]);
const wethAbi = parseAbi(["function deposit() payable", "function withdraw(uint256)"]);
const PERMIT2: Hex = "0x000000000022d473030f116ddee9f6b43ac78ba3";
const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);
const erc20ApproveAbi = parseAbi(["function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"]);
const PATH_T = "(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[]";

type PathKey = { intermediateCurrency: Hex; fee: number; tickSpacing: number; hooks: Hex; hookData: Hex };

export function isV4Chain(chainId: number): boolean {
  return !!UNIVERSAL_ROUTER[chainId];
}

export function wrappedNative(chainId: number): Hex | undefined {
  return (getChain(chainId)?.extra as { weth?: Hex } | undefined)?.weth?.toLowerCase() as Hex | undefined;
}

/** v4 path native → asset (registry pool data). */
function pathTo(chainId: number, asset: Hex): PathKey[] {
  const a = findPairAsset(chainId, asset);
  if (!a || a.price.kind !== "v4-recorded") throw new Error("No v4 route for this asset");
  const hop = (cur: Hex, p: { fee: number; tickSpacing: number; hooks: Hex }): PathKey => ({ intermediateCurrency: cur, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks, hookData: "0x" });
  if (a.price.quote === "HYPE") return [hop(a.address, a.price)];
  const w = pairAssets(chainId).find((x) => x.address.toLowerCase() === wrappedNative(chainId));
  if (!w || w.price.kind !== "v4-recorded") throw new Error("No HYPE/USDC route");
  const usdc = (getChain(chainId)?.extra as { usdg?: Hex }).usdg!;
  return [hop(usdc, w.price), hop(a.address, a.price)];
}

/** v4 path asset → native (the reverse of pathTo). */
function pathFrom(chainId: number, asset: Hex): PathKey[] {
  const a = findPairAsset(chainId, asset);
  if (!a || a.price.kind !== "v4-recorded") throw new Error("No v4 route for this asset");
  const hop = (cur: Hex, p: { fee: number; tickSpacing: number; hooks: Hex }): PathKey => ({ intermediateCurrency: cur, fee: p.fee, tickSpacing: p.tickSpacing, hooks: p.hooks, hookData: "0x" });
  if (a.price.quote === "HYPE") return [hop(zeroAddress, a.price)];
  const w = pairAssets(chainId).find((x) => x.address.toLowerCase() === wrappedNative(chainId));
  if (!w || w.price.kind !== "v4-recorded") throw new Error("No HYPE/USDC route");
  const usdc = (getChain(chainId)?.extra as { usdg?: Hex }).usdg!;
  return [hop(usdc, a.price), hop(zeroAddress, w.price)];
}

/** the one-time Permit2 approvals a swap of `asset` → native still needs (labels, for the step list) */
export async function permitStepsNeeded(chainId: number, asset: Hex, owner: Hex, amount: bigint): Promise<string[]> {
  if (asset.toLowerCase() === wrappedNative(chainId)) return [];
  const pc = publicClientFor(chainId), ur = UNIVERSAL_ROUTER[chainId], out: string[] = [];
  const erc = await pc.readContract({ address: asset, abi: erc20ApproveAbi, functionName: "allowance", args: [owner, PERMIT2] });
  if (erc < amount) out.push("Allow Permit2 to move this asset");
  const [amt, exp] = await pc.readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [owner, asset, ur] });
  if (amt < amount || Number(exp) < Math.floor(Date.now() / 1000) + 600) out.push("Allow the Uniswap router (Permit2)");
  return out;
}

/** native wei that `amountIn` of `asset` sells for now (V4Quoter, no gas); WHYPE unwraps 1:1. */
export async function quoteAssetToNative(chainId: number, asset: Hex, amountIn: bigint): Promise<bigint> {
  if (asset.toLowerCase() === wrappedNative(chainId)) return amountIn;
  const { result } = await publicClientFor(chainId).simulateContract({
    address: V4_QUOTER[chainId],
    abi: quoterAbi,
    functionName: "quoteExactInput",
    args: [{ exactCurrency: asset, path: pathFrom(chainId, asset), exactAmount: amountIn }],
  });
  return result[0];
}

/**
 * Pair asset → native HYPE: WHYPE.withdraw, or a Universal Router swap (Permit2: the asset is
 * approved to Permit2 once, then Permit2 → Universal Router; both only when missing).
 * Returns the native amount received (balance difference at the receipt block).
 */
export async function assetToNative(a: { chainId: number; asset: Hex; amountIn: bigint; minOut: bigint; onPhase?: OnPhase; onStep?: (label: string) => void }): Promise<{ hash: Hex; received: bigint }> {
  const pc = publicClientFor(a.chainId);
  if (a.asset.toLowerCase() === wrappedNative(a.chainId)) {
    const g0 = await guardAction({ chainId: a.chainId, to: a.asset, label: "Unwrap" });
    a.onStep?.("Unwrap WHYPE → HYPE");
    const hash0 = await unwrapNative({ chainId: a.chainId, amount: a.amountIn, onPhase: a.onPhase });
    const rc0 = await pc.getTransactionReceipt({ hash: hash0 });
    const gas0 = rc0.gasUsed * rc0.effectiveGasPrice;
    return { hash: hash0, received: (await pc.getBalance({ address: g0.address, blockNumber: rc0.blockNumber })) - (await pc.getBalance({ address: g0.address, blockNumber: rc0.blockNumber - 1n })) + gas0 };
  }
  const ur = UNIVERSAL_ROUTER[a.chainId];
  const g = await guardAction({ chainId: a.chainId, to: ur, label: "Swap to HYPE" });
  const wc = requireWalletClient();
  // Permit2 allowances (one-time per asset)
  const erc = await pc.readContract({ address: a.asset, abi: erc20ApproveAbi, functionName: "allowance", args: [g.address, PERMIT2] });
  if (erc < a.amountIn) {
    a.onStep?.("Allow Permit2 to move this asset");
    a.onPhase?.("approve");
    const h = await wc.writeContract({ address: a.asset, abi: erc20ApproveAbi, functionName: "approve", args: [PERMIT2, (1n << 256n) - 1n], account: g.address, chain: null });
    a.onPhase?.("approving", { hash: h });
    await waitOk(a.chainId, h);
  }
  const [p2amt, p2exp] = await pc.readContract({ address: PERMIT2, abi: permit2Abi, functionName: "allowance", args: [g.address, a.asset, ur] });
  const now = Math.floor(Date.now() / 1000);
  if (p2amt < a.amountIn || Number(p2exp) < now + 600) {
    a.onStep?.("Allow the Uniswap router (Permit2)");
    a.onPhase?.("approve");
    const h = await wc.writeContract({ address: PERMIT2, abi: permit2Abi, functionName: "approve", args: [a.asset, ur, (1n << 160n) - 1n, now + 30 * 86400], account: g.address, chain: null });
    a.onPhase?.("approving", { hash: h });
    await waitOk(a.chainId, h);
  }
  const p = encodeAbiParameters(parseAbiParameters(`(address currencyIn,${PATH_T} path,uint256[] minHopPriceX36,uint128 amountIn,uint128 amountOutMinimum)`), [
    { currencyIn: a.asset, path: pathFrom(a.chainId, a.asset), minHopPriceX36: [], amountIn: a.amountIn, amountOutMinimum: a.minOut },
  ]);
  const settle = encodeAbiParameters(parseAbiParameters("address,uint256"), [a.asset, a.amountIn]);
  const take = encodeAbiParameters(parseAbiParameters("address,uint256"), [zeroAddress, a.minOut]);
  const input = encodeAbiParameters(parseAbiParameters("bytes,bytes[]"), [concat([toHex(0x07, { size: 1 }), toHex(0x0c, { size: 1 }), toHex(0x0f, { size: 1 })]), [p, settle, take]]);
  const data = encodeFunctionData({ abi: urAbi, functionName: "execute", args: ["0x10", [input], deadlineFrom(DEFAULT_DEADLINE_SECS)] });
  a.onStep?.("Swap to HYPE");
  a.onPhase?.("confirm");
  const hash = await wc.sendTransaction({ to: ur, data, value: 0n, account: g.address, chain: null });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  const rc = await pc.getTransactionReceipt({ hash });
  const gas = rc.gasUsed * rc.effectiveGasPrice;
  return { hash, received: (await pc.getBalance({ address: g.address, blockNumber: rc.blockNumber })) - (await pc.getBalance({ address: g.address, blockNumber: rc.blockNumber - 1n })) + gas };
}

/** amount of `asset` (raw) that `amountIn` native wei buys now (V4Quoter, no gas). */
export async function quoteNativeToAsset(chainId: number, asset: Hex, amountIn: bigint): Promise<bigint> {
  if (asset.toLowerCase() === wrappedNative(chainId)) return amountIn; // wrap is 1:1
  const { result } = await publicClientFor(chainId).simulateContract({
    address: V4_QUOTER[chainId],
    abi: quoterAbi,
    functionName: "quoteExactInput",
    args: [{ exactCurrency: zeroAddress, path: pathTo(chainId, asset), exactAmount: amountIn }],
  });
  return result[0];
}

async function balanceAt(chainId: number, token: Hex, who: Hex, block?: bigint): Promise<bigint> {
  return publicClientFor(chainId).readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who], blockNumber: block });
}

/**
 * Turn native HYPE into the pair asset: WHYPE.deposit, or a Universal Router swap with minOut.
 * Returns the amount actually received (balance difference at the receipt block).
 */
export async function nativeToAsset(a: { chainId: number; asset: Hex; amountIn: bigint; minOut: bigint; onPhase?: OnPhase }): Promise<{ hash: Hex; received: bigint }> {
  const pc = publicClientFor(a.chainId);
  const isWrap = a.asset.toLowerCase() === wrappedNative(a.chainId);
  const to = isWrap ? a.asset : UNIVERSAL_ROUTER[a.chainId];
  const g = await guardAction({ chainId: a.chainId, to, label: isWrap ? "Wrap HYPE" : "Swap HYPE" });
  let data: Hex;
  if (isWrap) data = encodeFunctionData({ abi: wethAbi, functionName: "deposit" });
  else {
    const p = encodeAbiParameters(parseAbiParameters(`(address currencyIn,${PATH_T} path,uint256[] minHopPriceX36,uint128 amountIn,uint128 amountOutMinimum)`), [
      { currencyIn: zeroAddress, path: pathTo(a.chainId, a.asset), minHopPriceX36: [], amountIn: a.amountIn, amountOutMinimum: a.minOut },
    ]);
    const settle = encodeAbiParameters(parseAbiParameters("address,uint256"), [zeroAddress, a.amountIn]);
    const take = encodeAbiParameters(parseAbiParameters("address,uint256"), [a.asset, a.minOut]);
    // V4_SWAP: SWAP_EXACT_IN (0x07), SETTLE_ALL (0x0c), TAKE_ALL (0x0f)
    const input = encodeAbiParameters(parseAbiParameters("bytes,bytes[]"), [concat([toHex(0x07, { size: 1 }), toHex(0x0c, { size: 1 }), toHex(0x0f, { size: 1 })]), [p, settle, take]]);
    data = encodeFunctionData({ abi: urAbi, functionName: "execute", args: ["0x10", [input], deadlineFrom(DEFAULT_DEADLINE_SECS)] });
  }
  a.onPhase?.("confirm");
  const hash = await requireWalletClient().sendTransaction({ to, data, value: a.amountIn, account: g.address, chain: null });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  const rc = await pc.getTransactionReceipt({ hash });
  // before/after measured around the receipt's own block (never "latest": the RPC proxy may cache it)
  const received = (await balanceAt(a.chainId, a.asset, g.address, rc.blockNumber)) - (await balanceAt(a.chainId, a.asset, g.address, rc.blockNumber - 1n));
  if (received <= 0n) throw new Error("The swap returned nothing. Please try again.");
  return { hash, received };
}

/** WHYPE → native HYPE (wallet modal "unwrap"). */
export async function unwrapNative(a: { chainId: number; amount: bigint; onPhase?: OnPhase }): Promise<Hex> {
  const w = wrappedNative(a.chainId);
  if (!w) throw new Error("No wrapped native on this network");
  const g = await guardAction({ chainId: a.chainId, to: w, label: "Unwrap" });
  a.onPhase?.("confirm");
  const hash = await requireWalletClient().writeContract({ address: w, abi: wethAbi, functionName: "withdraw", args: [a.amount], account: g.address, chain: null });
  a.onPhase?.("pending", { hash });
  await waitOk(a.chainId, hash);
  return hash;
}
