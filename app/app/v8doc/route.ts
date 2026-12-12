import { NextRequest } from "next/server";
import { loadMarket } from "@/lib/server/market";
import { loadStocks } from "@/lib/server/stocks";
import type { UiToken } from "@/lib/live/map";
import { snapshotCandles } from "@/lib/server/stock";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { v4LpFee } from "@/lib/server/v4history";
import type { Hex } from "viem";
import { nativeUsd } from "@/lib/server/nativePrice";
import { DEFAULT_CHAIN_ID, VISIBLE_CHAIN_IDS, launchablePairAssets, getChain, pairAssets } from "@/lib/chains/registry";
import { v8TokenDetail } from "@/lib/server/v8token";

// Serves design/cour-v8.html (copied verbatim by scripts/extract-v8-doc.mjs → /v8/doc.html)
// with REAL data injected as window.__V8DATA__ before any v8 script runs. Page paths are
// rewritten here by middleware.ts (/, /token/:addr, /stock/:sym, /create, /profile, …).
// docs/V8_PORT_MAP.md.
export const dynamic = "force-dynamic";

let docCache: { at: number; html: string } | null = null;
async function v8Doc(origin: string): Promise<string> {
  if (docCache && Date.now() - docCache.at < 300_000) return docCache.html;
  const r = await fetch(`${origin}/v8/doc.html`, { cache: "no-store" });
  if (!r.ok) throw new Error(`v8 doc ${r.status}`);
  docCache = { at: Date.now(), html: await r.text() };
  return docCache.html;
}

