// Elysium pair-asset depth survey: v4 pools (standard keys, no hook) for each asset vs native HYPE,
// WHYPE, USDC, KNTQ — in-range liquidity → USD depth (±2% move cost) via StateView multicall.
import { createPublicClient, http, encodeAbiParameters, keccak256, parseAbi, zeroAddress } from "viem";
const c = createPublicClient({ transport: http("https://rpc.elysium.kinetiq.xyz"), batch: { multicall: { batchSize: 512 } }, chain: { id: 99901, name: "ely", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } }, contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } } } });
const SV = "0x27ed73ae0652fdcf71d6793412a7525f32be9dfe";
const sv = parseAbi(["function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)", "function getLiquidity(bytes32) view returns (uint128)"]);
const erc = parseAbi(["function decimals() view returns (uint8)", "function symbol() view returns (string)"]);
const USDC = "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65", WHYPE = "0xba876237b0f021a6c6d852d6c26e107997cc5e81", KNTQ = "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0";
const A = { KNTQ, wNVDAx: "0x11265018bf2d5a99fb71efae73ad670203c1df44", wSPYx: "0x437c847644ff22cbcf0ea56896aa25504aad93b4", wQQQx: "0x9039ebd84ee2a0e198eb265e692390762995872c",
  EQQQQ: "0x6c4a8a4712c8deb7d14b97a35c6e96d2e83ae1b7", EQSPY: "0xacc8303c19a7d686339304405e0519fc14f90b87", EQNVDA: "0x5ceff5c7316067b81b537a9ae011d6882f0a558a", EQTSLA: "0x7559191f12413d122493fe43de6d0b4544c6579f",
  EQAAPL: "0x60f8bf68d4b85cb9079fe68742edad328d35f004", EQGOOG: "0x3adb8e7a4eda0a1581b59aa168aa5dbcb2880f51", EQMETA: "0x6a62e27ea23a933990e3b444cc23809314e9991b", EQMSFT: "0x05a297057bc92cea0259d87901a65284e2e32026",
  EQAMZN: "0xa98485140bc6d87c74b5fd59d11f086221cef0bc", EQMU: "0x85854e22a602fff395240d0739d42e51f542018a", EQSPCX: "0x8264c91cedfe6cc078116083d5a3e198c16b1898", EQANT: "0x529f5b123d6782f0a09f59587bc87d86adc65652", WHYPE };
