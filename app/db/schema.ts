import {
  pgSchema,
  text,
  timestamp,
  serial,
  primaryKey,
  index,
  uniqueIndex,
  integer,
  bigint,
  doublePrecision,
} from "drizzle-orm/pg-core";

// All off-chain app data lives in a dedicated "app" schema so it can share a
// Postgres instance with the Ponder indexer without colliding.
export const app = pgSchema("app");

// Multi-chain (docs/MULTICHAIN.md): app rows are keyed by (chain_id, address).
// EXPAND phase: chain_id (default 4663 = Robinhood) + a (chain_id, …) unique index;
// the old single-chain primary keys stay until a second chain is activated (CONTRACT
// phase drops them — see docs/MULTICHAIN.md §App DB). Writes always target the
// (chain_id, …) unique index.
const CHAIN_DEFAULT = 4663;

// One profile per (chain, address) (address stored lowercase, 0x-prefixed).
export const profiles = app.table("profiles", {
  chainId: integer("chain_id").notNull().default(CHAIN_DEFAULT),
  address: text("address").primaryKey(),
  name: text("name"),
  bio: text("bio"),
  avatarCid: text("avatar_cid"),
  website: text("website"),
  x: text("x"),
  telegram: text("telegram"),
  discord: text("discord"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  chainAddrUq: uniqueIndex("profiles_chain_address_uq").on(t.chainId, t.address),
}));

// follower follows target (both lowercase addresses).
export const follows = app.table(
  "follows",
  {
    chainId: integer("chain_id").notNull().default(CHAIN_DEFAULT),
    follower: text("follower").notNull(),
    target: text("target").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.follower, t.target] }),
    targetIdx: index("follows_target_idx").on(t.target),
    chainUq: uniqueIndex("follows_chain_follower_target_uq").on(t.chainId, t.follower, t.target),
  }),
);

// Creator-authored updates for a token (token + author lowercase addresses).
// Write is gated server-side to the on-chain creator of the token.
export const tokenUpdates = app.table(
  "token_updates",
  {
    id: serial("id").primaryKey(),
    chainId: integer("chain_id").notNull().default(CHAIN_DEFAULT),
    token: text("token").notNull(),
    author: text("author").notNull(),
    title: text("title"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    tokenIdx: index("token_updates_token_idx").on(t.token),
    chainTokenIdx: index("token_updates_chain_token_idx").on(t.chainId, t.token),
  }),
);

// Per-minute stock USD price snapshots, written by the SINGLE monitor poller
// (monitor/src/stockSnapshot.ts) — never per serverless instance. Read by cour-app
// to compute a real 24h change when the v3 pool's observation ring can't reach 24h.
// The poller CREATEs this table idempotently; no drizzle migration is required.
export const stockSnapshots = app.table(
  "stock_snapshots",
  {
    token: text("token").notNull(), // lowercased stock token address
    bucketTs: bigint("bucket_ts", { mode: "number" }).notNull(), // unix seconds, minute-bucketed
    priceUsd: doublePrecision("price_usd").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.token, t.bucketTs] }),
    tokenTsIdx: index("stock_snapshots_token_ts_idx").on(t.token, t.bucketTs),
  }),
);

export type Profile = typeof profiles.$inferSelect;
export type TokenUpdate = typeof tokenUpdates.$inferSelect;
export type StockSnapshot = typeof stockSnapshots.$inferSelect;

// SIWE anti-replay (2026-12-12, owner-approved): every nonce that completed a successful
// /api/auth/verify is recorded once. A second verify with the same nonce (replayed body token
// or replayed cookie + signature) hits the primary key and is refused. Rows expire after the
// nonce's own lifetime (5 min token / cookie) + margin; lib/server/nonces.ts deletes them.
export const usedNonces = app.table(
  "used_nonces",
  {
    nonce: text("nonce").primaryKey(),
    usedAt: timestamp("used_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => ({ expiresIdx: index("used_nonces_expires_idx").on(t.expiresAt) }),
);