// v8 renders token fields with innerHTML; token names/tickers are attacker-controlled
// (anyone can launch), so every string handed to v8 is stripped of HTML-significant chars.
const clean = (s: unknown) => String(s ?? "").replace(/[<>&"'`\\]/g, "").slice(0, 64);
function v8Token(t: UiToken) {
  return {
    ...t,
    name: clean(t.name),
    tick: clean(t.tick).toUpperCase(),
    addr: clean(t.addr),
    pair: clean(t.pair),
    logo: t.logo && /^(https:\/\/|data:image\/)/.test(t.logo) ? t.logo.replace(/["'<>\s]/g, "") : null,
  };
}

/** /token/0xabc → "#/token/TICK" (v8's deeplink-js opens it); other paths → "#/<view>". */
function initHash(path: string, tokens: ReturnType<typeof v8Token>[]): string {
  const seg = path.split("/").filter(Boolean);
  if (!seg.length) return "";
  const [a, b] = seg;
  if (a === "token" && b) {
    const t = tokens.find((x) => x.address.toLowerCase() === b.toLowerCase() || x.tick === b.toUpperCase());
    return `#/token/${encodeURIComponent(t ? t.tick : clean(b))}`;
  }
  if (a === "stock" && b) return `#/token/${encodeURIComponent(clean(b).toUpperCase())}`;
  if ((a === "u" || a === "user") && b) return `#/user/${encodeURIComponent(clean(b))}`;
  if (["create", "profile", "pools", "category"].includes(a)) return `#/${a}`;
  return "";
}

/** per-network data for the v9 switcher + wallet: live (COUR deployed), visible (E2), the
 *  wallet_addEthereumChain params, explorers and the v4 PoolManager (realtime trades) */
function netData(id: number, extra: Record<string, unknown>) {
  const c = getChain(id);
  return {
    chainId: id,
    live: !!(c?.active && c.contracts),
    visible: VISIBLE_CHAIN_IDS.includes(id),
    poolManager: c?.contracts?.poolManager ?? null,
    feeVault: c?.contracts?.feeVault ?? null,
    factory: c?.contracts?.factory ?? null,
    router: c?.contracts?.router ?? null,
    explorer: c?.explorer.url ?? "",
    explorerAlt: c?.explorerAlt?.url ?? "",
    add: c ? { chainId: "0x" + id.toString(16), chainName: c.name, nativeCurrency: c.nativeCurrency, rpcUrls: [c.rpcUrl], blockExplorerUrls: c.explorer.url ? [c.explorer.url] : [] } : null,
    ...extra,
  };
}

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get("p") ?? "/";
  const ely = getChain(99901);
  const [html, market, stocks, ethUsd, hypeUsd] = await Promise.all([v8Doc(req.nextUrl.origin), loadMarket(), loadStocks(), nativeUsd(DEFAULT_CHAIN_ID), nativeUsd(99901)]);
  // real hourly closes (price snapshots) per stock, last 140 points — v8's EX.hist length
  // Elysium (v4) pair assets: hourly closes rebuilt from the pool's Swap events (lib/server/v4history.ts)
  // real fee of the hop pair-asset → native (v4 chains): WHYPE = wrap (0); HYPE-quoted = its pool's
  // live LP fee; USDC-quoted = its pool + the HYPE/USDC pool. Dynamic-fee pools read from StateView.
  const hopFees: Record<string, number | null> = {};
  await Promise.all(pairAssets(DEFAULT_CHAIN_ID).map(async (a) => {
    try {
      if (a.price.kind !== "v4-recorded") { hopFees[a.symbol] = null; return; }
      if (a.symbol === "WHYPE") { hopFees[a.symbol] = 0; return; }
      const f = await v4LpFee(DEFAULT_CHAIN_ID, a.price.poolId as Hex, a.price.fee);
      const w = pairAssets(DEFAULT_CHAIN_ID).find((x) => x.symbol === "WHYPE");
      if (a.price.quote === "HYPE" || !w || w.price.kind !== "v4-recorded") { hopFees[a.symbol] = f; return; }
      const wf = await v4LpFee(DEFAULT_CHAIN_ID, w.price.poolId as Hex, w.price.fee);
      hopFees[a.symbol] = 1 - (1 - f) * (1 - wf);
    } catch { hopFees[a.symbol] = null; }
  }));
  const hist = await Promise.all(stocks.map(async (s) => {
    const e = STOCK_REGISTRY.find((x) => x.token.toLowerCase() === String(s.token).toLowerCase() && x.chainId === s.chainId);
    if (e?.v4) return [] as number[]; // pair assets: loaded by the browser from /api/v8/stock-hist (CDN-cached)
    return (await snapshotCandles(s.token)).map((c) => c.c).slice(-140);
  }));
  // 24h change from the same real series when no other source has it
  stocks.forEach((s, i) => {
    const h = hist[i];
    if (s.chg24h == null && h && h.length >= 25 && h[h.length - 25] > 0) s.chg24h = ((h[h.length - 1] - h[h.length - 25]) / h[h.length - 25]) * 100;
  });
  const seen = new Set<string>();
  const tokens = [...market.trending, ...market.fresh, ...market.graduated]
    .filter((t) => (seen.has(t.address) ? false : (seen.add(t.address), true)))
    .map(v8Token);
  // token page: preload its detail so v8's first render already shows real stats
  const tm = /^\/token\/(0x[0-9a-fA-F]{40})$/.exec(path);
  const token = tm ? await v8TokenDetail(tm[1].toLowerCase()).catch(() => null) : null;
  const data = {
    tokens,
    stocks: stocks.map((s, i) => ({ sym: clean(s.sym), name: clean(s.name), token: s.token, decimals: STOCK_REGISTRY.find((x) => x.token.toLowerCase() === String(s.token).toLowerCase() && x.chainId === s.chainId)?.tokenDecimals ?? 18, priceUsd: s.priceUsd, chg24h: s.chg24h, chainId: s.chainId, hist: hist[i] })),
    nativeUsd: ethUsd,
    // v9 network switcher: Elysium is selectable as a network (wallet + HYPE balance), but COUR
    // itself is live there only once its contracts are deployed (registry active + contracts).
    // E1/E2: default network = Elysium unless NEXT_PUBLIC_ENABLE_ROBINHOOD=true (lib/chains/registry.ts)
    defaultChainId: DEFAULT_CHAIN_ID,
    defaultNet: getChain(DEFAULT_CHAIN_ID)?.key ?? "robinhood",
    nets: {
      // explorers: links are real <a href> per chain; an empty URL hides the link (ux.js)
      robinhood: netData(4663, {}),
      elysium: netData(99901, { nativeUsd: hypeUsd }),
    },
    topUsers: market.topUsers.map((u) => ({ address: u.address.toLowerCase(), volumeUsd: u.volumeUsd, tradeCount: u.tradeCount, name: u.name ? clean(u.name) : null })),
    totalTokens: market.totalTokens,
    // launch pairs = pair assets the factory accepts on this chain (registry launchable)
    pairs: launchablePairAssets(DEFAULT_CHAIN_ID).map((a) => ({ symbol: a.symbol, address: a.address, decimals: a.decimals })),
    // real fee of the hop pair-asset → native (v4 chains): WHYPE = wrap (0), HYPE-quoted = its pool's
    // fee, USDC-quoted = its pool + the HYPE/USDC pool. null = chain without v4 routing (v9's own fee).
    hopFees,
    token,
    // official social links (footer) — only shown when set; never guessed
    social: {
      x: /^https:\/\/(x|twitter)\.com\/\w+$/.test(process.env.COUR_X_URL ?? "") ? process.env.COUR_X_URL : null,
      discord: /^https:\/\/discord\.(gg|com)\/[\w/]+$/.test(process.env.COUR_DISCORD_URL ?? "") ? process.env.COUR_DISCORD_URL : null,
    },
    at: Date.now(),
  };
  const hash = initHash(path, tokens);
  // JSON inside <script>: escape "<" so no value can close the tag.
  const inject =
    `<script>window.__V8DATA__=${JSON.stringify(data).replace(/</g, "\\u003c")};` +
    (hash ? `if(!window.__initHash)window.__initHash=${JSON.stringify(hash)};` : "") +
    `</script>`;
  return new Response(html.replace("<!--V8DATA-->", inject), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
