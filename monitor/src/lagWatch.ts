import { config } from './config.js';
import { logger } from './logger.js';
import { sendAlert, type Alert } from './telegram.js';

// Elysium (99901) indexer lag alert (owner, 14 Dec 2026): alert when HyperIndex lags more than
// `elyLagAlertS` seconds CONTINUOUSLY for `elyLagSustainMs` (a single batch spike never alerts),
// one recovery message when it is back under, and a 24 h episode count so "how often" is visible.
// Read-only: it never restarts anything (the old auto-restart stopgap was removed on purpose).

export interface LagState {
  overSince: number | null; // first sample above the threshold in the current run of bad samples
  alerted: boolean;
  episodes: number[]; // start times of alerted episodes (kept 24 h)
  peakS: number;
}
export const initialLagState = (): LagState => ({ overSince: null, alerted: false, episodes: [], peakS: 0 });

/** One sample → next state + the alert to send (if any). `lagS` null = indexer unreachable / no data. */
export function stepLag(s: LagState, lagS: number | null, now: number, thresholdS: number, sustainMs: number): { s: LagState; alert: Alert | null } {
  const n: LagState = { ...s, episodes: s.episodes.filter((t) => now - t < 86_400_000) };
  const bad = lagS === null || lagS > thresholdS;
  if (bad) {
    if (n.overSince === null) { n.overSince = now; n.peakS = 0; }
    if (lagS !== null) n.peakS = Math.max(n.peakS, lagS);
    if (!n.alerted && now - n.overSince >= sustainMs) {
      n.alerted = true;
      n.episodes = [...n.episodes, n.overSince];
      return {
        s: n,
        alert: {
          severity: 'critical',
          title: lagS === null ? 'Elysium indexer unreachable for 5+ min' : `Elysium indexer lag > ${thresholdS}s for 5+ min`,
          body: 'Site keeps working: token pages and Live trades read new trades from the RPC; lists, top users and history wait for the indexer.',
          dedupeKey: `ely-lag-${n.overSince}`,
          data: { lagNowS: lagS ?? 'n/a', peakS: n.peakS, sinceMin: Math.round((now - n.overSince) / 60_000), episodes24h: n.episodes.length },
        },
      };
    }
    return { s: n, alert: null };
  }
  const was = n.alerted, since = n.overSince, peak = n.peakS;
  n.overSince = null; n.alerted = false; n.peakS = 0;
  if (was && since !== null) {
    return {
      s: n,
      alert: { severity: 'info', title: 'Elysium indexer lag recovered', dedupeKey: `ely-lag-ok-${since}`, data: { lagNowS: lagS, peakS: peak, durationMin: Math.round((now - since) / 60_000), episodes24h: n.episodes.length } },
    };
  }
  return { s: n, alert: null };
}

async function readLag(): Promise<number | null> {
  try {
    const r = await fetch(config.elyIndexerReadyUrl, { signal: AbortSignal.timeout(10_000) });
    const j = (await r.json()) as { chains?: Record<string, { lagSeconds?: number }> };
    const v = j.chains?.['99901']?.lagSeconds;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

let state = initialLagState();
let last: { at: number; lagS: number | null } | null = null;
export function lagWatchStatus() {
  return { last, overSince: state.overSince, alerted: state.alerted, episodes24h: state.episodes.length, thresholdS: config.elyLagAlertS, sustainMin: config.elyLagSustainMs / 60_000 };
}

export function startLagWatch(): () => void {
  const tick = async () => {
    const lagS = await readLag(), now = Date.now();
    last = { at: now, lagS };
    const r = stepLag(state, lagS, now, config.elyLagAlertS, config.elyLagSustainMs);
    state = r.s;
    if (r.alert) await sendAlert(r.alert);
  };
  logger.info('Elysium indexer lag watch on', { url: config.elyIndexerReadyUrl, thresholdS: config.elyLagAlertS, sustainMin: config.elyLagSustainMs / 60_000, everyS: config.elyLagCheckMs / 1000 });
  void tick();
  const t = setInterval(() => void tick(), config.elyLagCheckMs);
  return () => clearInterval(t);
}
