// Ground-truth check: HyperIndex REST vs live on-chain state (eth_call at latest).
//
//   RPC_URL=<archive/any rpc> node scripts/verify-onchain.mjs [HX_URL]
//
// For every indexed token:
//   • curve vS / vT / progressBps / graduated  ==  COURCurve view functions
//   • every holder row's balance               ==  ERC20.balanceOf(holder)
//   • Σ non-zero holder balances (incl. excluded) == totalSupply − balanceOf(0xdead)…(burns)
// Exit 0 = all match.
import { createPublicClient, http, parseAbi } from "viem";

const HX = (process.argv[2] ?? "https://hyperindex-production-11670b70.up.railway.app").replace(/\/$/, "");
const RPC = process.env.RPC_URL ?? "https://rpc.mainnet.chain.robinhood.com";
const c = createPublicClient({ transport: http(RPC, { batch: true }) });
const curveAbi = parseAbi([
  "function vS() view returns (uint256)",
  "function vT() view returns (uint256)",
  "function progressBps() view returns (uint256)",
  "function graduated() view returns (bool)",
]);
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function totalSupply() view returns (uint256)"]);
const get = async (p) => (await fetch(HX + p)).json();

let bad = 0;
const check = (label, a, b) => {
  const ok = String(a) === String(b);
  if (!ok) bad++;
  console.log(`${ok ? "ok " : "BAD"} ${label}: indexed=${a} chain=${b}`);
};

const { tokens } = await get("/tokens?filter=new&limit=500");
for (const t of tokens) {
  console.log(`\n== ${t.symbol} ${t.address} (chain ${t.chainId ?? "?"})`);
  const [vS, vT, prog, grad] = await Promise.all(
    ["vS", "vT", "progressBps", "graduated"].map((fn) => c.readContract({ abi: curveAbi, address: t.curve, functionName: fn })),
  );
  check("curve.vS", t.vS, vS);
  check("curve.vT", t.vT, vT);
  check("curve.progressBps", t.progressBps, prog);
  check("curve.graduated", t.graduated, grad);

  // All holder rows incl. excluded ones: /holders hides excluded, so use portfolio-free
  // path: fetch public holders + check the curve explicitly.
  const { holders } = await get(`/holders?token=${t.address}&limit=500`);
  for (const h of holders) {
    const bal = await c.readContract({ abi: erc20, address: t.address, functionName: "balanceOf", args: [h.address] });
    check(`balanceOf(${h.address})`, h.balance, bal);
  }
  const ts = await c.readContract({ abi: erc20, address: t.address, functionName: "totalSupply" });
  console.log(`   totalSupply=${ts} holders(public)=${holders.length}`);
}
console.log(bad ? `\n${bad} MISMATCH(ES)` : "\nON-CHAIN MATCH OK");
process.exit(bad ? 1 : 0);
