import { NextRequest, NextResponse } from "next/server";
import { erc20Abi, priceReaderAbi } from "@/lib/chain/abi";
import { DEFAULT_CHAIN_ID, getChain, type Hex } from "@/lib/chains/registry";
import { serverClientFor } from "@/lib/server/chain";
import { indexerJson } from "@/lib/server/indexer";
import { limitOr429 } from "@/lib/server/ratelimit";
import { normAddr } from "@/lib/util/address";
import { nativeUsd } from "@/lib/server/nativePrice";

// Wallet balances for the header chip, profile and wallet modal — every number is real:
//   native coin (balance × native/USD from the chain's v3 reference pool, spot),
//   pair assets / stock tokens (balanceOf × PriceReader.stockUsd),
//   COUR tokens (indexer portfolio: holdings × last trade price).
// GET /api/balances?address=0x…&chain=4663
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const rl = limitOr429(req, "balances", 120, 60_000);
  if (rl) return rl;
  const address = normAddr(req.nextUrl.searchParams.get("address")) as Hex | null;
  const chainId = Number(req.nextUrl.searchParams.get("chain") ?? DEFAULT_CHAIN_ID);
  const chain = getChain(chainId);
  if (!address) return NextResponse.json({ error: "bad_address" }, { status: 400 });
  if (!chain?.active || !chain.contracts) return NextResponse.json({ error: "chain_inactive" }, { status: 400 });

  const pc = serverClientFor(chainId);
  const [nativeRaw, nUsd, pairs, pf] = await Promise.all([
    pc.getBalance({ address }).catch(() => null),
    nativeUsd(chainId),
    Promise.all(
      chain.pairAssets.map(async (a) => {
        const [bal, px] = await Promise.all([
          pc.readContract({ address: a.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }).catch(() => null) as Promise<bigint | null>,
          pc.readContract({ address: chain.contracts!.priceReader, abi: priceReaderAbi, functionName: "stockUsd", args: [a.address] }).catch(() => null) as Promise<readonly [bigint, number] | null>,
        ]);
        const whole = bal === null ? null : Number(bal) / 10 ** a.decimals;
        const usd = px ? Number(px[0]) / 1e18 : null;
        return { symbol: a.symbol, address: a.address, decimals: a.decimals, raw: bal?.toString() ?? null, balance: whole, priceUsd: usd, valueUsd: whole !== null && usd !== null ? whole * usd : null };
      }),
    ),
    indexerJson<{ totalValueUsd: number; positions: unknown[] }>(`/portfolio/${address}?chainId=${chainId}`, { revalidate: 5 }),
  ]);
  const nativeWhole = nativeRaw === null ? null : Number(nativeRaw) / 1e18;
  const nativeValue = nativeWhole !== null && nUsd !== null ? nativeWhole * nUsd : null;
  const parts = [nativeValue, ...pairs.map((p) => p.valueUsd), pf?.totalValueUsd ?? null];
  const totalUsd = parts.every((x) => x === null) ? null : parts.reduce<number>((s, x) => s + (x ?? 0), 0);

  return NextResponse.json(
    {
      chainId,
      address,
      native: { symbol: chain.nativeCurrency.symbol, raw: nativeRaw?.toString() ?? null, balance: nativeWhole, priceUsd: nUsd, valueUsd: nativeValue },
      pairAssets: pairs,
      tokensUsd: pf?.totalValueUsd ?? null,
      tokenPositions: pf?.positions?.length ?? 0,
      totalUsd,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
