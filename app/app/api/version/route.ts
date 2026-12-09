import { NextResponse } from "next/server";

// Exposes the git commit the deployment was built from, so "deployed == repo" can
// be verified. Set at deploy time via `vercel deploy --env COUR_GIT_SHA=$(git rev-parse HEAD)`
// (CLI deploys aren't git-tagged by Vercel). Falls back to Vercel's own git sha if present.
export const dynamic = "force-dynamic";

export function GET() {
  const sha = process.env.COUR_GIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || null;
  return NextResponse.json({ sha }, { headers: { "cache-control": "no-store" } });
}
