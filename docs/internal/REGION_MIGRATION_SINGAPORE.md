# Plan — move serving + data to Singapore (AFTER the $COUR launch; not executed)

Why: users are in Indonesia / SEA. Today: Vercel functions **sfo1** (US West, set 12 Dec to sit next to
Railway), Railway services (indexer `hyperindex-elysium`, Postgres, app-db) in **sfo**. Every API call
from Jakarta crosses the Pacific (~170–200 ms RTT) and the browser→edge→function→indexer chain repeats it.
First measure from the owner's phone in Indonesia (the agent's machine egresses via Amsterdam).

## Target
Vercel functions `sin1` + Railway `asia-southeast1` (Singapore) for indexer + both Postgres; Alchemy is global.

## Steps (maintenance window ~30 min, off-peak, announced)
1. Railway: create new Postgres services in Singapore (`app-db-sg`, indexer DB `pg-sg`).
2. App DB (profiles, follows, sessions): `pg_dump` from sfo → `pg_restore` into `app-db-sg`; verify row counts.
3. Indexer: deploy `hyperindex-elysium` in Singapore against `pg-sg` from start block 22714785 (HyperSync re-index takes minutes); wait until it is at chain head; compare `/stats`, `/tokens`, `/trades` with the old one.
4. Vercel preview env → new `INDEXER_URL` + `APP_DATABASE_URL`; project region `sin1`; deploy preview; E2E + latency from Indonesia.
5. Production: same env in Production scope → `deploy --prod --skip-domain` → smoke → `promote`.
6. Keep the sfo services 48 h as rollback (rollback = promote previous deployment, env is per deployment).
7. Delete sfo services after 48 h.

Risks: app-db writes during the dump window (do it in the maintenance window); indexer re-sync gap (old
indexer keeps serving until promote). Cost: same plan, region change only.
