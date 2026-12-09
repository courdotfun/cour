// Indexer lag stopgap (interim fix — see docs/INDEXER_LAG.md option c).
//
// Ponder's realtime can't keep pace with this ~10 blocks/s chain (~5 blocks/s), so
// lag grows. On restart it re-enters FAST historical sync (getLogs ranges) and closes
// the gap, then resumes realtime. This watcher restarts the indexer when it falls too
// far behind, bounding max lag — WITH SAFEGUARDS:
//   • restart only if lag > threshold AND the indexer /health is OK (never restart
//     while it is still catching up — i.e. only when it is "stuck" realtime-behind,
//     detected via /ready=200 + lag high, not during backfill where /ready=503),
//   • at most N restarts per rolling hour; if exceeded → STOP auto-restarting + alert,
//   • every restart is logged + alerted (Telegram).
import { config } from './config.js';
import { logger } from './logger.js';
import { sendAlert } from './telegram.js';

const RAILWAY_GQL = 'https://backboard.railway.app/graphql/v2';

async function fetchJson(url: string, opts?: RequestInit, timeoutMs = 12_000): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...opts, signal: ctrl.signal });
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

/** Indexer lag in seconds (now - latest indexed block ts), or null if unreachable. */
async function indexerLag(): Promise<{ lagS: number | null; ready: boolean; healthy: boolean }> {
  let ready = false, healthy = false, lagS: number | null = null;
  try {
    const h = await fetch(`${config.indexerStatusUrl}/health`, { signal: AbortSignal.timeout(8000) });
    healthy = h.ok;
    const rd = await fetch(`${config.indexerStatusUrl}/ready`, { signal: AbortSignal.timeout(8000) });
    ready = rd.ok;
    const s = (await fetchJson(`${config.indexerStatusUrl}/status`)) as Record<string, { block?: { timestamp?: number } }>;
    const ts = Object.values(s)[0]?.block?.timestamp;
    if (typeof ts === 'number') lagS = Math.max(0, Math.floor(Date.now() / 1000) - ts);
  } catch {
    /* unreachable → leave defaults */
  }
  return { lagS, ready, healthy };
}

// Redeploy the indexer service (fresh deployment → forces fast historical catch-up).
// Uses serviceInstanceRedeploy, which works regardless of the current deployment's
// status (deploymentRestart fails on a deployment marked FAILED).
async function redeployIndexer(): Promise<boolean> {
  const res = (await fetchJson(RAILWAY_GQL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Project-Access-Token': config.railwayApiToken ?? '' },
    body: JSON.stringify({
      query: `mutation($sid:String!,$eid:String!){serviceInstanceRedeploy(serviceId:$sid,environmentId:$eid)}`,
      variables: { sid: config.railwayIndexerServiceId, eid: config.railwayEnvironmentId },
    }),
  })) as { data?: { serviceInstanceRedeploy?: boolean }; errors?: unknown };
  return res.data?.serviceInstanceRedeploy === true;
}

export function startLagStopgap(): () => void {
  if (!config.railwayApiToken) {
    logger.info('Lag stopgap disabled (no RAILWAY_API_TOKEN/RAILWAY_TOKEN)');
    return () => {};
  }
  const restartTimes: number[] = []; // epoch ms of recent restarts (rolling hour)
  let stopped = false;
  let cooldownUntil = 0; // after a redeploy, wait before considering another (let it catch up)
  const COOLDOWN_MS = Math.max(config.lagCheckIntervalMs * 2, 10 * 60_000); // ≥10 min

  const tick = async () => {
    if (stopped) return;
    if (Date.now() < cooldownUntil) return; // redeploy in progress / settling
    try {
      const { lagS, ready, healthy } = await indexerLag();
      if (lagS === null || !healthy) return; // unreachable/unhealthy → don't act (may be deploying)
      // Only restart a STUCK-behind indexer: healthy + ready (caught up enough to serve)
      // yet lag high. If /ready=503 it is still backfilling — let it finish, don't restart.
      if (!ready) return;
      if (lagS <= config.lagRestartThresholdS) return;

      // Rolling-hour rate limit.
      const now = Date.now();
      while (restartTimes.length && now - restartTimes[0] > 3_600_000) restartTimes.shift();
      if (restartTimes.length >= config.lagMaxRestartsPerHour) {
        if (!stopped) {
          stopped = true;
          await sendAlert({
            severity: 'critical',
            title: 'Indexer lag stopgap STOPPED — too many restarts',
            body: `Restarted ${restartTimes.length}x in the last hour and lag is still high (${Math.round(lagS / 60)} min). Auto-restart disabled; needs manual attention (see docs/INDEXER_LAG.md — likely need HyperIndex).`,
            dedupeKey: 'lag-stopgap-tripped',
            data: { lagMin: Math.round(lagS / 60), restartsLastHour: restartTimes.length },
          });
        }
        return;
      }

      const ok = await redeployIndexer();
      restartTimes.push(now);
      cooldownUntil = now + COOLDOWN_MS; // don't stack redeploys while this one rebuilds+catches up
      logger.warn('Indexer lag stopgap: redeploy triggered', { lagMin: Math.round(lagS / 60), ok, restartsLastHour: restartTimes.length });
      await sendAlert({
        severity: 'warn',
        title: 'Indexer restarted to catch up (lag stopgap)',
        body: 'Indexer was > threshold behind; restarted to force fast historical catch-up.',
        dedupeKey: `lag-restart-${Math.floor(now / 60000)}`,
        data: { lagMin: Math.round(lagS / 60), thresholdMin: Math.round(config.lagRestartThresholdS / 60), restartsLastHour: restartTimes.length, restartOk: ok },
      });
    } catch (err) {
      logger.warn('lag stopgap tick failed', { error: String((err as Error).message).slice(0, 160) });
    }
  };

  const id = setInterval(() => void tick(), config.lagCheckIntervalMs);
  void tick();
  return () => { stopped = true; clearInterval(id); };
}
