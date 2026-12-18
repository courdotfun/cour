#!/usr/bin/env node
// Price-route survey for COURPriceReader.setRoute — LOCAL ANVIL FORK ONLY (impersonates the owner ON THE FORK to try
// each route; mainnet is never written). For every pair asset and every candidate v4 pool it reports, using the
// deployed contracts' own logic:
//   • tryUsd → ok / price / depthUsd (the depth the Factory compares with minRefLiqUsd = $5,000)
//   • REAL manipulation cost: USD of quote needed for a 10 % average price impact when buying the asset in that pool
//     (V4Quoter binary search — includes every tick and the pool's own fee), and the same for selling
// Usage: anvil --fork-url <elysium> --chain-id 99901 --port 8550 ; FORK_RPC=http://127.0.0.1:8550 node scripts/route-survey.mjs
import { createPublicClient, createTestClient, createWalletClient, encodeAbiParameters, http, keccak256, parseAbi, parseEther, zeroAddress } from "viem";
import { readFileSync, writeFileSync } from "node:fs";

const RPC = process.env.FORK_RPC ?? "";
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(RPC)) throw new Error("local anvil fork only: FORK_RPC=http://127.0.0.1:<port>");
const dep = JSON.parse(readFileSync(new URL("../lib/chain/deployment-99901.json", import.meta.url), "utf8"));
const pairs = JSON.parse(readFileSync(new URL("../lib/chains/elysium-pairs.json", import.meta.url), "utf8")).routes;
const survey = JSON.parse(readFileSync(new URL("../../docs/evidence/2026-12-12/elysium-depth-all-pools-recheck.json", import.meta.url), "utf8")).rows;
const USDC = dep.usdc.toLowerCase(), WHYPE = dep.whype.toLowerCase();

const pc = createPublicClient({ transport: http(RPC) });
const tc = createTestClient({ mode: "anvil", transport: http(RPC) });
const prAbi = parseAbi([
  "function owner() view returns (address)",
  "function setRoute(address asset,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) primary,address primaryQuote,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) secondary,address secondaryQuote,uint16 maxDevBps)",
  "function tryUsd(address) view returns (bool ok, uint256 priceX18, uint256 depthUsd)",
]);
const quoterAbi = parseAbi(["function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns (uint256 amountOut,uint256 gasEstimate)"]);
const erc = parseAbi(["function decimals() view returns (uint8)"]);
const NONE = { currency0: zeroAddress, currency1: zeroAddress, fee: 0, tickSpacing: 0, hooks: zeroAddress };

const owner = await pc.readContract({ address: dep.priceReader, abi: prAbi, functionName: "owner" });
await tc.impersonateAccount({ address: owner });
await tc.setBalance({ address: owner, value: parseEther("10") });
const wo = createWalletClient({ account: owner, transport: http(RPC) });
const hypeUsd = Number((await pc.readContract({ address: dep.priceReader, abi: prAbi, functionName: "tryUsd", args: [WHYPE] }))[1]) / 1e18;

function keyOf(asset, quoteAddr, fee, ts, hooks) {
  const [c0, c1] = asset.toLowerCase() < quoteAddr.toLowerCase() ? [asset, quoteAddr] : [quoteAddr, asset];
  return { currency0: c0, currency1: c1, fee, tickSpacing: ts, hooks };
}
const quoteAddrOf = (sym) => (sym === "USDC" ? USDC : sym === "HYPE" ? zeroAddress : sym === "WHYPE" ? WHYPE : null);
const usdOfQuote = (sym, whole) => (sym === "USDC" ? whole : whole * hypeUsd);
const qDec = (sym) => (sym === "USDC" ? 6 : 18);

async function quote(key, zeroForOne, amount) {
  try {
    const { result } = await pc.simulateContract({ address: dep.v4Quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: key, zeroForOne, exactAmount: amount, hookData: "0x" }] });
    return result[0];
  } catch { return null; }
}
/** USD of input for a 10 % average price impact (binary search on the input; ref = a tiny trade's rate) */
async function cost10(key, zeroForOne, inDec, inUsdPerWhole) {
  const tiny = 10n ** BigInt(Math.max(0, inDec - 4)); // 0.0001 whole
  const r0 = await quote(key, zeroForOne, tiny); if (!r0) return null;
  const rate0 = Number(r0) / Number(tiny);
  let lo = tiny, hi = tiny * 10n ** 12n, found = null;
  for (let i = 0; i < 48 && hi > lo; i++) {
    const mid = (lo + hi) / 2n;
    const out = await quote(key, zeroForOne, mid);
    const impact = out == null ? 1 : 1 - Number(out) / Number(mid) / rate0;
    if (impact >= 0.10) { found = mid; hi = mid; } else lo = mid + 1n;
    if (found && Number(hi - lo) / Number(hi) < 0.02) break;
  }
  return found == null ? null : (Number(found) / 10 ** inDec) * inUsdPerWhole;
}

const out = [];
for (const p of pairs) {
  if (p.asset.toLowerCase() === WHYPE) continue; // already routed at deploy
  const aDec = Number(await pc.readContract({ address: p.asset, abi: erc, functionName: "decimals" }));
  const cands = survey.filter((r) => r.asset === p.symbol && r.depthUsd >= 5000 && quoteAddrOf(r.quote) !== null && r.quote !== "WHYPE");
  for (const r of cands) {
    const qa = quoteAddrOf(r.quote), key = keyOf(p.asset, qa, r.fee, r.ts, r.hooks);
    const row = { asset: p.symbol, pool: `${r.quote}/${r.fee === 8388608 ? "dyn" : r.fee}/${r.ts}/${r.hooks === zeroAddress ? "no-hook" : r.hooks}`, poolId: keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }], [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks])), registered: r.poolId?.toLowerCase() === p.poolId?.toLowerCase() };
    try {
      const h = await wo.writeContract({ chain: null, address: dep.priceReader, abi: prAbi, functionName: "setRoute", args: [p.asset, key, qa, NONE, zeroAddress, 300] });
      await pc.waitForTransactionReceipt({ hash: h });
      const [ok, px, depth] = await pc.readContract({ address: dep.priceReader, abi: prAbi, functionName: "tryUsd", args: [p.asset] });
      row.ok = ok; row.priceUsd = Number(px) / 1e18; row.depthUsd = Number(depth); row.passesMinRefLiq = Number(depth) >= 5000;
      const assetIs0 = key.currency0.toLowerCase() === p.asset.toLowerCase();
      // buy asset with quote (push its price up) / sell asset for quote (push it down)
      row.usdFor10pctUp = await cost10(key, !assetIs0, qDec(r.quote), usdOfQuote(r.quote, 1));
      row.usdFor10pctDown = await cost10(key, assetIs0, aDec, row.priceUsd);
    } catch (e) { row.error = (e.shortMessage || e.message).slice(0, 120); }
    out.push(row);
    console.log(JSON.stringify(row));
  }
}
const file = new URL(`../../docs/evidence/2026-12-19/route-survey.json`, import.meta.url);
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), hypeUsd, rows: out }, null, 2) + "\n");
console.log("written docs/evidence/2026-12-19/route-survey.json");
