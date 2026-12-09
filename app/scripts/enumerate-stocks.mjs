// Enumerate Robinhood stock tokens from v3 PoolCreated events (USDG/WETH pairs),
// verify each on-chain (decimals, ERC-8056 uiMultiplier, pool liquidity), and print
// registry-ready entries. Logs via Envio HyperRPC; eth_call via the public RH RPC
// (Alchemy is at its monthly cap). Run from app/: `node scripts/enumerate-stocks.mjs`
import { createPublicClient, http, parseAbiItem, getAddress } from "viem";
import fs from "node:fs";

function envFromRoot(key) {
  const txt = fs.readFileSync(new URL("../../.env", import.meta.url), "utf8");
  const m = txt.match(new RegExp("^" + key + "=(.*)$", "m"));
  return m ? m[1].trim() : "";
}
const TOK = envFromRoot("ENVIO_HYPERRPC_TOKEN");
const RH = envFromRoot("RH_RPC_URL");
const HYPER = "https://4663.rpc.hypersync.xyz";

const V3_FACTORY = getAddress("0x1f7d7550B1b028f7571E69A784071F0205FD2EfA");
const USDG = getAddress("0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168");
const WETH = getAddress("0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73");
const QUOTES = { [USDG.toLowerCase()]: "USDG", [WETH.toLowerCase()]: "WETH" };
const QDEC = { USDG: 6, WETH: 18 };

const hyper = createPublicClient({
  transport: http(HYPER, { fetchOptions: { headers: { authorization: `Bearer ${TOK}` } }, timeout: 60_000 }),
});
const rh = createPublicClient({ transport: http(RH, { timeout: 30_000 }) });

const erc20 = [
  parseAbiItem("function decimals() view returns (uint8)"),
  parseAbiItem("function symbol() view returns (string)"),
  parseAbiItem("function name() view returns (string)"),
  parseAbiItem("function uiMultiplier() view returns (uint256)"),
];
const poolAbi = [
  parseAbiItem("function liquidity() view returns (uint128)"),
  parseAbiItem("function slot0() view returns (uint160 sqrtPriceX96,int24 tick,uint16 oi,uint16 oc,uint16 ocn,uint8 fp,bool u)"),
  parseAbiItem("function token0() view returns (address)"),
];
const poolCreated = parseAbiItem(
  "event PoolCreated(address indexed token0, address indexed token1, uint24 indexed fee, int24 tickSpacing, address pool)",
);

// PoolCreated indexes token0 & token1, so filter server-side to only pools where a
// QUOTE (USDG/WETH) is on one side. 4 targeted queries over full history → tiny result
// sets, no full-chain scan. Adaptive split only if a single query ever exceeds 10MB.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const POOL_CREATED_TOPIC0 = "0x783cca1c0412dd0d695e784568c96da2e9c22ff989357a2e8b1d9b2b4e6b7118";
const addrTopic = (a) => "0x" + "000000000000000000000000" + a.slice(2).toLowerCase();
const topicAddr = (t) => getAddress("0x" + t.slice(-40));
const toHex = (n) => "0x" + n.toString(16);

// Raw eth_getLogs on HyperRPC with a topic-OR on the quote side. Moderate block
// chunks avoid "query timed out"; pacing + backoff avoid 429; timeouts split.
async function rawLogs(topics, from, to, depth = 0, tries = 0) {
  try {
    await sleep(150);
    return await hyper.request({
      method: "eth_getLogs",
      params: [{ address: V3_FACTORY, topics, fromBlock: toHex(from), toBlock: toHex(to) }],
    });
  } catch (e) {
    const msg = (e.name || "") + " " + (e.shortMessage || "") + " " + (e.details || e.message || "");
    if (/429|Too Many Requests/i.test(msg) && tries < 8) { await sleep(2500 * (tries + 1)); return rawLogs(topics, from, to, depth, tries + 1); }
    if (from < to && depth < 40 && /ResponseBodyTooLarge|exceeded the size|timed out|timeout|-32603|-32000|Limit exceeded|More than 50000|failed/i.test(msg)) {
      const mid = from + Math.floor((to - from) / 2);
      return (await rawLogs(topics, from, mid, depth + 1)).concat(await rawLogs(topics, mid + 1, to, depth + 1));
    }
    throw e;
  }
}

