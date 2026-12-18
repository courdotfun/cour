// COUR REST API over the HyperIndex Postgres schema.
//
// REST API for cour-app: paths and JSON shapes of the former Ponder API (camelCase keys, bigint → string,
// Token/UserStats `address`). Listings (/tokens, /trades without ?token, /top-users, /stats holders) contain only
// `listed` tokens (excluded tokens: src/deployment.json). Additions:
//   • every row carries `chainId`
//   • every list/detail endpoint accepts an optional `?chainId=` filter (default: all chains)
//   • /status  — Ponder-compatible `{ <chainKey>: { id, block: { number, timestamp } } }`
//   • /health  — 200 as soon as this HTTP server is bound (independent of sync state) →
//                Railway's deploy healthcheck passes on cold boot (the Ponder deploy bug).
//   • /ready   — 200 only when every active chain is within READY_MAX_LAG_S of the tip.
//   • /chains  — chain registry + per-chain progress/lag.
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import pg from "pg";

import { lagState, metricsDebug, metricsFull, startProgressPoller } from "./progress.mjs";
import { ACTIVE_CHAINS, CHAINS } from "./chains.mjs";
import { lagSummary, startLagRecorder } from "./lagHistory.mjs";

const SCHEMA = process.env.ENVIO_PG_SCHEMA || process.env.ENVIO_PG_PUBLIC_SCHEMA || "public";
const PORT = Number(process.env.PORT || 42069);
const READY_MAX_LAG_S = Number(process.env.READY_MAX_LAG_S || 120);

// int8/numeric come back as strings (= Ponder's bigint→string JSON). Keep that.
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.API_PG_MAX || 5),
  ssl: /sslmode=require/.test(process.env.DATABASE_URL || "") ? { rejectUnauthorized: false } : undefined,
});

// ------------------------------------------------------------------ column mapping
// HyperIndex stores columns in snake_case (config.yaml column_name_format). We introspect
// the real column names once and map them back to the Ponder camelCase field names, so
// the API never hardcodes the storage naming.
const FIELDS = {
  Token: ["address", "name", "symbol", "metadataURI", "creator", "stock", "stockDecimals", "feeBps", "mode",
    "feeRecipient", "listed", "launchedAt", "launchBlock", "launchTx", "poolId", "tokenIsZero", "sqrtStart", "sqrtGrad",
    "curveLiquidity", "curveTokens", "startMcQuote", "graduationRaise", "usdPriced", "graduated", "graduatedAt",
    "graduationTx", "lpLiquidity", "lastSqrtPriceX96", "progressBps", "lastPriceStock", "lastPriceUsd", "volumeStock",
    "volumeUsd", "tradeCount", "lastTradeAt"],
  Trade: ["id", "token", "listed", "source", "side", "trader", "sender", "stockAmount", "tokenAmount", "fee", "tax",
    "priceStock", "priceUsd", "sqrtPriceX96", "txHash", "logIndex", "ts", "block"],
  Candle: ["id", "token", "interval", "bucketTs", "openStock", "highStock", "lowStock", "closeStock", "openUsd",
    "highUsd", "lowUsd", "closeUsd", "volumeStock", "volumeUsd", "ts"],
  Holder: ["id", "token", "address", "balance", "isExcluded"],
  UserStats: ["address", "volumeUsd", "tradeCount", "launchCount"],
  GlobalStat: ["id", "totalTokens", "totalGraduated", "totalTrades", "totalVolumeUsd"],
};
// Entities whose Ponder primary key was `address` (HyperIndex: `id`).
const ID_AS = { Token: "address", UserStats: "address" };
const norm = (s) => s.toLowerCase().replace(/_/g, "");

