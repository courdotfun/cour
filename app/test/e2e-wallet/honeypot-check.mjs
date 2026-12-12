// Anti-honeypot check for a COUR token on an Elysium FORK (no public checker supports chain 99901).
// Fresh wallets only: A buys, sends half to B, A and B both sell, B also transfers onward.
// Reports: did every sell succeed, round-trip cost, any transfer tax, any owner/admin function in
// the token bytecode. Usage: node honeypot-check.mjs <token> [<token> …]   (FORK_RPC, default :8546)
import { createPublicClient, createWalletClient, http, parseAbi, formatUnits, toFunctionSelector } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";

const RPC = process.env.FORK_RPC || "http://127.0.0.1:8546";
const ROUTER = "0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6";
const FACTORY = "0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10";
const chain = { id: 99901, name: "elysium-fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function transfer(address,uint256) returns (bool)", "function decimals() view returns (uint8)", "function symbol() view returns (string)", "function totalSupply() view returns (uint256)", "function deposit() payable"]);
const router = parseAbi(["function buy(address token, uint256 stockIn, uint256 minOut, uint256 deadline) returns (uint256)", "function sell(address token, uint256 tokensIn, uint256 minOut, uint256 deadline) returns (uint256)", "function quoteBuy(address token, uint256 stockIn) view returns (uint256)", "function quoteSell(address token, uint256 tokensIn) view returns (uint256)"]);
const curveAbi = parseAbi(["function config() view returns ((address token,address stock,address creator,uint16 creatorFeeBps,uint8 mode,uint8 stockDecimals,uint64 launchedAt,uint256 vS0,uint256 vT0,uint256 k,uint256 vTStop))"]);
const factoryAbi = parseAbi(["function curveOf(address) view returns (address)"]);
const rpc = (method, params) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());
const WHYPE = "0xba876237b0f021a6c6d852d6c26e107997cc5e81", KNTQ = "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0";

async function wallet() {
  const acc = privateKeyToAccount(generatePrivateKey());
  await rpc("anvil_setBalance", [acc.address, "0x" + (1000n * 10n ** 18n).toString(16)]);
  return { acc, wc: createWalletClient({ chain, account: acc, transport: http(RPC) }) };
}
async function send(w, req) { const h = await w.wc.writeContract(req); const r = await pc.waitForTransactionReceipt({ hash: h }); if (r.status !== "success") throw new Error("reverted: " + req.functionName); return r; }
const dl = () => BigInt(Math.floor(Date.now() / 1000) + 3600);

// owner / admin powers in the token's runtime bytecode (selector scan)
const RISKY = ["owner()", "mint(address,uint256)", "pause()", "unpause()", "blacklist(address)", "setBlacklist(address,bool)", "setTax(uint256)", "setFee(uint256)", "setMaxTx(uint256)", "transferOwnership(address)", "renounceOwnership()", "setTradingEnabled(bool)", "enableTrading()", "excludeFromFee(address)", "setHolderRewards(address)"];

