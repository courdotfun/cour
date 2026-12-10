// COUR graduated-pool ids per chain, loaded ONCE at startup (top-level await).
//
// PoolManager is chain-wide (every v4 pool), so its Swap/ModifyLiquidity/Initialize
// registrations are topic-filtered to COUR pool ids only. HyperIndex evaluates `where`
// once per chain at registration, so a pool that graduates AFTER startup is picked up by a
// restart: the Graduated handler exits the indexer process when it sees an unknown poolId,
// and server/start.ts respawns `envio start` (the REST API stays up — no downtime). The
// uncommitted batch is re-processed from the last checkpoint with the new filter, so no
// swap of the new pool is missed. Same contract as the Ponder indexer's self-restart.
//
// Source: HyperSync (fast, no RPC range limits); falls back to RPC eth_getLogs in chunks.
import { createPublicClient, http, parseAbiItem, toEventSelector } from "viem";
import { activeChains, type ChainCfg, type Hex } from "./chains";

const GRADUATED_SIG = "Graduated(address,bytes32,uint256,uint256,uint256)";
const GRADUATED = parseAbiItem(
  "event Graduated(address indexed token, bytes32 indexed poolId, uint256 tokenLiquidity, uint256 stockLiquidity, uint256 positionId)",
);
export const ZERO_POOL_ID: Hex = `0x${"0".repeat(64)}`;

async function viaHyperSync(c: ChainCfg): Promise<Hex[]> {
  const token = process.env.ENVIO_API_TOKEN;
  if (!token) throw new Error("ENVIO_API_TOKEN unset");
  const topic0 = toEventSelector(GRADUATED_SIG);
  const ids = new Set<Hex>();
  let from = c.startBlock;
  for (let i = 0; i < 10_000; i++) {
    const res = await fetch(`${c.hypersyncUrl}/query`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        from_block: from,
        logs: [{ address: [c.factory], topics: [[topic0]] }],
        field_selection: { log: ["topic2"] },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`HyperSync ${res.status}`);
    const body: any = await res.json();
    const pages: any[] = Array.isArray(body.data) ? body.data : [body.data];
    for (const p of pages) for (const l of p?.logs ?? []) if (l.topic2) ids.add(String(l.topic2).toLowerCase() as Hex);
    const next = Number(body.next_block ?? 0);
    const tip = Number(body.archive_height ?? 0);
    if (!next || next <= from || (tip && next >= tip)) break;
    from = next;
  }
  return [...ids];
}

async function viaRpc(c: ChainCfg): Promise<Hex[]> {
  const url = process.env[c.rpcEnv] ?? c.publicRpc;
  if (!url) throw new Error("no RPC");
  const client = createPublicClient({ transport: http(url) });
  const head = await client.getBlockNumber();
  const ids = new Set<Hex>();
  const SPAN = 500_000n;
  for (let f = BigInt(c.startBlock); f <= head; f += SPAN) {
    const to = f + SPAN - 1n > head ? head : f + SPAN - 1n;
    const logs = await client.getLogs({ address: c.factory, event: GRADUATED, fromBlock: f, toBlock: to });
    for (const l of logs) if (l.args.poolId) ids.add(l.args.poolId.toLowerCase() as Hex);
  }
  return [...ids];
}

const ids: Record<number, Hex[]> = {};
const ok: Record<number, boolean> = {};
// Rehearsal-only: start with an EMPTY filter once, to exercise the restart-on-new-pool path
// (the Graduated handler must exit, the supervisor respawn, and no pool swap be missed).
import { existsSync, writeFileSync } from "node:fs";
const SKIP_MARK = "/tmp/cour-hx-rehearsal-skipped";
const skipOnce = process.env.ENVIO_REHEARSAL_SKIP_POOLIDS_ONCE === "1" && !existsSync(SKIP_MARK);
if (skipOnce) writeFileSync(SKIP_MARK, String(Date.now()));

for (const c of activeChains()) {
  if (skipOnce) {
    ids[c.id] = [];
    ok[c.id] = true;
    console.log(`[cour-hx] REHEARSAL: chain ${c.id} pool-id filter forced EMPTY for this run`);
    continue;
  }
  try {
    ids[c.id] = await viaHyperSync(c);
    ok[c.id] = true;
  } catch (e1) {
    try {
      ids[c.id] = await viaRpc(c);
      ok[c.id] = true;
    } catch (e2) {
      console.warn(`[cour-hx] pool-id loader failed on ${c.id}: ${e1} / ${e2}`);
      ids[c.id] = [];
      ok[c.id] = false; // never self-restart on an unknown pool if we couldn't load the set
    }
  }
  console.log(`[cour-hx] chain ${c.id}: ${ids[c.id].length} COUR pool id(s) in PoolManager filter`);
}

/** Known COUR pool ids for `chainId` at startup. */
export function poolIds(chainId: number): Hex[] {
  return ids[chainId] ?? [];
}
/** Never-empty filter list (an empty list could mean "match all"). */
export function poolIdFilter(chainId: number): Hex[] {
  const l = poolIds(chainId);
  return l.length ? l : [ZERO_POOL_ID];
}
export function loaderOk(chainId: number): boolean {
  return ok[chainId] === true;
}
