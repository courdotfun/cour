# Promote `app/` (Next.js) to cour.fun — runbook + rollback

Go-live step for swapping the live site from the old Vite `frontend/` project to the new Next.js
`app/` project. **Prepared 2026-12-03. Do NOT move the domain until the user approves** (one of the
two explicit approval gates). Everything up to the domain move is safe to stage.

## Vercel projects (team `cour1` = `team_lL90RBIKuMfDpPnn3iBabafk`)
| role | project | id |
|---|---|---|
| current live (Vite) | `frontend` | `prj_V1nPnFXSko4ztT0g5LiZmZIpDDqI` |
| new (Next.js `app/`) | `cour-app` | `prj_DXsz5b6PTeDkxUoE88zb5fPQ9Vp8` |

Both are git-connected to `courdotfun/cour`; `cour-app` builds from root `app/`. Pushes to `master`
already produce `cour-app` deployments automatically — **the preview to smoke is the latest
`cour-app` deployment of the current `master` commit.**

## 0. Preview URL (for smoke)
Open the newest `cour-app` deployment at `https://vercel.com/cour1/cour-app` → latest deployment →
"Visit". (The agent cannot read it here: the connected Vercel MCP is scoped to the `ballastedapp`
team, not `cour1`; granting `cour1` access via `authorize_team_access` would let the agent fetch the
URL and run Lighthouse against it directly.)

## 1. Preconditions before promoting
- [ ] `cour-app` **Production Environment Variables** set (Project → Settings → Env):
      `NEXT_PUBLIC_RPC_URL`, `RPC_URL`, `INDEXER_URL`, `PINATA_JWT`, `PINATA_GATEWAY`,
      `APP_DATABASE_URL`, `SESSION_SECRET` (≥16 chars), `NEXT_PUBLIC_WC_PROJECT_ID`.
      **Do NOT set `NEXT_PUBLIC_VISUAL_FIXTURE`** in production (fixture mode is for parity only).
- [ ] Latest `master` `cour-app` deployment is **READY** (green build).
- [ ] Smoke passed on the preview URL: all 10 views, desktop + phone, 3 themes, 0 console errors;
      header/nav/theme toggle work; invite-only gate shows (allowlist still ON).
- [ ] Security headers present on the preview (`curl -I`): `content-security-policy`,
      `x-frame-options: DENY`, `x-content-type-options: nosniff`.

## 2. Promote (move cour.fun → cour-app)  ⚠️ REQUIRES USER APPROVAL
Dashboard (recommended):
1. `cour-app` → Settings → Domains → **Add** `cour.fun` and `www.cour.fun`. Vercel will warn the
   domains are attached to `frontend`; confirm the move. DNS is unchanged (same team/nameservers:
   `A @ 76.76.21.21`, `CNAME www → cname.vercel-dns.com`), so no DNS edit is needed.
2. Ensure `cour-app` Production Branch = `master` (Settings → Git) so `cour.fun` serves production.
3. Keep `www → apex` redirect: `cour-app` inherits it via the app's config (add a redirect in
   `app/next.config.mjs` or a Vercel domain redirect `www.cour.fun → cour.fun` 308) — verify after.

CLI equivalent (from `app/`, authenticated to `cour1`):
```
vercel --scope cour1 link --project cour-app      # if not linked
vercel --scope cour1 domains add cour.fun cour-app
vercel --scope cour1 domains add www.cour.fun cour-app
vercel --scope cour1 --prod                        # promote current master build to production
```

## 3. Verify after promote
- [ ] `https://cour.fun` serves the Next.js app (view source: `/_next/…`, not Vite `/assets/…`).
- [ ] `curl -sI https://cour.fun | grep -i content-security-policy` shows the strict CSP.
- [ ] `https://www.cour.fun` 308-redirects to apex; SSL valid on both.
- [ ] Smoke again on the real domain (desktop + phone, 3 themes, 0 console errors).
- [ ] Re-run Lighthouse against `https://cour.fun` (the authoritative perf figure) and update
      `docs/LIGHTHOUSE.md`.

## 4. Rollback (if the new site misbehaves)
The old `frontend` project is **not deleted** — rollback is just moving the domain back:
1. `frontend` → Settings → Domains → Add `cour.fun` + `www.cour.fun` (moves them back from
   `cour-app`). DNS unchanged; propagation is immediate (same nameservers).
   - CLI: `vercel --scope cour1 domains add cour.fun frontend && vercel --scope cour1 domains add www.cour.fun frontend`
2. Confirm `https://cour.fun` serves the Vite build again (`/assets/…`).
3. Leave `cour-app` deployed (no domain) for debugging; fix forward, re-promote when green.
No contract or on-chain action is involved in promote/rollback — it is purely the web frontend.

## 5. Order vs opening the allowlist
Promote the app FIRST and confirm it is healthy on cour.fun. Open the launch allowlist
(`script/safe/openAllowlist.safe-tx.json`, user-signed) only **after** the new site is live and
smoked — so the first public launchers hit the new UI, and the invite-only gate disappears
automatically (read on-chain) the moment the allowlist flips.
