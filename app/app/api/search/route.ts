import { ilike, or, eq, and } from "drizzle-orm";
import { getDb, dbConfigured, schema } from "@/db/client";
import { indexerJson } from "@/lib/server/indexer";
import { normAddr } from "@/lib/util/address";
import { activeChains, getChain, isExcludedToken } from "@/lib/chains/registry";
import { chainIdFromRequest } from "@/lib/server/chainParam";

export const dynamic = "force-dynamic";

// The indexer has no /search; compose results from indexer tokens + known stocks
// + app profiles. Stocks (pair assets) come from the chain registry.
// Optional ?chainId= narrows every section to one network (default: all live chains).

type IxToken = { address: string; name?: string | null; symbol?: string | null; graduated: boolean; chainId?: number };

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toLowerCase();
  if (q.length < 1) return Response.json({ tokens: [], stocks: [], users: [] });
  const chainId = chainIdFromRequest(req, { allowAll: true });
  if (chainId === null) return Response.json({ error: "bad_chain" }, { status: 400 });
  const chains = chainId === undefined ? activeChains() : [getChain(chainId)!].filter((c) => c.active);

  // tokens (from indexer, filtered in-app)
  const data = await indexerJson<{ tokens: IxToken[] }>(
    `/tokens?filter=trending&limit=500${chainId === undefined ? "" : `&chainId=${chainId}`}`,
  );
  const tokens = (data?.tokens ?? [])
    .filter((t) => !isExcludedToken(t.address)) // listings never show excluded tokens (indexer filters too)
    .filter(
      (t) =>
        t.address.toLowerCase().includes(q) ||
        (t.name ?? "").toLowerCase().includes(q) ||
        (t.symbol ?? "").toLowerCase().includes(q),
    )
    .slice(0, 10)
    .map((t) => ({ address: t.address, name: t.name, symbol: t.symbol, graduated: t.graduated, chainId: t.chainId }));

  // stocks (pair assets of the selected live chains)
  const stocks = chains
    .flatMap((c) => c.pairAssets.map((a) => ({ symbol: a.symbol, address: a.address, chainId: c.id })))
    .filter((s) => s.symbol.toLowerCase().includes(q) || s.address.toLowerCase().includes(q));

  // users (from app profiles, if DB configured)
  let users: Array<{ address: string; name: string | null; avatarCid: string | null }> = [];
  if (dbConfigured()) {
    const db = getDb();
    const addr = normAddr(q);
    const rows = await db
      .select({ address: schema.profiles.address, name: schema.profiles.name, avatarCid: schema.profiles.avatarCid })
      .from(schema.profiles)
      .where(
        and(
          addr ? eq(schema.profiles.address, addr) : or(ilike(schema.profiles.name, `%${q}%`)),
          chainId === undefined ? undefined : eq(schema.profiles.chainId, chainId),
        ),
      )
      .limit(10);
    users = rows;
  }

  return Response.json({ tokens, stocks, users });
}
