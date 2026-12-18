import "server-only";

// Failed on-chain reads must be VISIBLE as errors, never silently shown as "no price" (owner, 2026-12-19).
// Every server price/read path records its failures here; page payloads and APIs expose the recent ones so the UI
// can say "could not be read" instead of "—", and the server log carries each one.
type ReadError = { source: string; message: string; at: number };
const RECENT: ReadError[] = [];
const WINDOW_MS = 120_000;

export function noteReadError(source: string, err: unknown): void {
  const message = (err as { shortMessage?: string })?.shortMessage ?? (err instanceof Error ? err.message : String(err));
  const e = { source, message: message.slice(0, 200), at: Date.now() };
  RECENT.push(e);
  if (RECENT.length > 200) RECENT.splice(0, RECENT.length - 200);
  console.error(`[read-error] ${source}: ${e.message}`);
}

/** read failures of the last 2 minutes, newest first, one entry per source */
export function recentReadErrors(): ReadError[] {
  const since = Date.now() - WINDOW_MS;
  const seen = new Set<string>();
  const out: ReadError[] = [];
  for (let i = RECENT.length - 1; i >= 0; i--) {
    const e = RECENT[i];
    if (e.at < since) break;
    if (seen.has(e.source)) continue;
    seen.add(e.source);
    out.push(e);
  }
  return out;
}
