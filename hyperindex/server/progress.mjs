// Per-chain indexing progress + lag, for /status, /ready, /chains.
//
// Source: HyperIndex's own Prometheus endpoint (127.0.0.1:ENVIO_INDEXER_PORT/metrics):
//   envio_progress_block{...chainId...}              — last block processed AND stored
//   envio_progress_block_time_seconds{...chainId...} — its timestamp (realtime only)
// During backfill the time series is absent, so the block's timestamp is read once via
// RPC (cached per block). Lag = now − timestamp of the last stored block.
import { ACTIVE_CHAINS } from "./chains.mjs";

const MPORT = process.env.ENVIO_INDEXER_PORT || process.env.METRICS_PORT || 9898;
// envio may bind IPv4 or IPv6 loopback depending on the platform — try both.
const METRICS_URLS = [`http://127.0.0.1:${MPORT}/metrics`, `http://localhost:${MPORT}/metrics`, `http://[::1]:${MPORT}/metrics`];
let lastMetricsError = null;
let lastRaw = "";
let lastFull = "";
async function fetchMetrics() {
  for (const u of METRICS_URLS) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(5_000) });
      if (r.ok) { lastMetricsError = null; return await r.text(); }
      lastMetricsError = `${u} -> ${r.status}`;
    } catch (e) { lastMetricsError = `${u} -> ${e?.cause?.code || e?.message || e}`; }
  }
  throw new Error(lastMetricsError);
}
const state = {}; // chainId -> { block, timestamp, lagSeconds, updatedAt, source }
const tsCache = new Map(); // `${chainId}:${block}` -> ts

function parseSeries(text, name) {
  const out = {};
  const re = new RegExp(String.raw`^${name}\{([^}]*)\}\s+([0-9.eE+-]+)`, "gm");
  let m;
  while ((m = re.exec(text))) {
    const id = /chain(?:_id|Id)?="(\d+)"/.exec(m[1])?.[1];
    if (id) out[id] = Number(m[2]);
  }
  return out;
}

async function blockTimestamp(chain, block) {
  const key = `${chain.id}:${block}`;
  if (tsCache.has(key)) return tsCache.get(key);
  const url = process.env[chain.rpcEnv] || chain.publicRpc;
  if (!url) return null;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBlockByNumber", params: ["0x" + block.toString(16), false] }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json();
  const ts = body?.result?.timestamp ? Number(BigInt(body.result.timestamp)) : null;
  if (ts != null) {
    if (tsCache.size > 500) tsCache.clear();
    tsCache.set(key, ts);
  }
  return ts;
}

async function poll() {
  let text;
  try {
    text = await fetchMetrics();
    lastFull = text;
    lastRaw = text
      .split("\n")
      .filter((l) => /^envio_(progress|indexing_buffer_block|source|fetching_block_range_total|height|chain_height)/.test(l) || (/^envio_/.test(l) && /height|subscri|stream|poll/i.test(l)))
      .slice(0, 60)
      .join("\n");
  } catch {
    // indexer process (re)starting — keep last known values, lag keeps growing honestly
    const now = Math.floor(Date.now() / 1000);
    for (const s of Object.values(state)) if (s.timestamp) s.lagSeconds = Math.max(0, now - s.timestamp);
    return;
  }
  const blocks = parseSeries(text, "envio_progress_block");
  const times = parseSeries(text, "envio_progress_block_time_seconds");
  const now = Math.floor(Date.now() / 1000);
  for (const ch of ACTIVE_CHAINS) {
    const block = blocks[ch.id];
    if (block == null) continue;
    let ts = times[ch.id] ?? null;
    let source = "metrics";
    if (ts == null) {
      try {
        ts = await blockTimestamp(ch, block);
        source = "rpc";
      } catch {
        ts = null;
      }
    }
    state[ch.id] = {
      block,
      timestamp: ts,
      lagSeconds: ts != null ? Math.max(0, now - ts) : null,
      updatedAt: now,
      source,
    };
  }
}

export function startProgressPoller() {
  poll().catch(() => {});
  setInterval(() => poll().catch(() => {}), Number(process.env.PROGRESS_POLL_MS || 5_000)).unref();
}

export function lagState() {
  return state;
}

/** Diagnostics: the progress-related metric lines last scraped + last scrape error. */
export function metricsDebug() {
  return { lastMetricsError, lines: lastRaw };
}
export function metricsFull() {
  return lastFull;
}
