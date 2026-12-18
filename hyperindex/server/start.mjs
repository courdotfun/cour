// Container entrypoint: REST API + HyperIndex in one service.
//
// 1. Binds the REST API on $PORT FIRST → `/health` is 200 within seconds of boot, so the
//    Railway deploy healthcheck passes and rollouts actually swap containers (the earlier
//    service's deploys ended FAILED because /health only answered after a slow boot).
// 2. Spawns `envio start` as a child and RESPAWNS it if it exits (crash, or the deliberate
//    exit when a new pool graduates — see src/poolIds.ts) with backoff. The API keeps
//    serving the last committed data meanwhile — zero downtime for cour-app.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---- Postgres env for HyperIndex, derived from DATABASE_URL (Railway) if not set.
function pgEnvFromUrl() {
  const u = process.env.DATABASE_URL;
  if (!u || process.env.ENVIO_PG_HOST) return;
  const url = new URL(u);
  process.env.ENVIO_PG_HOST = url.hostname;
  process.env.ENVIO_PG_PORT = url.port || "5432";
  process.env.ENVIO_PG_USER = decodeURIComponent(url.username);
  process.env.ENVIO_PG_PASSWORD = decodeURIComponent(url.password);
  process.env.ENVIO_PG_DATABASE = url.pathname.replace(/^\//, "") || "postgres";
  if (!process.env.ENVIO_PG_SSL_MODE) {
    process.env.ENVIO_PG_SSL_MODE = /railway\.internal$/.test(url.hostname) ? "false" : "require";
  }
}
pgEnvFromUrl();
process.env.ENVIO_PG_SCHEMA ||= "hx1";
process.env.ENVIO_HASURA ||= "false"; // we serve our own REST API; no Hasura
process.env.ENVIO_TUI ||= "false";
process.env.ENVIO_INDEXER_PORT ||= "9898";
// Production mode (NODE_ENV=production) has no dev fallbacks: envio reads these at load
// even with Hasura disabled, so give them explicit (unused) values.
process.env.HASURA_GRAPHQL_ENDPOINT ||= "http://127.0.0.1:8080/v1/metadata";
process.env.HASURA_GRAPHQL_ROLE ||= "admin";
process.env.HASURA_GRAPHQL_ADMIN_SECRET ||= "unused-hasura-disabled";
process.env.ENVIO_THROTTLE_CHAIN_METADATA_INTERVAL_MILLIS ||= "500";
process.env.ENVIO_THROTTLE_PRUNE_STALE_DATA_INTERVAL_MILLIS ||= "30000";
if (process.env.PORT === process.env.ENVIO_INDEXER_PORT) process.env.ENVIO_INDEXER_PORT = "9899";

const { startApi } = await import("./api.mjs");
const server = startApi();

// ---- single writer: Postgres advisory lock per schema.
// Railway rollouts briefly run the old and new container side by side; two `envio start`
// on one schema corrupt its checkpoints (seen: duplicate key envio_checkpoints_pkey). The
// lock lives on a dedicated connection, so it is released the instant the holder dies.
import pg from "pg";
const LOCK_KEY = `cour-hx:${process.env.ENVIO_PG_SCHEMA}`;
let lockClient = null;
async function acquireWriterLock() {
  if (!process.env.DATABASE_URL) return; // local/dev without Postgres URL: nothing to guard
  for (let attempt = 0; ; attempt++) {
    try {
      if (!lockClient) {
        const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
        // A dropped lock connection means the lock is gone: exit, Railway restarts us and the
        // new process re-acquires before any write (never two writers).
        c.on("error", (e) => {
          console.error("[cour-hx] writer-lock connection lost — exiting:", e?.message ?? e);
          process.exit(1);
        });
        await c.connect();
        lockClient = c;
      }
      const { rows } = await lockClient.query("select pg_try_advisory_lock(hashtext($1)) as ok", [LOCK_KEY]);
      if (rows[0].ok) {
        console.log(`[cour-hx] writer lock acquired (${LOCK_KEY})`);
        globalThis.__courHx.lock = "held";
        return;
      }
      globalThis.__courHx.lock = "waiting";
      if (attempt % 10 === 0) console.log(`[cour-hx] another instance holds ${LOCK_KEY} — waiting (API keeps serving)`);
    } catch (e) {
      console.warn("[cour-hx] writer lock error:", e?.message ?? e);
      try { await lockClient?.end(); } catch {}
      lockClient = null;
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

// ---- envio child with respawn
let child = null;
let stopping = false;
let restarts = 0;
let backoffMs = 2_000;
globalThis.__courHx = { restarts: 0, lastExit: null, startedAt: null, lock: "none" };

async function launch() {
  await acquireWriterLock();
  const bin = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "envio.cmd" : "envio");
  const startedAt = Date.now();
  globalThis.__courHx.startedAt = new Date(startedAt).toISOString();
  console.log(`[cour-hx] starting envio (schema ${process.env.ENVIO_PG_SCHEMA}, restart #${restarts})`);
  child = spawn(bin, ["start"], { cwd: ROOT, env: process.env, stdio: "inherit" });
  child.on("exit", (code, signal) => {
    child = null;
    globalThis.__courHx.lastExit = { code, signal, at: new Date().toISOString() };
    if (stopping) return;
    const ranMs = Date.now() - startedAt;
    if (ranMs > 5 * 60_000) backoffMs = 2_000; // healthy run → reset backoff
    restarts++;
    globalThis.__courHx.restarts = restarts;
    const planned = code === 75; // new-pool self-restart (src/handlers/cour.ts)
    const wait = planned ? 1_000 : backoffMs;
    console.warn(`[cour-hx] envio exited (code=${code} signal=${signal}) after ${Math.round(ranMs / 1000)}s — respawn in ${wait}ms`);
    if (!planned) backoffMs = Math.min(backoffMs * 2, 60_000);
    setTimeout(launch, wait);
  });
}
launch();

function shutdown(sig) {
  stopping = true;
  console.log(`[cour-hx] ${sig} — stopping`);
  if (child) child.kill("SIGTERM");
  // the writer lock is released when this process (its connection) exits
  server.close?.();
  setTimeout(() => process.exit(0), 8_000).unref();
  if (!child) process.exit(0);
  child?.on("exit", () => process.exit(0));
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
