// Acceptance check: HyperIndex REST vs live on-chain state (read-only).
//   RPC_URL=<rpc> node scripts/verify-onchain.ts <HX_URL>
// For EVERY token launched on the COUR Factory (from the chain's own TokenLaunched logs, so excluded tokens are
// covered too):
//   • /token/:addr exists; progressBps == COURHook.progressBps(); graduated == COURHook.graduated()
//   • listed == !excluded (src/deployment.json) and the token appears in /tokens iff listed
//   • every holder row's balance == balanceOf(holder); Σ holder balances (all rows) == totalSupply
//   • tradeCount == number of hook Trade events for the token
// Exit 0 = all match.
import { createPublicClient, http, parseAbi, parseAbiItem } from "viem";
import dep from "../src/deployment.json" with { type: "json" };
import { COURHookAbi } from "../src/abis/COURHook.ts";

const HX = (process.argv[2] ?? "").replace(/\/$/, "");
if (!/^https?:\/\//.test(HX)) throw new Error("usage: node scripts/verify-onchain.ts <HX_URL>");
const c = createPublicClient({ transport: http(process.env.RPC_URL || "https://rpc.elysium.kinetiq.xyz", { batch: true }) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function totalSupply() view returns (uint256)"]);
const get = async (p: string) => {
  const r = await fetch(HX + p);
  return { status: r.status, body: r.status === 200 ? await r.json() : null };
};
const fromBlock = BigInt(dep.startBlock);
const hook = dep.hook as `0x${string}`;

let bad = 0;
const check = (label: string, a: unknown, b: unknown) => {
  const ok = String(a) === String(b);
  if (!ok) bad++;
  console.log(`${ok ? "ok " : "BAD"} ${label}: indexed=${a} chain=${b}`);
};

const launched = await c.getLogs({
  address: dep.factory as `0x${string}`,
  event: parseAbiItem("event TokenLaunched(address indexed token, bytes32 indexed poolId, address indexed creator, address quote, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint160 startSqrtPriceX96, uint256 startMcQuote, uint256 graduationRaise, bool usdPriced, string metadataURI)"),
  fromBlock,
  toBlock: "latest",
});
const listing = (await get("/tokens?filter=new&limit=500")).body?.tokens ?? [];
const listedSet = new Set(listing.map((t: any) => t.address.toLowerCase()));
const tradeEv = parseAbiItem("event Trade(address indexed token, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint160 sqrtPriceX96)");

for (const l of launched) {
  const token = l.args.token!.toLowerCase() as `0x${string}`;
  const excluded = dep.excludedTokens.includes(token);
  console.log(`\n== ${token}${excluded ? " (excluded)" : ""}`);
  const { status, body: t } = await get(`/token/${token}`);
  check("indexed", status, 200);
  if (!t) continue;
  const [prog, grad, supply] = await Promise.all([
    c.readContract({ address: hook, abi: COURHookAbi, functionName: "progressBps", args: [token] }),
    c.readContract({ address: hook, abi: COURHookAbi, functionName: "graduated", args: [token] }),
    c.readContract({ address: token, abi: erc20, functionName: "totalSupply" }),
  ]);
  check("progressBps", t.progressBps, prog);
  check("graduated", t.graduated, grad);
  check("listed flag", t.listed, !excluded);
  check("in /tokens listing", listedSet.has(token), !excluded);
  const trades = await c.getLogs({ address: hook, event: tradeEv, args: { token }, fromBlock, toBlock: "latest" });
  check("tradeCount", t.tradeCount, trades.length);
  const { body: h } = await get(`/holders?token=${token}&limit=1000`);
  let sum = 0n;
  for (const row of h?.holders ?? []) {
    const bal = await c.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [row.address] });
    check(`balance ${row.address}`, row.balance, bal);
    sum += BigInt(row.balance);
  }
  // /holders hides protocol addresses (hook reserve, PoolManager, …) and the burn address (graduation rounding dust,
  // BUYBACK_BURN): add their on-chain balances
  const BURN = "0x000000000000000000000000000000000000dEaD";
  const plumbing = [dep.hook, dep.poolManager, dep.feeVault, dep.factory, dep.positionManager, BURN] as `0x${string}`[];
  for (const p of plumbing) sum += await c.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [p] });
  check("Σ holders + protocol balances == totalSupply", sum, supply);
}
console.log(bad ? `\n${bad} mismatch(es)` : "\nindexer matches the chain");
process.exit(bad ? 1 : 0);
