import "server-only";
import { DEFAULT_CHAIN_ID, parseChainIdParam } from "@/lib/chains/registry";

/**
 * Optional `?chainId=` on API routes.
 *  - absent / "all"  → `undefined` (all chains) when `allowAll`, else the default chain
 *  - a known chain   → that id
 *  - anything else   → `null` (caller returns 400)
 */
export function chainIdFromRequest(req: Request, opts: { allowAll?: boolean } = {}): number | undefined | null {
  const v = parseChainIdParam(new URL(req.url).searchParams.get("chainId"));
  if (v === undefined) return opts.allowAll ? undefined : DEFAULT_CHAIN_ID;
  return v;
}
