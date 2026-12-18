// Cross-check src/lib.ts against the deployed COURHook on Elysium (read-only):
//   node scripts/check-math-onchain.ts [token]   (default: every token launched so far)
// progressBps(lib) must equal COURHook.progressBps(token) exactly; price must equal the pool spot.
import { createPublicClient, http, parseAbi, parseAbiItem } from "viem";
import dep from "../src/deployment.json" with { type: "json" };
import { COURHookAbi } from "../src/abis/COURHook.ts";
import { progressBps, quotePerToken } from "../src/lib.ts";

const rpc = process.env.RPC_URL || "https://rpc.elysium.kinetiq.xyz";
const c = createPublicClient({ transport: http(rpc) });
const stateView = "0x27ed73ae0652fdcf71d6793412a7525f32be9dfe";
const svAbi = parseAbi(["function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);

let tokens: string[] = process.argv[2] ? [process.argv[2]] : [];
let poolIds: Record<string, `0x${string}`> = {};
const logs = await c.getLogs({
  address: dep.factory as `0x${string}`,
  event: parseAbiItem("event TokenLaunched(address indexed token, bytes32 indexed poolId, address indexed creator, address quote, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint160 startSqrtPriceX96, uint256 startMcQuote, uint256 graduationRaise, bool usdPriced, string metadataURI)"),
  fromBlock: BigInt(dep.startBlock),
  toBlock: "latest",
});
for (const l of logs) poolIds[l.args.token!.toLowerCase()] = l.args.poolId!;
if (!tokens.length) tokens = Object.keys(poolIds);

let bad = 0;
for (const t of tokens) {
  const s: any = await c.readContract({ address: dep.hook as `0x${string}`, abi: COURHookAbi, functionName: "poolState", args: [t as `0x${string}`] });
  const onchainBps = Number(await c.readContract({ address: dep.hook as `0x${string}`, abi: COURHookAbi, functionName: "progressBps", args: [t as `0x${string}`] }));
  const [sqrtP] = await c.readContract({ address: stateView, abi: svAbi, functionName: "getSlot0", args: [poolIds[t.toLowerCase()]] });
  const mine = progressBps(sqrtP, { tokenIsZero: s.tokenIsZero, sqrtStart: s.sqrtStart, curveLiquidity: s.liquidity, curveTokens: s.curveTokens, graduated: Number(s.phase) === 2 });
  const price = quotePerToken(sqrtP, s.tokenIsZero, 18);
  const ok = mine === onchainBps;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${t} progressBps lib=${mine} hook=${onchainBps} · price=${price.toExponential(6)} quote/token · tokenIsZero=${s.tokenIsZero}`);
}
process.exit(bad ? 1 : 0);