let COLS = null; // { Entity: { camel: actualColumn } }
async function loadColumns() {
  const { rows } = await pool.query(
    `select table_name, column_name from information_schema.columns where table_schema = $1`,
    [SCHEMA],
  );
  const byTable = {};
  for (const r of rows) (byTable[r.table_name] ??= []).push(r.column_name);
  const out = {};
  for (const [ent, fields] of Object.entries(FIELDS)) {
    const tname = Object.keys(byTable).find((t) => t === ent) ?? Object.keys(byTable).find((t) => norm(t) === norm(ent));
    if (!tname) continue;
    const cols = byTable[tname];
    const m = { __table: tname };
    for (const f of fields) {
      const want = ID_AS[ent] === f ? "id" : f;
      const c = cols.find((x) => x === want) ?? cols.find((x) => norm(x) === norm(want));
      if (c) m[f] = c;
    }
    m.chainId = cols.find((x) => norm(x) === "chainid");
    out[ent] = m;
  }
  return out;
}
async function cols() {
  if (!COLS || Object.keys(COLS).length < Object.keys(FIELDS).length) COLS = await loadColumns();
  return COLS;
}
const q = (id) => `"${String(id).replace(/"/g, '""')}"`;
async function T(ent) {
  const c = (await cols())[ent];
  if (!c) throw Object.assign(new Error(`table for ${ent} not ready`), { status: 503 });
  return { t: `${q(SCHEMA)}.${q(c.__table)}`, c: (f) => q(c[f] ?? f), map: c };
}
/** Select list `"col" as "camelField"` for every known field (+ chainId). */
function selectList(m, alias = "") {
  const p = alias ? `${alias}.` : "";
  const parts = Object.entries(m)
    .filter(([k, v]) => k !== "__table" && v)
    .map(([k, v]) => `${p}${q(v)} as ${q(k)}`);
  return parts.join(", ");
}

// ------------------------------------------------------------------ helpers
function j(c, data, status = 200) {
  const body = JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  return c.body(body, status, { "Content-Type": "application/json" });
}
function clampLimit(v, def, max = 500) {
  const n = Number(v ?? def);
  if (!Number.isFinite(n) || n <= 0) return def;
  return Math.min(Math.floor(n), max);
}
/** Optional ?chainId= filter → [sqlFragment, params] (appends to `params`). */
function chainFilter(c, colExpr, params) {
  const v = c.req.query("chainId");
  if (v === undefined || v === "" || v === "all") return "true";
  const id = Number(v);
  if (!Number.isInteger(id)) return "false";
  params.push(id);
  return `${colExpr} = $${params.length}`;
}
// Postgres double precision comes back as number; int as number; numeric as string. Done.

const app = new Hono();
app.onError((err, c) => j(c, { error: err.status === 503 ? "warming_up" : "internal_error" }, err.status || 500));

// ------------------------------------------------------------------ health
app.get("/health", (c) => c.text("ok"));
app.get("/ready", (c) => {
  const s = lagState();
  const ok = ACTIVE_CHAINS.every((ch) => s[ch.id]?.lagSeconds != null && s[ch.id].lagSeconds <= READY_MAX_LAG_S);
  return j(c, { ready: ok, maxLagSeconds: READY_MAX_LAG_S, chains: s }, ok ? 200 : 503);
});
app.get("/status", (c) => {
  // Ponder-compatible: cour-app reads Object.values(body)[0].block.timestamp.
  const s = lagState();
  const out = {};
  for (const ch of ACTIVE_CHAINS) {
    const st = s[ch.id];
    out[ch.key] = { id: ch.id, block: st?.block != null ? { number: st.block, timestamp: st.timestamp } : null };
  }
  return j(c, out);
});
app.get("/chains", (c) => {
  const s = lagState();
  return j(c, {
    chains: Object.values(CHAINS).map((ch) => ({ id: ch.id, key: ch.key, name: ch.name, active: ch.active, ...(s[ch.id] ?? {}) })),
  });
});

app.get("/lag-history", async (c) => {
  const hours = Math.min(Math.max(Number(c.req.query("hours") ?? 24) || 24, 1), 336);
  const thr = Number(c.req.query("threshold") ?? 60) || 60;
  return j(c, { chains: await lagSummary(pool, hours, thr) });
});
app.get("/debug/metrics", (c) =>
  c.text(
    metricsFull()
      .split("\n")
      .filter((l) => l.startsWith("envio_"))
      .join("\n"),
  ),
);
app.get("/debug/envio-chains", async (c) => {
  const { rows } = await pool.query(`select * from ${q(SCHEMA)}.envio_chains`);
  return j(c, { rows });
});
app.get("/debug/progress", (c) => j(c, { ...metricsDebug(), supervisor: globalThis.__courHx ?? null }));

