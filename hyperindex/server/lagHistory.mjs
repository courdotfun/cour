// Persistent lag samples (1/min/chain) for the "lag ≤ 60s stable for 24h" cutover gate.
// Stored in schema `hx_ops` (outside HyperIndex's own schema, survives restarts/redeploys).
import { lagState } from "./progress.mjs";
import { ACTIVE_CHAINS } from "./chains.mjs";

const OPS = process.env.HX_OPS_SCHEMA || "hx_ops";
let ready = false;

async function ensure(pool) {
  if (ready) return;
  await pool.query(`create schema if not exists "${OPS}"`);
  await pool.query(`create table if not exists "${OPS}".lag_samples (
    ts timestamptz not null default now(),
    chain_id int not null,
    block bigint,
    lag_s int,
    primary key (chain_id, ts))`);
  ready = true;
}

export function startLagRecorder(pool) {
  const tick = async () => {
    try {
      await ensure(pool);
      const s = lagState();
      for (const ch of ACTIVE_CHAINS) {
        const st = s[ch.id];
        // No sample yet (process just booted / metrics down) is recorded as NULL lag = "unknown",
        // which the summary counts against stability.
        await pool.query(`insert into "${OPS}".lag_samples (chain_id, block, lag_s) values ($1,$2,$3)`, [
          ch.id,
          st?.block ?? null,
          st?.lagSeconds ?? null,
        ]);
      }
      await pool.query(`delete from "${OPS}".lag_samples where ts < now() - interval '14 days'`);
    } catch (e) {
      console.warn("[cour-hx] lag recorder:", e?.message ?? e);
    }
  };
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 60_000).unref();
}

/** Summary over the last `hours` (default 24) per active chain. */
export async function lagSummary(pool, hours = 24, thresholdS = 60) {
  await ensure(pool);
  const { rows } = await pool.query(
    `select chain_id as "chainId",
            count(*)::int as samples,
            count(lag_s)::int as known,
            min(ts) as "firstSample", max(ts) as "lastSample",
            max(lag_s)::int as "maxLagS",
            percentile_cont(0.5) within group (order by lag_s)::int as "p50LagS",
            percentile_cont(0.99) within group (order by lag_s)::int as "p99LagS",
            count(*) filter (where lag_s > $2 or lag_s is null)::int as "samplesOverThreshold"
       from "${OPS}".lag_samples
      where ts > now() - make_interval(hours => $1)
      group by chain_id order by chain_id`,
    [hours, thresholdS],
  );
  const expected = hours * 60;
  return rows.map((r) => {
    const coverage = r.samples / expected;
    const spanH = r.firstSample ? (Date.parse(r.lastSample) - Date.parse(r.firstSample)) / 3.6e6 : 0;
    return {
      ...r,
      thresholdS,
      windowHours: hours,
      observedHours: Number(spanH.toFixed(2)),
      coverage: Number(coverage.toFixed(3)),
      // Gate: a full window observed, ≥95% minute coverage, and NO sample over threshold.
      stable: spanH >= hours - 0.25 && coverage >= 0.95 && r.samplesOverThreshold === 0,
    };
  });
}
