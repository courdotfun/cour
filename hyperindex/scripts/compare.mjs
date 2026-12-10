// Parity check: Ponder REST (old) vs HyperIndex REST (new), same endpoints.
//
//   node scripts/compare.mjs [PONDER_URL] [HX_URL]
//
// Compares every endpoint cour-app uses, for every token: /stats, /tokens (all filters),
// /token/:a, /candles (all intervals), /trades, /holders, /portfolio/:creator+traders,
// /top-users. Rows are matched by id/address; values compared field-by-field.
//  • exact: stock-denominated + raw on-chain fields (amounts, reserves, prices in stock,
//    counts, ids, timestamps, blocks).
//  • tolerant (USD fields): both indexers value stock→USD with a LATEST PriceReader read at
//    indexing time, so backfilled USD values legitimately differ by when each indexer ran.
//    Reported as "usd-drift", not as a failure.
//  • HyperIndex-only additions (`chainId`) are ignored.
// Only blocks ≤ min(both indexers' progress) are compared (trades/candles newer than the
// slower indexer are excluded) so a lagging Ponder doesn't create false diffs.
// Exit 0 = parity, 1 = diffs.
const PONDER = (process.argv[2] ?? "https://indexer-production-f5ef70d7.up.railway.app").replace(/\/$/, "");
const HX = (process.argv[3] ?? "https://hyperindex-production-11670b70.up.railway.app").replace(/\/$/, "");

const USD = /usd/i;
const IGNORE = new Set(["chainId"]);
const diffs = [];
const notes = [];

async function get(base, path) {
  const r = await fetch(base + path, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) return { __status: r.status };
  return r.json();
}
async function both(path) {
  const [a, b] = await Promise.all([get(PONDER, path), get(HX, path)]);
  return [a, b];
}
function cmpVal(path, k, a, b) {
  if (IGNORE.has(k)) return;
  if (a === b) return;
  if (a == null && b == null) return;
  if (typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase()) return;
  if (typeof a === "number" && typeof b === "number") {
    const rel = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-30);
    if (rel < 1e-9) return;
    if (USD.test(k)) {
      notes.push(`usd-drift ${path} .${k}: ponder=${a} hx=${b} (${(rel * 100).toFixed(2)}%)`);
      return;
    }
  }
  if (USD.test(k) && (a == null || b == null)) {
    notes.push(`usd-null ${path} .${k}: ponder=${a} hx=${b}`);
    return;
  }
  diffs.push(`${path} .${k}: ponder=${JSON.stringify(a)} hx=${JSON.stringify(b)}`);
}
function cmpObj(path, a, b) {
  for (const k of new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])) cmpVal(path, k, a?.[k], b?.[k]);
}
function cmpRows(path, ra = [], rb = [], key = "id", filter = () => true) {
  const A = new Map(ra.filter(filter).map((r) => [String(r[key]).toLowerCase(), r]));
  const B = new Map(rb.filter(filter).map((r) => [String(r[key]).toLowerCase(), r]));
  for (const k of A.keys()) if (!B.has(k)) diffs.push(`${path}: row ${k} only in ponder`);
  for (const k of B.keys()) if (!A.has(k)) diffs.push(`${path}: row ${k} only in hyperindex`);
  for (const [k, a] of A) if (B.has(k)) cmpObj(`${path}[${k}]`, a, B.get(k));
  return A.size;
}

const [sa, sb] = await Promise.all([get(PONDER, "/status"), get(HX, "/status")]);
const pb = Object.values(sa ?? {})[0]?.block;
const hb = Object.values(sb ?? {})[0]?.block;
const cutBlock = Math.min(pb?.number ?? Infinity, hb?.number ?? Infinity);
const cutTs = Math.min(pb?.timestamp ?? Infinity, hb?.timestamp ?? Infinity);
const now = Math.floor(Date.now() / 1000);
console.log(`ponder  progress block ${pb?.number} (lag ${pb ? now - pb.timestamp : "?"}s)`);
console.log(`hyperix progress block ${hb?.number} (lag ${hb ? now - hb.timestamp : "?"}s)`);
console.log(`comparing data up to block ${cutBlock} / ts ${cutTs}\n`);

let counts = {};
{
  const [a, b] = await both("/stats");
  cmpObj("/stats", a, b);
}
for (const f of ["new", "trending", "graduating", "graduated"]) {
  const [a, b] = await both(`/tokens?filter=${f}&limit=500`);
  // Live counters (volume/tradeCount/last*) move with newer trades → compare those only if
  // neither indexer is past the cut; ordering differences are fine (row-matched).
  counts[`tokens:${f}`] = cmpRows(`/tokens?filter=${f}`, a.tokens, b.tokens, "address", (t) => t.launchBlock <= cutBlock);
}
const [ta] = await both("/tokens?filter=new&limit=500");
const tokens = (ta.tokens ?? []).filter((t) => t.launchBlock <= cutBlock);
const addrs = new Set();
let tradesN = 0, candlesN = 0, holdersN = 0;
for (const t of tokens) {
  const a0 = t.address;
  addrs.add(t.creator);
  {
    const [a, b] = await both(`/token/${a0}`);
    cmpObj(`/token/${a0}`, a, b);
  }
  {
    const [a, b] = await both(`/trades?token=${a0}&limit=500`);
    tradesN += cmpRows(`/trades?token=${a0}`, a.trades, b.trades, "id", (r) => r.block <= cutBlock);
    for (const r of a.trades ?? []) addrs.add(r.trader);
  }
  for (const [iv, size] of [["1m", 60], ["5m", 300], ["1h", 3600], ["1d", 86400]]) {
    const [a, b] = await both(`/candles?token=${a0}&interval=${iv}&limit=2000`);
    // only buckets that closed before the slower indexer's progress
    candlesN += cmpRows(`/candles ${a0} ${iv}`, a.candles, b.candles, "id", (r) => r.bucketTs + size <= cutTs);
  }
  {
    const [a, b] = await both(`/holders?token=${a0}&limit=500`);
    holdersN += cmpRows(`/holders?token=${a0}`, a.holders, b.holders, "id");
    for (const r of a.holders ?? []) addrs.add(r.address);
  }
}
for (const u of addrs) {
  const [a, b] = await both(`/portfolio/${u}`);
  cmpObj(`/portfolio/${u} stats`, a.stats, b.stats);
  cmpRows(`/portfolio/${u} positions`, a.positions, b.positions, "token");
}
{
  const [a, b] = await both("/top-users?limit=500");
  cmpRows("/top-users", a.users, b.users, "address");
}

console.log(`tokens=${tokens.length} trades=${tradesN} candles=${candlesN} holders=${holdersN} portfolios=${addrs.size}`);
for (const n of notes) console.log("NOTE", n);
if (diffs.length) {
  console.log(`\nDIFFS (${diffs.length}):`);
  for (const d of diffs.slice(0, 200)) console.log("  " + d);
  process.exit(1);
}
console.log("\nPARITY OK");