// ------------------------------------------------------------------ /stats
app.get("/stats", async (c) => {
  const g = await T("GlobalStat");
  const h = await T("Holder");
  const tk = await T("Token");
  const p1 = [];
  const f1 = chainFilter(c, g.c("chainId"), p1);
  const { rows } = await pool.query(
    `select coalesce(sum(${g.c("totalTokens")}),0)::int as "totalTokens",
            coalesce(sum(${g.c("totalGraduated")}),0)::int as "totalGraduated",
            coalesce(sum(${g.c("totalTrades")}),0)::int as "totalTrades",
            coalesce(sum(${g.c("totalVolumeUsd")}),0)::float8 as "totalVolumeUsd"
       from ${g.t} where ${f1}`,
    p1,
  );
  const p2 = [];
  const f2 = chainFilter(c, h.c("chainId"), p2);
  const hc = await pool.query(
    `select count(distinct ${h.c("address")})::int as n from ${h.t}
      where ${h.c("isExcluded")} = false and ${h.c("balance")} > 0 and ${f2}
        and ${h.c("token")} in (select ${tk.c("address")} from ${tk.t} where ${tk.c("listed")} = true)`,
    p2,
  );
  return j(c, { ...rows[0], uniqueHolders: hc.rows[0]?.n ?? 0 });
});

