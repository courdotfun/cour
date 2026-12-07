// Indexer Postgres disk-usage probe (for the volume > threshold alert).
// Optional: only active when INDEXER_DATABASE_URL is set. Connects to the indexer's
// Postgres over Railway's private network (postgres.railway.internal, no SSL) and sums
// pg_database_size across the cluster as a proxy for volume usage.
import pg from 'pg';
import { config } from './config.js';

let pool: pg.Pool | null = null;

function getPool(): pg.Pool | null {
  if (!config.indexerDbUrl) return null;
  if (!pool) {
    const internal = /railway\.internal/.test(config.indexerDbUrl);
    pool = new pg.Pool({
      connectionString: config.indexerDbUrl,
      max: 2,
      // Railway's private network is already encrypted at the platform layer and the
      // internal Postgres has no public TLS cert; only require SSL for external hosts.
      ssl: internal ? false : { rejectUnauthorized: false },
      connectionTimeoutMillis: 8_000,
      idleTimeoutMillis: 30_000,
    });
  }
  return pool;
}

/** Total bytes used by all databases in the indexer's Postgres cluster, or null if unconfigured. */
export async function indexerClusterBytes(): Promise<number | null> {
  const p = getPool();
  if (!p) return null;
  const r = await p.query('SELECT COALESCE(SUM(pg_database_size(datname)), 0)::bigint AS b FROM pg_database');
  return Number(r.rows[0].b);
}
