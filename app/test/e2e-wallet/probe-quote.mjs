// fork probe: v4 quotes for the KNTQ → HYPE → EQNVDA path
import { createPublicClient, http, parseAbi, zeroAddress } from "viem";
import pairs from "../../lib/chains/elysium-pairs.json" with { type: "json" };
const pc = createPublicClient({ transport: http(process.env.RPC || "http://127.0.0.1:8546") });
const Q = "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5";
const abi = parseAbi(["function quoteExactInput((address exactCurrency,(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[] path,uint128 exactAmount) params) returns (uint256 amountOut, uint256 gasEstimate)"]);
const R = (s) => pairs.routes.find((r) => r.symbol === s);
const hop = (cur, r) => ({ intermediateCurrency: cur, fee: r.fee, tickSpacing: r.tickSpacing, hooks: r.hooks, hookData: "0x" });
const K = R("KNTQ"), W = R("WHYPE"), N = R("EQNVDA");
console.log("KNTQ", K.quoteSymbol, K.quote, K.fee, K.tickSpacing, K.hooks, "| WHYPE", W.quoteSymbol, W.asset, "| EQNVDA", N.quoteSymbol);
async function q(label, cur, path, amt) {
  try { const { result } = await pc.simulateContract({ address: Q, abi, functionName: "quoteExactInput", args: [{ exactCurrency: cur, path, exactAmount: amt }] }); console.log(label, String(result[0])); return result[0]; }
  catch (e) { console.log(label, "REVERT", (e.shortMessage || e.message).slice(0, 160)); }
}
const toN = K.quoteSymbol === "USDC" ? [hop(W.quote, K), hop(zeroAddress, W)] : [hop(zeroAddress, K)];
const kOut = await q("KNTQ->HYPE 1", K.asset, toN, 10n ** 18n);
const toEq = [hop(W.quote, W), hop(N.asset, N)];
await q("HYPE->EQNVDA 0.01", zeroAddress, toEq, 10n ** 16n);
if (kOut) await q("HYPE->EQNVDA kOut", zeroAddress, toEq, kOut);
