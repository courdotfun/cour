import "server-only";
import { indexerJson } from "./indexer";
import { serverClient } from "./chain";
import { deployment } from "@/lib/chain/deployment";
import factoryAbiJson from "@/lib/chain/abi/COURFactory.json";
import { mapToken, type UiToken } from "@/lib/live/map";
import { loadStocks, type StockPrice } from "@/lib/server/stocks";
import type { TokenRow, UserStats } from "@/lib/data/types";
import type { Abi, Hex } from "viem";

const factoryAbi = factoryAbiJson as Abi;

// Live launch-gate state, read from the contract (never hardcoded) so the UI's
// "invite-only" copy disappears automatically the moment the owner signs
// setLaunchAllowlistEnabled(false). Defaults to `true` (gated) on any RPC error.
async function launchAllowlistEnabledOnChain(): Promise<boolean> {
  try {
    return (await serverClient.readContract({
      address: deployment.factory as Hex,
      abi: factoryAbi,
      functionName: "launchAllowlistEnabled",
    })) as boolean;
  } catch {
    return true;
  }
}

type TokensResp = { tokens: TokenRow[] };
type TopResp = { users: UserStats[] };
type StatsResp = { totalTokens: number };

async function rowFor(filter: string, limit = 12): Promise<UiToken[]> {
  const data = await indexerJson<TokensResp>(`/tokens?filter=${filter}&limit=${limit}`);
  return (data?.tokens ?? []).map((t) => mapToken(t));
}

export type MarketData = {
  trending: UiToken[];
  fresh: UiToken[];
  graduated: UiToken[];
  topUsers: UserStats[];
  totalTokens: number;
  allowlistEnabled: boolean;
  stocks: StockPrice[]; // real v3-priced stocks (empty in FIXTURE mode)
};

export const FIXTURE = process.env.NEXT_PUBLIC_VISUAL_FIXTURE === "1";

export async function loadMarket(): Promise<MarketData> {
  if (FIXTURE) {
    // Visual-parity mode: serve the SAME demo tokens as design/cour-v8.html so
    // screenshots can be diffed pixel-for-pixel. NEVER enabled in production.
    const { FIXTURE_TOKENS } = await import("@/lib/fixture");
    const by = (c: string) => FIXTURE_TOKENS.filter((t) => t.cat === c);
    return {
      trending: by("trending"),
      fresh: by("new"),
      graduated: by("graduated"),
      topUsers: [],
      totalTokens: FIXTURE_TOKENS.length,
      allowlistEnabled: true,
      stocks: [], // FIXTURE Stocks row uses static syms (StockRow falls back)
    };
  }
  const [trending, fresh, graduated, top, stats, allowlistEnabled, stocks] = await Promise.all([
    rowFor("trending"),
    rowFor("new"),
    rowFor("graduated"),
    indexerJson<TopResp>("/top-users?limit=8"),
    indexerJson<StatsResp>("/stats"),
    launchAllowlistEnabledOnChain(),
    loadStocks(),
  ]);
  return {
    trending,
    fresh,
    graduated,
    topUsers: top?.users ?? [],
    totalTokens: stats?.totalTokens ?? trending.length + fresh.length + graduated.length,
    allowlistEnabled,
    stocks,
  };
}