async function getLogsChunked() {
  const latestHex = await hyper.request({ method: "eth_blockNumber", params: [] });
  const latest = Number(BigInt(latestHex));
  console.error(`latest block = ${latest}`);
  const quote = [addrTopic(USDG), addrTopic(WETH)];
  const filters = [
    [[POOL_CREATED_TOPIC0], quote],        // token0 ∈ {USDG,WETH}
    [[POOL_CREATED_TOPIC0], null, quote],  // token1 ∈ {USDG,WETH}
  ];
  const step = 8_000_000;
  const raw = [];
  for (const topics of filters) {
    let n = 0;
    for (let b = 0; b <= latest; b += step) {
      const to = Math.min(b + step - 1, latest);
      const logs = await rawLogs(topics, b, to);
      n += logs.length;
      raw.push(...logs);
      console.error(`    [${b}-${to}] +${logs.length} (filter total ${n})`);
    }
    console.error(`  filter → ${n} pools`);
  }
  return raw.map((l) => ({
    args: {
      token0: topicAddr(l.topics[1]),
      token1: topicAddr(l.topics[2]),
      fee: BigInt(l.topics[3]),
      pool: getAddress("0x" + l.data.slice(-40)),
    },
  }));
}

function priceUsd(tick, stockDec, quote, stockIsToken0) {
  const P = Math.pow(1.0001, tick);
  const base = stockIsToken0 ? P : 1 / P;
  const q = base * Math.pow(10, stockDec - QDEC[quote]);
  return quote === "USDG" ? q : null; // WETH→USD needs WETH/USD (wire separately)
}

const logs = await getLogsChunked();
console.error(`PoolCreated events: ${logs.length}`);

// candidate stock -> best pool
const cand = new Map();
for (const l of logs) {
  const { token0, token1, fee, pool } = l.args;
  const t0 = token0.toLowerCase(), t1 = token1.toLowerCase();
  let quote, stock, stockIsToken0;
  if (QUOTES[t0]) { quote = QUOTES[t0]; stock = token1; stockIsToken0 = false; }
  else if (QUOTES[t1]) { quote = QUOTES[t1]; stock = token0; stockIsToken0 = true; }
  else continue;
  const key = stock.toLowerCase();
  const prev = cand.get(key);
  if (!prev) cand.set(key, { stock, pools: [] });
  cand.get(key).pools.push({ pool, fee: Number(fee), quote, stockIsToken0 });
}
console.error(`candidate stock tokens (USDG/WETH-paired): ${cand.size}`);

// Real Robinhood stock tokens are issued with multiple v3 fee-tier pools; junk
// community tokens almost always have a single USDG pool. Pre-filter to ≥2 pools
// (a free signal from the logs) to keep on-chain verification tractable.
const MIN_POOLS = 2;
const toVerify = [...cand.entries()]
  .filter(([, c]) => c.pools.length >= MIN_POOLS)
  .sort((a, b) => b[1].pools.length - a[1].pools.length);
console.error(`candidates with ≥${MIN_POOLS} pools (to verify): ${toVerify.length}`);

const results = [];
let vi = 0;
for (const [key, c] of toVerify) {
  if (++vi % 25 === 0) console.error(`  verified ${vi}/${toVerify.length} (kept ${results.length})`);
  await sleep(60); // pace public-RPC eth_calls
  let decimals, symbol, name, ui = null;
  try {
    [decimals, symbol] = await Promise.all([
      rh.readContract({ address: c.stock, abi: erc20, functionName: "decimals" }),
      rh.readContract({ address: c.stock, abi: erc20, functionName: "symbol" }),
    ]);
  } catch (e) { console.error(`  skip ${key}: no decimals/symbol`); continue; }
  try { name = await rh.readContract({ address: c.stock, abi: erc20, functionName: "name" }); } catch {}
  try { ui = await rh.readContract({ address: c.stock, abi: erc20, functionName: "uiMultiplier" }); } catch {}
  // pick most-liquid pool
  let best = null;
  for (const p of c.pools) {
    try {
      const [liq, slot0] = await Promise.all([
        rh.readContract({ address: p.pool, abi: poolAbi, functionName: "liquidity" }),
        rh.readContract({ address: p.pool, abi: poolAbi, functionName: "slot0" }),
      ]);
      if (!best || liq > best.liq) best = { ...p, liq, tick: Number(slot0[1]) };
    } catch {}
  }
  if (!best || best.liq === 0n) { console.error(`  skip ${symbol} (${key}): no liquid pool`); continue; }
  const isErc8056 = ui !== null;
  const px = priceUsd(best.tick, Number(decimals), best.quote, best.stockIsToken0);
  results.push({
    sym: symbol, name: name || symbol, token: getAddress(c.stock), decimals: Number(decimals),
    pool: getAddress(best.pool), quote: best.quote, feeTier: best.fee,
    liquidity: best.liq.toString(), erc8056: isErc8056, uiMultiplier: ui ? ui.toString() : null,
    priceUsd: px,
  });
}

// Prefer ERC-8056 tokens (real RH stock tokens) with a USDG pool; sort by liquidity.
results.sort((a, b) => (BigInt(b.liquidity) > BigInt(a.liquidity) ? 1 : -1));
console.log(JSON.stringify(results, null, 2));
