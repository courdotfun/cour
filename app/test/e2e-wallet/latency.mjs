// p50/p95 per endpoint (N requests each, sequential) — run from the owner's region (Indonesia)
const APP = process.env.APP_URL || "https://preview.cour.fun";
const N = Number(process.env.N || 10);
const T = "0xf1b3cb8ffd045de7943e7b0959b048a767b48802"; // GICOR
const rpc = (m, p) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) });
const QUOTE = { to: "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5", data: "0x" }; // placeholder (eth_call cost only)
const cases = [
  ["page /", "/", {}],
  ["page /token", `/token/${T}`, {}],
  ["/api/rpc blockNumber", "/api/rpc?chain=99901", rpc("eth_blockNumber", [])],
  ["/api/rpc eth_call", "/api/rpc?chain=99901", rpc("eth_call", [{ to: T, data: "0x95d89b41" }, "latest"])],
  ["/api/ix/tokens", "/api/ix/tokens?filter=new&limit=12", {}],
  ["/api/ix/trades", `/api/ix/trades?token=${T}&limit=50`, {}],
  ["/api/ix/holders", `/api/ix/holders?token=${T}&limit=50`, {}],
  ["/api/ix/candles", `/api/ix/candles?token=${T}&interval=1h&limit=168`, {}],
  ["/api/v8/token", `/api/v8/token?address=${T}`, {}],
  ["/api/v8/stock-points", "/api/v8/stock-points?sym=KNTQ&chainId=99901", {}],
  ["/api/token-image", `/api/token-image/${T}`, {}],
];
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const out = [];
for (const [name, path, init] of cases) {
  const ms = []; let st = 0;
  for (let i = 0; i < N; i++) { const t0 = performance.now(); try { const r = await fetch(APP + path, { ...init, cache: "no-store" }); st = r.status; await r.arrayBuffer(); } catch { st = "ERR"; } ms.push(performance.now() - t0); }
  out.push({ name, status: st, p50: Math.round(pct(ms, 50)), p95: Math.round(pct(ms, 95)), first: Math.round(ms[0]) });
}
console.table(out);