async function check(token) {
  const out = { token, steps: [] };
  const code = await pc.getCode({ address: token });
  out.risky = RISKY.filter((sig) => code.includes(toFunctionSelector(sig).slice(2)));
  const curve = await pc.readContract({ address: FACTORY, abi: factoryAbi, functionName: "curveOf", args: [token] });
  const cfg = await pc.readContract({ address: curve, abi: curveAbi, functionName: "config" });
  const stock = cfg.stock, sDec = Number(cfg.stockDecimals);
  out.symbol = await pc.readContract({ address: token, abi: erc20, functionName: "symbol" });
  out.pair = stock.toLowerCase() === WHYPE ? "WHYPE" : stock.toLowerCase() === KNTQ ? "KNTQ" : stock;
  out.creatorFeeBps = Number(cfg.creatorFeeBps); out.mode = Number(cfg.mode);
  const A = await wallet(), B = await wallet(), C = await wallet();
  // A gets the pair asset: WHYPE by deposit; KNTQ via whale impersonation is not needed — buy KNTQ-paired with WHYPE pairs only here
  if (out.pair !== "WHYPE") { out.note = "pair is not WHYPE: fund A with the pair by impersonating the curve's balance is skipped; using anvil_setStorageAt is chain-specific"; }
  const stockIn = 5n * 10n ** BigInt(sDec - 1); // 0.5 pair units
  if (out.pair === "WHYPE") await send(A, { address: WHYPE, abi: erc20, functionName: "deposit", value: stockIn });
  else {
    // pair = KNTQ: take KNTQ from the token's own curve reserve holder? No — impersonate a KNTQ holder: the curve itself
    const SRC = "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1"; await rpc("anvil_impersonateAccount", [SRC]); await rpc("anvil_setBalance", [SRC, "0x56BC75E2D63100000"]);
    const h = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendTransaction", params: [{ from: SRC, to: stock, data: "0xa9059cbb" + A.acc.address.slice(2).padStart(64, "0") + stockIn.toString(16).padStart(64, "0") }] }) }).then((r) => r.json());
    await pc.waitForTransactionReceipt({ hash: h.result }); await rpc("anvil_stopImpersonatingAccount", [SRC]);
  }
  await send(A, { address: stock, abi: erc20, functionName: "approve", args: [ROUTER, stockIn] });
  const q = await pc.readContract({ address: ROUTER, abi: router, functionName: "quoteBuy", args: [token, stockIn] });
  await send(A, { address: ROUTER, abi: router, functionName: "buy", args: [token, stockIn, (q * 99n) / 100n, dl()] });
  const got = await pc.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [A.acc.address] });
  out.steps.push(`buy ${formatUnits(stockIn, sDec)} ${out.pair} → ${formatUnits(got, 18)} ${out.symbol} (quote ${formatUnits(q, 18)})`);
  // transfer half to B, then B transfers a part to C: no tax, exact amounts
  const half = got / 2n;
  await send(A, { address: token, abi: erc20, functionName: "transfer", args: [B.acc.address, half] });
  const bBal = await pc.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [B.acc.address] });
  out.transferTax = bBal === half ? "none (received exactly what was sent)" : `TAX: sent ${half} received ${bBal}`;
  await send(B, { address: token, abi: erc20, functionName: "transfer", args: [C.acc.address, bBal / 10n] });
  // sells: A (original buyer), B (received by transfer), C (second hop)
  let back = 0n;
  for (const [n, w] of [["A", A], ["B", B], ["C", C]]) {
    const bal = await pc.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [w.acc.address] });
    const qs = await pc.readContract({ address: ROUTER, abi: router, functionName: "quoteSell", args: [token, bal] });
    await send(w, { address: token, abi: erc20, functionName: "approve", args: [ROUTER, bal] });
    const b0 = await pc.readContract({ address: stock, abi: erc20, functionName: "balanceOf", args: [w.acc.address] });
    await send(w, { address: ROUTER, abi: router, functionName: "sell", args: [token, bal, (qs * 99n) / 100n, dl()] });
    const b1 = await pc.readContract({ address: stock, abi: erc20, functionName: "balanceOf", args: [w.acc.address] });
    back += b1 - b0;
    out.steps.push(`${n} sold ${formatUnits(bal, 18)} ${out.symbol} → ${formatUnits(b1 - b0, sDec)} ${out.pair} ✓`);
  }
  out.roundTripCostPct = Number(((stockIn - back) * 10000n) / stockIn) / 100;
  out.verdict = out.risky.length === 0 && out.transferTax.startsWith("none") ? "NOT a honeypot: every wallet could sell; no tax on transfers; no owner/admin functions in the token" : "REVIEW";
  return out;
}

for (const t of process.argv.slice(2)) {
  try { console.log(JSON.stringify(await check(t.toLowerCase()), null, 2)); }
  catch (e) { console.log(JSON.stringify({ token: t, error: String(e.shortMessage || e.message).slice(0, 300) })); }
}
