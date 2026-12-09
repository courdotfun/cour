// Single-process stock-price snapshot poller.
//
// Every SNAPSHOT_INTERVAL_MS this ONE monitor process fetches cour-app's
// /api/stocks (the single source of truth for real off-chain v3 TWAP prices) and
// writes a per-minute row per stock into app-db `app.stock_snapshots`. cour-app
// reads these to compute a real 24h change when a pool's v3 observation ring is
// too short to serve observe([86400,…]). Running it here (not per serverless
// instance) guarantees exactly one writer. Idempotent per (token, minute-bucket).
import pg from 'pg';
import { config } from './config.js';
import { logger } from './logger.js';

let pool: pg.Pool | null = null;
function getPool(): pg.Pool | null {
  if (!config.appDbUrl) return null;
  if (!pool) {
    const internal = /railway\.internal/.test(config.appDbUrl);
    // Strip sslmode from the query string: pg honours `sslmode=require` in the URL
    // over the explicit `ssl` option, which rejects Railway's proxy self-signed cert.
    const connectionString = config.appDbUrl.replace(/([?&])sslmode=[^&]*(&|$)/, (_m, p1, p2) => (p2 === '&' ? p1 : '')).replace(/[?&]$/, '');
    pool = new pg.Pool({
      connectionString,
      max: 2,
      ssl: internal ? false : { rejectUnauthorized: false },
      connectionTimeoutMillis: 8_000,
      idleTimeoutMillis: 30_000,
    });
  }
  return pool;
}

async function ensureTable(p: pg.Pool): Promise<void> {
  await p.query('CREATE SCHEMA IF NOT EXISTS app');
  await p.query(
    `CREATE TABLE IF NOT EXISTS app.stock_snapshots (
       token text NOT NULL,
       bucket_ts bigint NOT NULL,
       price_usd double precision NOT NULL,
       created_at timestamptz NOT NULL DEFAULT now(),
       PRIMARY KEY (token, bucket_ts)
     )`,
  );
  await p.query(
    'CREATE INDEX IF NOT EXISTS stock_snapshots_token_ts_idx ON app.stock_snapshots (token, bucket_ts)',
  );
}

type StockRow = { token?: string; priceUsd?: number | null };

async function snapshotOnce(p: pg.Pool): Promise<number> {
  const res = await fetch(config.stocksApiUrl, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`stocks api ${res.status}`);
  const body = (await res.json()) as { stocks?: StockRow[] };
  const rows = (body.stocks ?? []).filter((s) => s.token && typeof s.priceUsd === 'number' && (s.priceUsd as number) > 0);
  const bucket = Math.floor(Date.now() / 60000) * 60; // minute bucket, unix seconds
  let n = 0;
  for (const s of rows) {
    await p.query(
      `INSERT INTO app.stock_snapshots (token, bucket_ts, price_usd)
       VALUES ($1, $2, $3) ON CONFLICT (token, bucket_ts) DO NOTHING`,
      [(s.token as string).toLowerCase(), bucket, s.priceUsd],
    );
    n++;
  }
  return n;
}

/** Start the snapshot loop. Returns a stop function. No-op if APP_DATABASE_URL unset. */
export function startStockSnapshot(): () => void {
  const p = getPool();
  if (!p) {
    logger.info('Stock snapshot poller disabled (APP_DATABASE_URL not set)');
    return () => {};
  }
  let timer: NodeJS.Timeout | null = null;
  let ready = false;
  const tick = async () => {
    try {
      if (!ready) { await ensureTable(p); ready = true; }
      const n = await snapshotOnce(p);
      logger.info('Stock snapshot written', { stocks: n });
    } catch (e) {
      logger.warn('Stock snapshot failed', { error: String((e as Error).message).slice(0, 160) });
    }
  };
  void tick();
  timer = setInterval(() => void tick(), config.snapshotIntervalMs);
  return () => { if (timer) clearInterval(timer); };
}