// ------------------------------------------------------------------ /tokens
app.get("/tokens", async (c) => {
  const filter = c.req.query("filter") ?? "new";
  const limit = clampLimit(c.req.query("limit"), 50);
  const offset = Number(c.req.query("offset") ?? 0) || 0;
  const t = await T("Token");
  const params = [];
  const where = [chainFilter(c, t.c("chainId"), params), `${t.c("listed")} = true`];
  // ?filter=trending24h → tokens with ≥1 trade in the last rolling 24h, ranked by REAL 24h volume
  // (tokens × priceUsd at each trade — the same formula as /top-users?window=24h). Empty when no trades.
  if (filter === "trending24h") {
    const tr = await T("Trade");
    params.push(Math.floor(Date.now() / 1000) - 86400);
    const since = `$${params.length}`;
    params.push(limit, offset);
    const { rows } = await pool.query(
      `with v as (
         select ${tr.c("token")} as tok, ${tr.c("chainId")} as cid,
                coalesce(sum((${tr.c("tokenAmount")}::numeric / 1e18) * coalesce(${tr.c("priceUsd")}, 0)), 0)::float8 as vol,
                count(*)::int as n
           from ${tr.t} where ${tr.c("ts")} >= ${since} group by 1, 2)
       select ${selectList(t.map, "k")}, v.vol as "volume24hUsd", v.n as "trades24h"
         from ${t.t} k join v on v.tok = k.${t.c("address")} and v.cid = k.${t.c("chainId")}
        where ${where.join(" and ").replaceAll(t.c("chainId"), "k." + t.c("chainId")).replaceAll(t.c("listed"), "k." + t.c("listed"))}
        order by v.vol desc, v.n desc, k.${t.c("address")} limit $${params.length - 1} offset $${params.length}`,
      params,
    );
    return j(c, { filter, limit, offset, tokens: rows });
  }
  let order = `${t.c("launchedAt")} desc`;
  switch (filter) {
    case "trending":
      order = `${t.c("volumeUsd")} desc`;
      break;
    case "graduating":
      where.push(`${t.c("graduated")} = false`);
      order = `${t.c("progressBps")} desc`;
      break;
    case "graduated":
      where.push(`${t.c("graduated")} = true`);
      order = `${t.c("graduatedAt")} desc nulls last`;
      break;
  }
  params.push(limit, offset);
  const { rows } = await pool.query(
    `select ${selectList(t.map)} from ${t.t} where ${where.join(" and ")}
      order by ${order}, ${t.c("address")} limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  return j(c, { filter, limit, offset, tokens: rows });
});

// ------------------------------------------------------------------ /token/:addr
app.get("/token/:addr", async (c) => {
  const addr = c.req.param("addr").toLowerCase();
  const t = await T("Token");
  const h = await T("Holder");
  const params = [addr];
  const f = chainFilter(c, t.c("chainId"), params);
  const { rows } = await pool.query(
    `select ${selectList(t.map)} from ${t.t} where ${t.c("address")} = $1 and ${f}
      order by ${t.c("chainId")} limit 1`,
    params,
  );
  if (!rows.length) return j(c, { error: "not found" }, 404);
  const hc = await pool.query(
    `select count(*)::int as n from ${h.t} where ${h.c("token")} = $1 and ${h.c("chainId")} = $2
       and ${h.c("isExcluded")} = false and ${h.c("balance")} > 0`,
    [addr, rows[0].chainId],
  );
  return j(c, { ...rows[0], holderCount: hc.rows[0]?.n ?? 0 });
});

// ------------------------------------------------------------------ /candles
app.get("/candles", async (c) => {
  const token = c.req.query("token")?.toLowerCase();
  const interval = c.req.query("interval") ?? "1m";
  const limit = clampLimit(c.req.query("limit"), 500, 2000);
  if (!token) return j(c, { error: "token required" }, 400);
  const k = await T("Candle");
  const params = [token, interval];
  const f = chainFilter(c, k.c("chainId"), params);
  params.push(limit);
  const { rows } = await pool.query(
    `select ${selectList(k.map)} from ${k.t}
      where ${k.c("token")} = $1 and ${k.c("interval")} = $2 and ${f}
      order by ${k.c("bucketTs")} desc limit $${params.length}`,
    params,
  );
  return j(c, { token, interval, candles: rows.reverse() });
});

// ------------------------------------------------------------------ /trades
app.get("/trades", async (c) => {
  const token = c.req.query("token")?.toLowerCase();
  const limit = clampLimit(c.req.query("limit"), 50);
  const offset = Number(c.req.query("offset") ?? 0) || 0;
  const t = await T("Trade");
  const params = [];
  const where = [chainFilter(c, t.c("chainId"), params)];
  if (token) {
    params.push(token);
    where.push(`${t.c("token")} = $${params.length}`);
  } else {
    where.push(`${t.c("listed")} = true`); // global feed / per-trader lists are listings
  }
  const trader = c.req.query("trader")?.toLowerCase();
  if (trader) {
    params.push(trader);
    where.push(`${t.c("trader")} = $${params.length}`);
  }
  params.push(limit, offset);
  const { rows } = await pool.query(
    `select ${selectList(t.map)} from ${t.t} where ${where.join(" and ")}
      order by ${t.c("ts")} desc, ${t.c("logIndex")} desc limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  return j(c, { token: token ?? null, limit, offset, trades: rows });
});

// ------------------------------------------------------------------ /holders
app.get("/holders", async (c) => {
  const token = c.req.query("token")?.toLowerCase();
  const limit = clampLimit(c.req.query("limit"), 100);
  if (!token) return j(c, { error: "token required" }, 400);
  const h = await T("Holder");
  const params = [token];
  const f = chainFilter(c, h.c("chainId"), params);
  params.push(limit);
  const { rows } = await pool.query(
    `select ${selectList(h.map)} from ${h.t}
      where ${h.c("token")} = $1 and ${h.c("isExcluded")} = false and ${h.c("balance")} > 0 and ${f}
      order by ${h.c("balance")} desc limit $${params.length}`,
    params,
  );
  return j(c, { token, count: rows.length, holders: rows });
});

// ------------------------------------------------------------------ /portfolio/:addr
app.get("/portfolio/:addr", async (c) => {
  const addr = c.req.param("addr").toLowerCase();
  const h = await T("Holder");
  const t = await T("Token");
  const u = await T("UserStats");
  const params = [addr];
  const f = chainFilter(c, `h.${h.c("chainId")}`, params);
  const { rows: holdings } = await pool.query(
    `select h.${h.c("token")} as "token", h.${h.c("balance")} as "balance", h.${h.c("chainId")} as "chainId",
            t.${t.c("name")} as "name", t.${t.c("symbol")} as "symbol",
            t.${t.c("lastPriceStock")} as "lastPriceStock", t.${t.c("lastPriceUsd")} as "lastPriceUsd",
            t.${t.c("graduated")} as "graduated"
       from ${h.t} h left join ${t.t} t
         on t.${t.c("address")} = h.${h.c("token")} and t.${t.c("chainId")} = h.${h.c("chainId")}
      where h.${h.c("address")} = $1 and h.${h.c("balance")} > 0 and ${f}
      order by h.${h.c("balance")} desc`,
    params,
  );
  const p2 = [addr];
  const f2 = chainFilter(c, u.c("chainId"), p2);
  const st = await pool.query(
    `select $1::text as "address", coalesce(sum(${u.c("volumeUsd")}),0)::float8 as "volumeUsd",
            coalesce(sum(${u.c("tradeCount")}),0)::int as "tradeCount",
            coalesce(sum(${u.c("launchCount")}),0)::int as "launchCount", count(*)::int as n
       from ${u.t} where ${u.c("address")} = $1 and ${f2}`,
    p2,
  );
  const s = st.rows[0];
  const stats = { address: addr, volumeUsd: s.volumeUsd, tradeCount: s.tradeCount, launchCount: s.launchCount };
  const positions = holdings.map((r) => {
    const whole = Number(r.balance) / 1e18;
    const valueUsd = r.lastPriceUsd != null ? whole * r.lastPriceUsd : null;
    return { ...r, balanceWhole: whole, valueUsd };
  });
  const totalValueUsd = positions.reduce((a, p) => a + (p.valueUsd ?? 0), 0);
  return j(c, { address: addr, stats, totalValueUsd, positions });
});

// ------------------------------------------------------------------ /top-users
app.get("/top-users", async (c) => {
  const limit = clampLimit(c.req.query("limit"), 50);
  // ?window=24h → rank by REAL rolling 24h volume from trades (volume = tokens × priceUsd at the
  // trade). Response carries `window` so the client labels what it actually got.
  if (c.req.query("window") === "24h") {
    const t = await T("Trade");
    const params = [Math.floor(Date.now() / 1000) - 86400];
    const f = chainFilter(c, t.c("chainId"), params);
    params.push(limit);
    const { rows } = await pool.query(
      `select ${t.c("trader")} as "address",
              coalesce(sum((${t.c("tokenAmount")}::numeric / 1e18) * coalesce(${t.c("priceUsd")}, 0)), 0)::float8 as "volumeUsd",
              count(*)::int as "tradeCount"
         from ${t.t} where ${t.c("ts")} >= $1 and ${t.c("listed")} = true and ${f}
        group by ${t.c("trader")} order by 2 desc, 3 desc limit $${params.length}`,
      params,
    );
    return j(c, { limit, window: "24h", users: rows });
  }
  const u = await T("UserStats");
  const params = [];
  const f = chainFilter(c, u.c("chainId"), params);
  params.push(limit);
  // Aggregate across chains (per-chain rows) → one row per address, Ponder shape.
  const { rows } = await pool.query(
    `select ${u.c("address")} as "address", sum(${u.c("volumeUsd")})::float8 as "volumeUsd",
            sum(${u.c("tradeCount")})::int as "tradeCount", sum(${u.c("launchCount")})::int as "launchCount"
       from ${u.t} where ${f} group by ${u.c("address")}
      order by 2 desc limit $${params.length}`,
    params,
  );
  return j(c, { limit, window: "all", users: rows });
});

export function startApi() {
  startProgressPoller();
  if (process.env.HX_LAG_RECORDER !== "0") startLagRecorder(pool);
  const server = serve({ fetch: app.fetch, port: PORT, hostname: "::" }, (info) => {
    console.log(`[cour-hx api] listening on [::]:${info.port} (schema ${SCHEMA})`);
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("api.mjs")) startApi();
