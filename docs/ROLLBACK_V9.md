# Merge v8-port → master → cour.fun, and rollback

Target: Sat 12 Dec 2026 evening, **only after the owner passes the phone test** on the v8-port
preview. Nothing here runs without the owner's go.

## Before the merge (record these)
| | Value (2026-12-11) |
|---|---|
| Current production deployment | `https://cour-ndw9ntdix-cour1.vercel.app` (master `05d6ea1`, React app) |
| Aliases on it | `cour.fun`, `www.cour.fun`, `cour-app-beta.vercel.app`, `cour-app-cour1.vercel.app`, `cour-app-git-master-cour1.vercel.app` |
| Env needed by v9 | `SESSION_SECRET` (prod, exists), `COUR_X_URL`, `COUR_DISCORD_URL` (set 2026-12-11) |

Re-check right before merging: `vercel ls cour-app --scope cour1` → note the newest **Production**
deployment URL; that is the rollback target.

## Merge
1. `git checkout master && git merge --no-ff v8-port && git push` → Vercel builds production.
2. Smoke on cour.fun: `/`, `/token/<addr>`, `/stock/NVDA`, `/create`, `/docs`, connect + sign,
   `/api/version` shows the merge SHA, 0 console errors.

## Rollback (any of these, fastest first)
1. **Promote the previous deployment** (no rebuild, ~seconds):
   `vercel promote https://cour-ndw9ntdix-cour1.vercel.app --scope cour1`
   (or `vercel rollback --scope cour1` / dashboard → Deployments → previous → "Promote").
2. **Serve the old React pages from the new build**: set env `COUR_UI=react` (Production) and
   redeploy — middleware stops rewriting page paths to the v9 document.
3. **Revert in git**: `git revert -m 1 <merge-sha> && git push`.

Sessions: the cookie format is backward compatible (old sessions read as one chain), so no user
has to reconnect after a rollback. No contract or indexer change is part of this merge.
