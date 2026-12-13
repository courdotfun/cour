import "server-only";
import { lt, sql } from "drizzle-orm";
import { dbConfigured, getDb } from "@/db/client";
import { usedNonces } from "@/db/schema";

// SIWE anti-replay: a nonce may complete /api/auth/verify ONCE, across all serverless instances.
// Postgres primary key = the single source of truth (INSERT … ON CONFLICT DO NOTHING is atomic,
// so two concurrent replays cannot both win). Without a DB (local E2E) an in-process map is used.
// With a DB that errors, verification FAILS CLOSED (the user just signs again).

const KEEP_MS = 15 * 60_000; // nonce lifetime is 5 min (token exp / cookie maxAge); keep 15 to be safe
const mem = new Map<string, number>();
let lastSweep = 0;

export type ConsumeResult = "ok" | "replay" | "error";

export async function consumeNonce(nonce: string): Promise<ConsumeResult> {
  const now = Date.now();
  if (!dbConfigured()) {
    for (const [k, t] of mem) if (t < now) mem.delete(k);
    if (mem.has(nonce)) return "replay";
    mem.set(nonce, now + KEEP_MS);
    return "ok";
  }
  try {
    const db = getDb();
    const rows = await db
      .insert(usedNonces)
      .values({ nonce, expiresAt: new Date(now + KEEP_MS) })
      .onConflictDoNothing({ target: usedNonces.nonce })
      .returning({ nonce: usedNonces.nonce });
    // TTL cleanup: at most once a minute per instance, cheap (index on expires_at)
    if (now - lastSweep > 60_000) {
      lastSweep = now;
      db.delete(usedNonces).where(lt(usedNonces.expiresAt, sql`now()`)).catch(() => {});
    }
    return rows.length === 1 ? "ok" : "replay";
  } catch (e) {
    console.error("[auth] used_nonces write failed", String((e as Error)?.message ?? e).slice(0, 160));
    return "error";
  }
}
