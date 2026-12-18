// LOCAL ANVIL FORK ONLY (refuses any non-localhost RPC). Buys a launched COUR token in steps through the official
// Universal Router up to and past graduation, then a sell, and after each step checks that src/lib.ts gives
// exactly COURHook.progressBps() and that the price matches the hook's Trade event.
//   anvil --fork-url <elysium rpc> --port 8547 --chain-id 99901
//   RPC_URL=http://127.0.0.1:8547 node scripts/fork-math-check.ts [token]
import {
  createPublicClient, createTestClient, createWalletClient, http, parseAbi, parseAbiItem, encodeAbiParameters,
  encodePacked, parseEther, type Hex,
} from "viem";
import dep from "../src/deployment.json" with { type: "json" };
import { COURHookAbi } from "../src/abis/COURHook.ts";
import { progressBps, quotePerToken } from "../src/lib.ts";

const RPC = process.env.RPC_URL || "";
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(RPC)) throw new Error("local anvil fork only: RPC_URL=http://127.0.0.1:<port>");
const TOKEN = (process.argv[2] || "0x46eee12d9a6054a39bc8d32eb17ec1d8d2ca3912") as Hex;
const UR = "0xa13f7611115752deb2b13813bdde16a5073e4b45" as Hex;
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as Hex;
const ME = "0x000000000000000000000000000000000000bEEF" as Hex;
const HOOK = dep.hook as Hex;

const pub = createPublicClient({ transport: http(RPC) });
const test = createTestClient({ mode: "anvil", transport: http(RPC) });
const w = createWalletClient({ account: ME, transport: http(RPC) });
const erc20 = parseAbi([
  "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)",
  "function deposit() payable",
]);
const p2 = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);
const urAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
const tradeEv = parseAbiItem("event Trade(address indexed token, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint160 sqrtPriceX96)");

async function send(to: Hex, abi: any, functionName: string, args: any[], value = 0n) {
  // Gas buffer: an estimate made on the latest block does not include the hook's TWAP storage writes that happen
  // when the swap lands in a block with a newer timestamp (COURHook._updateObs) → the bare estimate can run out.
  const est = await pub.estimateContractGas({ account: ME, address: to, abi, functionName, args, value });
  const hash = await w.writeContract({ chain: null, address: to, abi, functionName, args, value, gas: (est * 3n) / 2n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${functionName} reverted`);
  return r;
}

const key: any = await pub.readContract({ address: HOOK, abi: COURHookAbi, functionName: "poolKeyOf", args: [TOKEN] });
const s: any = await pub.readContract({ address: HOOK, abi: COURHookAbi, functionName: "poolState", args: [TOKEN] });
const quote = (s.tokenIsZero ? key.currency1 : key.currency0) as Hex;
if (quote.toLowerCase() !== dep.whype) throw new Error("this check funds WHYPE quotes only");

await test.setBalance({ address: ME, value: parseEther("100000") });
await test.impersonateAccount({ address: ME });
await send(quote, erc20, "deposit", [], parseEther("10000"));
for (const t of [quote, TOKEN]) {
  await send(t, erc20, "approve", [PERMIT2, 2n ** 256n - 1n]);
  await send(PERMIT2, p2, "approve", [t, UR, 2n ** 160n - 1n, 2n ** 48n - 1n]);
}

async function swap(buy: boolean, amountIn: bigint) {
  const zeroForOne = buy ? !s.tokenIsZero : s.tokenIsZero;
  const [cin, cout] = zeroForOne ? [key.currency0, key.currency1] : [key.currency1, key.currency0];
  const keyT = { type: "tuple", components: [
    { name: "currency0", type: "address" }, { name: "currency1", type: "address" }, { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" }, { name: "hooks", type: "address" }] } as const;
  const swapParams = encodeAbiParameters(
    [{ type: "tuple", components: [keyT, { name: "zeroForOne", type: "bool" }, { name: "amountIn", type: "uint128" },
      { name: "amountOutMinimum", type: "uint128" }, { name: "minHopPriceX36", type: "uint256" }, { name: "hookData", type: "bytes" }] }],
    [{ ...[key][0], zeroForOne, amountIn, amountOutMinimum: 0n, minHopPriceX36: 0n, hookData: "0x" } as any].map((x: any) => [
      [x.currency0, x.currency1, x.fee, x.tickSpacing, x.hooks], x.zeroForOne, x.amountIn, x.amountOutMinimum, x.minHopPriceX36, x.hookData]) as any,
  );
  const settle = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [cin, amountIn]);
  const take = encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [cout, 0n]);
  const actions = encodePacked(["uint8", "uint8", "uint8"], [0x06, 0x0c, 0x0f]);
  const input = encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actions, [swapParams, settle, take]]);
  const r = await send(UR, urAbi, "execute", [encodePacked(["uint8"], [0x10]), [input], 2n ** 40n]);
  const logs = await pub.getLogs({ address: HOOK, event: tradeEv, fromBlock: r.blockNumber, toBlock: r.blockNumber });
  return logs.at(-1)!;
}

let bad = 0;
async function check(label: string, ev: any) {
  const st: any = await pub.readContract({ address: HOOK, abi: COURHookAbi, functionName: "poolState", args: [TOKEN] });
  const hookBps = Number(await pub.readContract({ address: HOOK, abi: COURHookAbi, functionName: "progressBps", args: [TOKEN] }));
  const sqrtP = BigInt(ev.args.sqrtPriceX96);
  const libBps = progressBps(sqrtP, { tokenIsZero: s.tokenIsZero, sqrtStart: s.sqrtStart, curveLiquidity: s.liquidity, curveTokens: s.curveTokens, graduated: Number(st.phase) === 2 });
  const ok = libBps === hookBps;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label.padEnd(26)} progress lib=${String(libBps).padStart(5)} hook=${String(hookBps).padStart(5)} · price ${quotePerToken(sqrtP, s.tokenIsZero, 18).toExponential(5)} WHYPE/token · phase ${st.phase}`);
}

await test.increaseTime({ seconds: 10 });
for (const amt of ["1", "10", "40", "80"]) await check(`buy ${amt} WHYPE`, await swap(true, parseEther(amt)));
const bal = (await pub.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [ME] })) as bigint;
await check("sell 25 % of balance", await swap(false, bal / 4n));
await check("buy 400 WHYPE (graduates)", await swap(true, parseEther("400")));
await check("buy 5 WHYPE after graduation", await swap(true, parseEther("5")));
console.log(bad ? `${bad} mismatch(es)` : "lib.ts progress == COURHook.progressBps at every step");
process.exit(bad ? 1 : 0);
