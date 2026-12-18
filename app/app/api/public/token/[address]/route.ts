import { NextRequest, NextResponse } from "next/server";
import { parseAbi, type Hex } from "viem";
import { serverClientFor } from "@/lib/server/chain";
import { limitOr429 } from "@/lib/server/ratelimit";
import { noteReadError } from "@/lib/server/readErrors";
import { erc20Abi, factoryAbi, feeVaultAbi, hookAbi } from "@/lib/chain/abi";
import { findPairAsset, isExcludedToken, isOfficialCour, requireActiveChain } from "@/lib/chains/registry";

// Public, read-only token state for bots, terminals and aggregators (docs: /docs/integrations). Read straight from
// the Elysium contracts (no indexer lag). Every COUR token trades in ONE Uniswap v4 pool whose hook is COURHook: the
// bonding curve (a hook-owned position) before graduation, the locked full-range LP after — so the price is the pool
// spot in both phases. CORS open, 60 requests / minute / IP, edge-cached 2 s. A failed read is answered as an error
// (502) or, if a previous answer exists, that answer marked `stale: true` — never as made-up values.
export const dynamic = "force-dynamic";

const CHAIN_ID = 99901;
const svAbi = parseAbi(["function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);
const tokAbi = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)", "function metadataURI() view returns (string)"]);
const prAbi = parseAbi(["function tryUsd(address) view returns (bool ok, uint256 priceX18, uint256 depthUsd)"]);
const MODES = ["creator", "holders", "buyback", "buyback_burn"] as const;
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS" };
const OKH = { ...CORS, "cache-control": "public, max-age=2, s-maxage=2, stale-while-revalidate=4" };

type Static = {
  name: string;
  symbol: string;
  metadataURI: string;
  quote: Hex;
  quoteDecimals: number;
  creator: Hex;
  feeRecipient: Hex;
  feeBps: number;
  mode: number;
  launchedAt: number;
  tokenIsZero: boolean;
  poolId: Hex;
  key: { currency0: Hex; currency1: Hex; fee: number; tickSpacing: number; hooks: Hex };
};
const STATIC = new Map<string, Static>();
const LIVE = new Map<string, { at: number; body: Record<string, unknown> }>();
const lc = (a: string) => a.toLowerCase() as Hex;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ address: string }> }) {
  const limited = limitOr429(req, "public-token", 60, 60_000);
  if (limited) {
    limited.headers.set("access-control-allow-origin", "*");
    return limited;
  }
  const { address } = await ctx.params;
  const a = address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(a)) return NextResponse.json({ error: "bad_address" }, { status: 400, headers: CORS });
  const token = a as Hex;
  const c = requireActiveChain(CHAIN_ID);
  const pc = serverClientFor(CHAIN_ID);
  try {
    // static per token (never changes after launch) — read once per server
    let st = STATIC.get(token);
    if (!st) {
      const s = (await pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "poolState", args: [token] })) as any;
      if (!s || Number(s.phase) === 0) return NextResponse.json({ error: "not_a_cour_token" }, { status: 404, headers: CORS });
      const [td, key, poolId, name, symbol, metadataURI] = (await Promise.all([
        pc.readContract({ address: c.contracts.feeVault, abi: feeVaultAbi, functionName: "tokenData", args: [token] }),
        pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "poolKeyOf", args: [token] }),
        pc.readContract({ address: c.contracts.factory, abi: factoryAbi, functionName: "poolIdOf", args: [token] }),
        pc.readContract({ address: token, abi: tokAbi, functionName: "name" }),
        pc.readContract({ address: token, abi: tokAbi, functionName: "symbol" }),
        pc.readContract({ address: token, abi: tokAbi, functionName: "metadataURI" }).catch(() => ""),
      ])) as [any, any, Hex, string, string, string];
      const quote = lc(td.quote);
      const quoteDecimals = Number(await pc.readContract({ address: quote, abi: erc20Abi, functionName: "decimals" }));
      st = {
        name, symbol, metadataURI, quote, quoteDecimals,
        creator: lc(td.creator), feeRecipient: lc(td.feeRecipient), feeBps: Number(s.feeBps), mode: Number(td.mode),
        launchedAt: Number(s.launchedAt), tokenIsZero: Boolean(s.tokenIsZero), poolId: lc(poolId),
        key: { currency0: lc(key.currency0), currency1: lc(key.currency1), fee: Number(key.fee), tickSpacing: Number(key.tickSpacing), hooks: lc(key.hooks) },
      };
      STATIC.set(token, st);
    }
    const hit = LIVE.get(token);
    if (hit && Date.now() - hit.at < 2_000) return NextResponse.json(hit.body, { headers: OKH });

    const [progressBps, graduated, slot0, usd, feeRecipientNow] = (await Promise.all([
      pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "progressBps", args: [token] }),
      pc.readContract({ address: c.contracts.hook, abi: hookAbi, functionName: "graduated", args: [token] }),
      pc.readContract({ address: c.contracts.stateView, abi: svAbi, functionName: "getSlot0", args: [st.poolId] }),
      pc.readContract({ address: c.contracts.priceReader, abi: prAbi, functionName: "tryUsd", args: [st.quote] }),
      pc.readContract({ address: c.contracts.feeVault, abi: feeVaultAbi, functionName: "tokenData", args: [token] }).then((td: any) => lc(td.feeRecipient)),
    ])) as [bigint, boolean, readonly [bigint, number, number, number], readonly [boolean, bigint, bigint], Hex];
    const r = Number(slot0[0]) / 2 ** 96, p01 = r * r; // currency1 per currency0, raw
    const priceInQuote = (st.tokenIsZero ? p01 : p01 > 0 ? 1 / p01 : 0) * 10 ** (18 - st.quoteDecimals);
    const quoteUsd = usd[0] && usd[1] > 0n ? Number(usd[1]) / 1e18 : null;
    const origin = "https://cour.fun";
    const body = {
      chainId: CHAIN_ID,
      address: token,
      name: st.name,
      symbol: st.symbol,
      decimals: 18,
      totalSupply: "1000000000000000000000000000",
      url: `${origin}/token/${token}`,
      image: `${origin}/api/token-image/${token}`,
      metadataURI: st.metadataURI,
      official: isOfficialCour(token),
      listed: !isExcludedToken(token),
      creator: st.creator,
      feeRecipient: feeRecipientNow,
      creatorFeeBps: st.feeBps,
      feeMode: MODES[st.mode] ?? st.mode,
      launchedAt: st.launchedAt,
      quote: {
        address: st.quote,
        symbol: findPairAsset(CHAIN_ID, st.quote)?.symbol ?? null,
        decimals: st.quoteDecimals,
        usdPriced: quoteUsd !== null, // false = no USD price on COUR: values stay in the quote asset
        priceUsd: quoteUsd,
      },
      phase: graduated ? "pool" : "curve",
      graduated,
      progressBps: Number(progressBps),
      priceInQuote,
      priceUsd: quoteUsd != null ? priceInQuote * quoteUsd : null,
      marketCapUsd: quoteUsd != null ? priceInQuote * quoteUsd * 1e9 : null,
      pool: { poolId: st.poolId, key: st.key, poolManager: c.contracts.poolManager.toLowerCase(), hook: c.contracts.hook.toLowerCase(), sqrtPriceX96: slot0[0].toString(), tick: Number(slot0[1]) },
      trade: {
        universalRouter: c.contracts.universalRouter.toLowerCase(),
        permit2: c.contracts.permit2.toLowerCase(),
        v4Quoter: c.contracts.v4Quoter.toLowerCase(),
        rules: [
          "buys must use the extreme sqrtPriceLimitX96 (the Universal Router does); protect with amountOutMinimum",
          "exact-output swaps are not supported",
          "send swaps with a gas buffer over the estimate (the COUR hook updates its TWAP when a block's timestamp is newer)",
          "Trade.sender is the swap caller (a router): attribute trades to the transaction sender",
        ],
        docs: `${origin}/docs/integrations`,
      },
      at: Math.floor(Date.now() / 1000),
    };
    LIVE.set(token, { at: Date.now(), body });
    return NextResponse.json(body, { headers: OKH });
  } catch (e) {
    noteReadError(`public token ${token}`, e);
    const last = LIVE.get(token);
    if (last) return NextResponse.json({ ...last.body, stale: true }, { headers: OKH });
    return NextResponse.json({ error: "read_failed" }, { status: 502, headers: CORS });
  }
}

