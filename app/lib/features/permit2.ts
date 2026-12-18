// Permit2 + Universal Router plumbing shared by every swap in the app (COUR token buys/sells and pair-asset swaps).
// The official Uniswap Universal Router pulls tokens through Permit2: (1) ERC-20 approve(Permit2) once per asset,
// (2) Permit2.approve(asset, Universal Router) — both only when missing.
import { encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, concat, toHex } from "viem";
import { publicClientFor } from "../chain/client";
import { requireWalletClient } from "../chain/wallet";
import { requireActiveChain } from "../chains/registry";
import type { Hex } from "../data/types";
import type { OnPhase } from "./trade";

export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);
const erc20ApproveAbi = parseAbi(["function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"]);
export const universalRouterAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

/** labels of the one-time approvals a swap of `amount` `asset` still needs (for the step list) */
export async function permitStepsNeeded(chainId: number, asset: Hex, owner: Hex, amount: bigint): Promise<string[]> {
  const { contracts } = requireActiveChain(chainId);
  const pc = publicClientFor(chainId);
  const out: string[] = [];
  const erc = (await pc.readContract({ address: asset, abi: erc20ApproveAbi, functionName: "allowance", args: [owner, contracts.permit2] })) as bigint;
  if (erc < amount) out.push("Allow Permit2 to move this asset");
  const [amt, exp] = await pc.readContract({ address: contracts.permit2, abi: permit2Abi, functionName: "allowance", args: [owner, asset, contracts.universalRouter] });
  if (amt < amount || Number(exp) < Math.floor(Date.now() / 1000) + 600) out.push("Allow the Uniswap router (Permit2)");
  return out;
}

/** Sends the missing approvals (ERC-20 → Permit2, Permit2 → Universal Router) and waits for each. */
export async function ensurePermit2(a: { chainId: number; asset: Hex; owner: Hex; amount: bigint; onPhase?: OnPhase; onStep?: (label: string) => void }): Promise<void> {
  const { contracts } = requireActiveChain(a.chainId);
  const pc = publicClientFor(a.chainId);
  const wc = requireWalletClient();
  const wait = async (hash: Hex) => {
    a.onPhase?.("approving", { hash });
    const r = await pc.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw Object.assign(new Error("Approval reverted"), { hash });
  };
  const erc = (await pc.readContract({ address: a.asset, abi: erc20ApproveAbi, functionName: "allowance", args: [a.owner, contracts.permit2] })) as bigint;
  if (erc < a.amount) {
    a.onStep?.("Allow Permit2 to move this asset");
    a.onPhase?.("approve");
    await wait(await wc.writeContract({ address: a.asset, abi: erc20ApproveAbi, functionName: "approve", args: [contracts.permit2, (1n << 256n) - 1n], account: a.owner, chain: null }));
  }
  const now = Math.floor(Date.now() / 1000);
  const [amt, exp] = await pc.readContract({ address: contracts.permit2, abi: permit2Abi, functionName: "allowance", args: [a.owner, a.asset, contracts.universalRouter] });
  if (amt < a.amount || Number(exp) < now + 600) {
    a.onStep?.("Allow the Uniswap router (Permit2)");
    a.onPhase?.("approve");
    await wait(await wc.writeContract({ address: contracts.permit2, abi: permit2Abi, functionName: "approve", args: [a.asset, contracts.universalRouter, (1n << 160n) - 1n, now + 30 * 86400], account: a.owner, chain: null }));
  }
}

export interface PoolKey {
  currency0: Hex;
  currency1: Hex;
  fee: number;
  tickSpacing: number;
  hooks: Hex;
}

/**
 * Universal Router calldata for ONE exact-input swap in one v4 pool: V4_SWAP (0x10) with SWAP_EXACT_IN_SINGLE (0x06),
 * SETTLE_ALL (0x0c), TAKE_ALL (0x0f). Layout = the vendored v4-periphery ExactInputSingleParams WITH
 * minHopPriceX36 (verified against the Elysium Universal Router on a fork). The router uses the extreme price
 * limit, which COUR buys require (PriceLimitNotSupported otherwise); protection = amountOutMinimum.
 */
export function encodeSingleSwap(a: { key: PoolKey; zeroForOne: boolean; amountIn: bigint; minOut: bigint; deadline: bigint }): Hex {
  const [cin, cout] = a.zeroForOne ? [a.key.currency0, a.key.currency1] : [a.key.currency1, a.key.currency0];
  const params = encodeAbiParameters(
    parseAbiParameters("((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 amountIn,uint128 amountOutMinimum,uint256 minHopPriceX36,bytes hookData)"),
    [{ poolKey: a.key, zeroForOne: a.zeroForOne, amountIn: a.amountIn, amountOutMinimum: a.minOut, minHopPriceX36: 0n, hookData: "0x" }],
  );
  const settle = encodeAbiParameters(parseAbiParameters("address,uint256"), [cin, a.amountIn]);
  const take = encodeAbiParameters(parseAbiParameters("address,uint256"), [cout, a.minOut]);
  const actions = concat([toHex(0x06, { size: 1 }), toHex(0x0c, { size: 1 }), toHex(0x0f, { size: 1 })]);
  const input = encodeAbiParameters(parseAbiParameters("bytes,bytes[]"), [actions, [params, settle, take]]);
  return encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: ["0x10", [input], a.deadline] });
}

/**
 * Gas limit for a COUR swap: the estimate on the latest block + 50 %. A swap that lands in a block with a newer
 * timestamp also writes the COUR hook's TWAP accumulator, which the estimate did not include — a bare estimate can
 * run out (reproduced on an Elysium fork: 193,919 of 199,202 gas, revert; 1.5× succeeds).
 */
export async function swapGasLimit(chainId: number, tx: { account: Hex; to: Hex; data: Hex; value?: bigint }): Promise<bigint> {
  const est = await publicClientFor(chainId).estimateGas({ account: tx.account, to: tx.to, data: tx.data, value: tx.value ?? 0n });
  return (est * 3n) / 2n;
}
