import { NextRequest, NextResponse } from "next/server";
import { encodeAbiParameters, keccak256, parseAbi, parseAbiParameters, zeroAddress, type Hex } from "viem";
import { serverClientFor } from "@/lib/server/chain";
import { loadStocks } from "@/lib/server/stocks";
import { limitOr429 } from "@/lib/server/ratelimit";
import elyDeploy from "@/lib/chain/deployment-99901.json";

// Public, read-only token state for bots, terminals and aggregators (docs: /docs/integrations).
// Read straight from the Elysium contracts (no indexer lag): phase (curve | pool), curve reserves,
// graduation progress, price in the pair asset and in USD, market cap, the graduation pool key.
// CORS open, 60 requests / minute / IP, edge-cached 2 s.
export const dynamic = "force-dynamic";

const CHAIN_ID = 99901;
const D = elyDeploy as unknown as { factory: Hex; router: Hex; hook: Hex };
const STATE_VIEW: Hex = "0x27ed73ae0652fdcf71d6793412a7525f32be9dfe";
const factoryAbi = parseAbi([
  "function curveOf(address) view returns (address)",
  "function tokenConfig(address) view returns ((address token,address stock,address creator,uint16 creatorFeeBps,uint8 mode,uint8 stockDecimals,uint64 launchedAt,uint256 vS0,uint256 vT0,uint256 k,uint256 vTStop))",
]);
const curveAbi = parseAbi(["function graduated() view returns (bool)", "function progressBps() view returns (uint256)", "function vS() view returns (uint256)", "function vT() view returns (uint256)"]);
const tokAbi = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)", "function metadataURI() view returns (string)"]);
const svAbi = parseAbi(["function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);
const MODES = ["creator", "holders", "buyback", "buyback_burn"] as const;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS" };

const OKH = { ...CORS, "cache-control": "public, max-age=2, s-maxage=2, stale-while-revalidate=4" };
type Cfg = { stock: Hex; creator: Hex; creatorFeeBps: number; mode: number; stockDecimals: number; launchedAt: bigint };
const STATIC = new Map<string, { curve: Hex; cfg: Cfg; name: string; symbol: string; metadataURI: string }>();
const LIVE = new Map<string, { at: number; body: Record<string, unknown> }>();

export function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }

export async function GET(req: NextRequest, ctx: { params: Promise<{ address: string }> }) {
  const limited = limitOr429(req, "public-token", 60, 60_000);
  if (limited) { limited.headers.set("access-control-allow-origin", "*"); return limited; }
  const { address } = await ctx.params;
  const a = address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return NextResponse.json({ error: "bad_address" }, { status: 400, headers: CORS });
  const pc = serverClientFor(CHAIN_ID);
  const token = a as Hex;
  try {
    // static per token (never changes): curve, config, name, symbol, metadata — read once per server
    let st = STATIC.get(token);
    if (!st) {
      const [curve, cfg] = await Promise.all([
        pc.readContract({ address: D.factory, abi: factoryAbi, functionName: "curveOf", args: [token] }),
        pc.readContract({ address: D.factory, abi: factoryAbi, functionName: "tokenConfig", args: [token] }),
      ]);
      if (curve === zeroAddress) return NextResponse.json({ error: "not_a_cour_token" }, { status: 404, headers: CORS });
      const [name, symbol, metadataURI] = await Promise.all([
        pc.readContract({ address: token, abi: tokAbi, functionName: "name" }),
        pc.readContract({ address: token, abi: tokAbi, functionName: "symbol" }),
        pc.readContract({ address: token, abi: tokAbi, functionName: "metadataURI" }).catch(() => ""),
      ]);
      st = { curve, cfg, name, symbol, metadataURI };
      STATIC.set(token, st);
    }
    // live state: 2 s cache per token; on an RPC error serve the last good answer (marked stale)
    const hit = LIVE.get(token);
    if (hit && Date.now() - hit.at < 2_000) return NextResponse.json(hit.body, { headers: OKH });
    const { curve, cfg, name, symbol, metadataURI } = st;
    const [graduated, progressBps, vS, vT, stocks] = await Promise.all([
      pc.readContract({ address: curve, abi: curveAbi, functionName: "graduated" }),
      pc.readContract({ address: curve, abi: curveAbi, functionName: "progressBps" }),
      pc.readContract({ address: curve, abi: curveAbi, functionName: "vS" }),
      pc.readContract({ address: curve, abi: curveAbi, functionName: "vT" }),
      loadStocks().catch(() => []),
    ]);
    const stock = cfg.stock.toLowerCase() as Hex, sd = cfg.stockDecimals;
    const tokenIsZero = BigInt(token) < BigInt(stock);
    const key = { currency0: tokenIsZero ? token : stock, currency1: tokenIsZero ? stock : token, fee: 0, tickSpacing: 60, hooks: D.hook.toLowerCase() as Hex };
    const poolId = keccak256(encodeAbiParameters(parseAbiParameters("address,address,uint24,int24,address"), [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
    let price: number;
    if (!graduated) price = (Number(vS) / 10 ** sd) / (Number(vT) / 1e18);
    else {
      const [sqrtP] = await pc.readContract({ address: STATE_VIEW, abi: svAbi, functionName: "getSlot0", args: [poolId] });
      const r = Number(sqrtP) / 2 ** 96, p01 = r * r;
      price = (tokenIsZero ? p01 : 1 / p01) * 10 ** (18 - sd);
    }
    const pa = stocks.find((s) => s.chainId === CHAIN_ID && s.token.toLowerCase() === stock);
    const paUsd = pa?.priceUsd ?? null;
    const origin = "https://cour.fun";
    const body = {
      chainId: CHAIN_ID,
      address: token, name, symbol, decimals: 18, totalSupply: "1000000000000000000000000000",
      url: `${origin}/token/${token}`, image: `${origin}/api/token-image/${token}`, metadataURI,
      creator: cfg.creator.toLowerCase(), creatorFeeBps: cfg.creatorFeeBps, feeMode: MODES[cfg.mode] ?? cfg.mode,
      launchedAt: Number(cfg.launchedAt),
      pairAsset: { address: stock, symbol: pa?.sym ?? null, decimals: sd, priceUsd: paUsd },
      phase: graduated ? "pool" : "curve",
      graduated, progressBps: Number(progressBps),
      curve: { address: curve.toLowerCase(), vS: vS.toString(), vT: vT.toString() },
      priceInPairAsset: price,
      priceUsd: paUsd != null ? price * paUsd : null,
      marketCapUsd: paUsd != null ? price * paUsd * 1e9 : null,
      pool: { poolId, key, poolManager: "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1", initialized: graduated },
      trade: { router: D.router.toLowerCase(), docs: `${origin}/docs/integrations` },
      at: Math.floor(Date.now() / 1000),
    };
    LIVE.set(token, { at: Date.now(), body });
    return NextResponse.json(body, { headers: OKH });
  } catch (e) {
    const last = LIVE.get(token);
    if (last) return NextResponse.json({ ...last.body, stale: true }, { headers: OKH });
    console.error("[api/public/token]", token, String((e as { details?: string }).details ?? (e as Error)?.message ?? "").slice(0, 160));
    return NextResponse.json({ error: "read_failed" }, { status: 502, headers: CORS });
  }
}
