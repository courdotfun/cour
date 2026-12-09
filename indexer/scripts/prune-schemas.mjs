// One-off: drop stale Ponder schemas, keeping ONLY the active one (cour13) and any
// non-ponder schemas (public, information_schema, app, etc.). Lists schema sizes
// before and after. Runs inside the indexer container (has DATABASE_URL + pg).
//
// Usage (Railway): set start command to `node scripts/prune-schemas.mjs` for one boot,
// or `railway run` with the private DATABASE_URL. KEEP = the live schema.
import pg from "pg";

const KEEP = process.env.KEEP_SCHEMA || "cour13";
const DRY = process.env.PRUNE_DRY === "1";
const url = process.env.DATABASE_URL;
if (!url) { console.error("no DATABASE_URL"); process.exit(1); }

const client = new pg.Client({ connectionString: url, ssl: /railway\.internal/.test(url) ? false : { rejectUnauthorized: false } });
await client.connect();

async function sizes() {
  const { rows } = await client.query(`
    SELECT nspname AS schema,
           COALESCE(SUM(pg_total_relation_size(c.oid)),0) AS bytes
    FROM pg_namespace n
    LEFT JOIN pg_class c ON c.relnamespace = n.oid
    GROUP BY nspname ORDER BY bytes DESC`);
  return rows;
}

function fmt(b) { b = Number(b); const u = ["B","KB","MB","GB"]; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return b.toFixed(1) + u[i]; }

const before = await sizes();
console.log("=== schemas BEFORE ===");
for (const r of before) console.log(`  ${r.schema.padEnd(24)} ${fmt(r.bytes)}`);

// Ponder schemas look like cour<N>. Keep KEEP; never touch system/app schemas.
const SYSTEM = new Set(["public", "information_schema", "pg_catalog", "pg_toast"]);
const toDrop = before
  .map((r) => r.schema)
  .filter((s) => /^cour\d+$/.test(s) && s !== KEEP && !SYSTEM.has(s));

console.log(`\nKEEP=${KEEP}  DRY=${DRY}`);
console.log("to DROP:", toDrop.length ? toDrop.join(", ") : "(none)");

if (!DRY) {
  for (const s of toDrop) {
    process.stdout.write(`  DROP SCHEMA ${s} ... `);
    await client.query(`DROP SCHEMA IF EXISTS "${s}" CASCADE`);
    console.log("done");
  }
  const after = await sizes();
  console.log("\n=== schemas AFTER ===");
  for (const r of after) console.log(`  ${r.schema.padEnd(24)} ${fmt(r.bytes)}`);
  // DB-wide size
  const { rows } = await client.query("SELECT pg_database_size(current_database()) AS b");
  console.log(`\ndatabase size: ${fmt(rows[0].b)}`);
}
await client.end();
console.log("PRUNE_COMPLETE");
