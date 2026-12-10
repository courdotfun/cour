// Re-export the indexer's chain registry (src/chains.ts — erasable TS, loaded natively by
// Node ≥22.18/24 type stripping) so the API and the indexer share ONE source of truth.
import { CHAINS, activeChains } from "../src/chains.ts";
export { CHAINS };
export const ACTIVE_CHAINS = activeChains();