const Q = { HYPE: zeroAddress, WHYPE, USDC, KNTQ };
const TIERS = [[100, 1], [500, 10], [3000, 60], [10000, 200]];
const extraKeys = process.argv[2] ? JSON.parse(process.argv[2]) : []; // [{asset, quote, fee, ts, hooks}]
const pid = (a, b, fee, ts, hooks) => { const [c0, c1] = a.toLowerCase() < b.toLowerCase() ? [a, b] : [b, a]; return { id: keccak256(encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }], [c0, c1, fee, ts, hooks])), c0 }; };
// discovery: every v4 Initialize where the asset is currency0 or currency1 (eth_getLogs, full range)
const PM = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1", INIT = "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";
const pad = (a) => "0x" + a.slice(2).toLowerCase().padStart(64, "0");
async function getLogs(topics) { const r = await fetch("https://rpc.elysium.kinetiq.xyz", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ address: PM, fromBlock: "0x0", toBlock: "latest", topics }] }) }).then((x) => x.json()); if (r.error) throw new Error(JSON.stringify(r.error)); return r.result; }
const QA = Object.entries(Q).map(([k, v]) => [k, v.toLowerCase()]);
const keys = [];
for (const [s, a] of Object.entries(A)) {
  for (const topics of [[INIT, null, pad(a)], [INIT, null, null, pad(a)]]) {
    for (const l of await getLogs(topics)) {
      const c0 = "0x" + l.topics[2].slice(26), c1 = "0x" + l.topics[3].slice(26), other = c0 === a.toLowerCase() ? c1 : c0;
      const q = QA.find(([, v]) => v === other); if (!q) continue;
      const d = l.data.slice(2), fee = parseInt(d.slice(0, 64), 16); let ts = BigInt("0x" + d.slice(64, 128)); if (ts >= 1n << 255n) ts -= 1n << 256n;
      keys.push({ s, a, qs: q[0], q: q[1], f: fee, t: Number(ts), h: "0x" + d.slice(152, 192), id: l.topics[1], assetIs0: c0 === a.toLowerCase() });
    }
  }
}
for (const k of extraKeys) keys.push(k);
const dec = {}; for (const a of [...Object.values(A), USDC]) dec[a] = await c.readContract({ address: a, abi: erc, functionName: "decimals" });
dec[zeroAddress] = 18;
const r = await Promise.all(keys.map(async (k) => { const { id, c0 } = k.id ? { id: k.id, c0: k.assetIs0 ? k.a : k.q } : pid(k.a, k.q, k.f, k.t, k.h); const [s0, L] = await Promise.all([c.readContract({ address: SV, abi: sv, functionName: "getSlot0", args: [id] }), c.readContract({ address: SV, abi: sv, functionName: "getLiquidity", args: [id] })]); return { ...k, id, assetIs0: c0.toLowerCase() === k.a.toLowerCase(), sq: s0[0], tick: s0[1], L }; }));
const live = r.filter((x) => x.L > 0n && x.sq > 0n);
// quote reserve in range (raw) → whole units
const sqr = (x) => Number(x.sq) / 2 ** 96;
const quoteReserve = (x) => x.assetIs0 ? Number(x.L) * sqr(x) : Number(x.L) / sqr(x);
const qDec = (x) => dec[x.q] ?? 18;
// price of quote in USD: USDC=1; HYPE/WHYPE from best HYPE/USDC pool; KNTQ from best KNTQ/HYPE pool
const best = (pred) => live.filter(pred).sort((a, b) => quoteReserve(b) / 10 ** qDec(b) - quoteReserve(a) / 10 ** qDec(a))[0];
const px = (x) => { const raw = x.assetIs0 ? sqr(x) ** 2 : 1 / sqr(x) ** 2; return raw * 10 ** (dec[x.a] - qDec(x)); }; // quote per whole asset
const hu = best((x) => (x.s === "WHYPE" || x.a === WHYPE) && x.qs === "USDC") ;
const hypeUsdNative = live.filter((x) => x.qs === "USDC" && x.s === "WHYPE");
const nativeUsdc = r.filter(() => false);
const hypePool = best((x) => x.s === "WHYPE" && x.qs === "HYPE"); void hypePool; void nativeUsdc; void hypeUsdNative;
// HYPE/USDC native pool is keyed as asset=USDC? our loop has no USDC asset → compute separately
const hk = await Promise.all(TIERS.map(async ([f, t]) => { const { id, c0 } = pid(zeroAddress, USDC, f, t, zeroAddress); const [s0, L] = await Promise.all([c.readContract({ address: SV, abi: sv, functionName: "getSlot0", args: [id] }), c.readContract({ address: SV, abi: sv, functionName: "getLiquidity", args: [id] })]); return { s: "HYPE", a: zeroAddress, qs: "USDC", q: USDC, f, t, id, assetIs0: true, sq: s0[0], tick: s0[1], L }; }));
const hl = hk.filter((x) => x.L > 0n).sort((a, b) => quoteReserve(b) - quoteReserve(a));
const HYPE_USD = hl.length ? px(hl[0]) : (hu ? px(hu) : 0);
const kq = best((x) => x.s === "KNTQ" && (x.qs === "HYPE" || x.qs === "WHYPE"));
const KNTQ_USD = kq ? px(kq) * HYPE_USD : 0;
const qUsd = (x) => x.qs === "USDC" ? 1 : x.qs === "KNTQ" ? KNTQ_USD : HYPE_USD;
const rows = [...hl, ...live].map((x) => ({ asset: x.s, quote: x.qs, fee: x.f, ts: x.t, hooks: x.h ?? zeroAddress, poolId: x.id, assetIs0: x.assetIs0, priceUsd: x.s === "HYPE" ? px(x) : px(x) * qUsd(x), depthUsd: Math.round(2 * quoteReserve(x) / 10 ** qDec(x) * qUsd(x)) }));
rows.sort((a, b) => a.asset.localeCompare(b.asset) || b.depthUsd - a.depthUsd);
console.log(JSON.stringify({ HYPE_USD, KNTQ_USD, decimals: dec, rows }, null, 1));
