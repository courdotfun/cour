import { NextRequest, after } from "next/server";
import { loadMarket } from "@/lib/server/market";
import { spark24 } from "@/lib/server/spark24";
import { loadStocks } from "@/lib/server/stocks";
import type { UiToken } from "@/lib/live/map";
import { snapshotCandles } from "@/lib/server/stock";
import { STOCK_REGISTRY } from "@/lib/data/stockRegistry";
import { v4LpFee } from "@/lib/server/v4history";
import type { Hex } from "viem";
import { nativeUsd } from "@/lib/server/nativePrice";
import { DEFAULT_CHAIN_ID, EXCLUDED_TOKENS, OFFICIAL_COUR_TOKEN, requireActiveChain, VISIBLE_CHAIN_IDS, launchablePairAssets, getChain, pairAssets } from "@/lib/chains/registry";
import { v8TokenDetail } from "@/lib/server/v8token";
import { recentReadErrors } from "@/lib/server/readErrors";
import { createPublicClient, http } from "viem";
import { priceReaderAbi } from "@/lib/chain/abi";
import { DOCS2, DOCS2_BY_SLUG } from "@/lib/docs/v2";
import { renderMd, mdForAi } from "@/lib/docs/render";
import { ROADMAP } from "@/config/roadmap";
import { OG_DEFAULT, SITE, ogBlock, pairLabel, type OgInput } from "@/lib/seo/og";

// Serves design/cour-v8.html (copied verbatim by scripts/extract-v8-doc.mjs → /v8/doc.html)
// with REAL data injected as window.__V8DATA__ before any v8 script runs. Page paths are
// rewritten here by middleware.ts (/, /token/:addr, /stock/:sym, /create, /profile, …).
// docs/V8_PORT_MAP.md.
export const dynamic = "force-dynamic";

/** pair assets the Factory prices in USD right now (COURPriceReader.tryUsd) — lowercase addresses. Read with a
 *  dedicated UNBATCHED client: the shared clients merge concurrent reads of the whole page build into one large
 *  JSON-RPC batch, which the public RPC can refuse. A read that errors is never cached as "unpriced". */
let pqCache: { at: number; v: string[] } | null = null;
let pqClient: ReturnType<typeof createPublicClient> | null = null;
async function pricedLaunchQuotes(): Promise<string[]> {
  if (pqCache && Date.now() - pqCache.at < 60_000) return pqCache.v;
  const c = requireActiveChain(DEFAULT_CHAIN_ID);
  pqClient ??= createPublicClient({ transport: http(process.env[`RPC_URL_${DEFAULT_CHAIN_ID}`] || c.rpcUrl, { retryCount: 2, timeout: 10_000 }) });
  const v: string[] = [];
  try {
    for (const a of launchablePairAssets(DEFAULT_CHAIN_ID)) {
      const [ok, px] = (await pqClient.readContract({ address: c.contracts.priceReader, abi: priceReaderAbi, functionName: "tryUsd", args: [a.address] })) as readonly [boolean, bigint, bigint];
      if (ok && px > 0n) v.push(a.address.toLowerCase());
    }
  } catch {
    return pqCache?.v ?? []; // RPC error: keep the last good answer, retry on the next build
  }
  pqCache = { at: Date.now(), v };
  return v;
}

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
    logo: t.logo && /^(https:\/\/|data:image\/|\/api\/token-image\/0x[0-9a-f]{40}$)/.test(t.logo) ? t.logo.replace(/["'<>\s]/g, "") : null,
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
    hook: c?.contracts?.hook ?? null, // COUR hook: one Trade event per swap of every COUR token (realtime feed)
    universalRouter: c?.contracts?.universalRouter ?? null,
    explorer: c?.explorer.url ?? "",
    explorerAlt: c?.explorerAlt?.url ?? "",
    add: c ? { chainId: "0x" + id.toString(16), chainName: c.name, nativeCurrency: c.nativeCurrency, rpcUrls: [c.rpcUrl], blockExplorerUrls: c.explorer.url ? [c.explorer.url] : [] } : null,
    ...extra,
  };
}

// Everything on the page except the token-page preload is PUBLIC and the same for every visitor:
// it is built once per server instance and kept 4 s fresh; copies up to 30 s old are served at once
// while a background refresh runs (after()); older ones are rebuilt before answering. The page's
// chain feed (public/v8/bridge.js) then reads every launch/trade newer than this snapshot (pubAt).
type PublicData = { html: string; data: Record<string, unknown>; tokens: ReturnType<typeof v8Token>[]; at: number };
let pub: PublicData | null = null;
let pubBusy: Promise<PublicData> | null = null;
async function buildPublic(origin: string): Promise<PublicData> {
  const ely = getChain(99901); void ely;
  const hopFees: Record<string, number | null> = {};
  const hopP = Promise.all(pairAssets(DEFAULT_CHAIN_ID).map(async (a) => {
    try {
      if (a.price.kind !== "v4-recorded") { hopFees[a.symbol] = null; return; }
      if (a.symbol === "WHYPE") { hopFees[a.symbol] = 0; return; }
      const w = pairAssets(DEFAULT_CHAIN_ID).find((x) => x.symbol === "WHYPE");
      const [f, wf] = await Promise.all([
        v4LpFee(DEFAULT_CHAIN_ID, a.price.poolId as Hex, a.price.fee),
        a.price.quote === "HYPE" || !w || w.price.kind !== "v4-recorded" ? Promise.resolve(0) : v4LpFee(DEFAULT_CHAIN_ID, w.price.poolId as Hex, w.price.fee),
      ]);
      hopFees[a.symbol] = 1 - (1 - f) * (1 - wf);
    } catch { hopFees[a.symbol] = null; }
  }));
  const [html, market, stocks, ethUsd, hypeUsd, pricedQuotes] = await Promise.all([v8Doc(origin), loadMarket(), loadStocks(), nativeUsd(DEFAULT_CHAIN_ID), nativeUsd(99901), pricedLaunchQuotes(), hopP]);
  const hist = await Promise.all(stocks.map(async (s) => {
    const e = STOCK_REGISTRY.find((x) => x.token.toLowerCase() === String(s.token).toLowerCase() && x.chainId === s.chainId);
    if (e?.v4) return [] as number[]; // pair assets: loaded by the browser from /api/v8/stock-hist (CDN-cached)
    return (await snapshotCandles(s.token)).map((c) => c.c).slice(-140);
  }));
  stocks.forEach((s, i) => {
    const h = hist[i];
    if (s.chg24h == null && h && h.length >= 25 && h[h.length - 25] > 0) s.chg24h = ((h[h.length - 1] - h[h.length - 25]) / h[h.length - 25]) * 100;
  });
  const seen = new Set<string>();
  // Official $COUR: ONLY the $COUR the owner launches on the COUR Factory gets the badge and is pinned first
  // (registry OFFICIAL_COUR_TOKEN = NEXT_PUBLIC_OFFICIAL_COUR_TOKEN, empty until that launch → no badge at all);
  // any other token calling itself COUR gets a distinct tick ($COUR·abcd) and a "Not the official COUR" flag
  const OFFICIAL = OFFICIAL_COUR_TOKEN;
  // one entry per token; `ranks` = its position in every Home section it belongs to (a token can be in
  // Trending, New launch, Market cap and Graduation at once). `cat` stays the primary badge category.
  const ranks = new Map<string, Record<string, number>>();
  const rowsBy: [string, typeof market.fresh][] = [["trending", market.trending], ["new", market.fresh], ["mcap", market.mcap], ["graduating", market.graduating], ["graduated", market.graduated]];
  rowsBy.forEach(([k, row]) => row.forEach((t, i) => { const a = t.address.toLowerCase(); const r = ranks.get(a) ?? {}; if (r[k] == null) r[k] = i; ranks.set(a, r); }));
  const tokens = [...market.trending, ...market.fresh, ...market.graduated, ...market.graduating, ...market.mcap]
    .filter((t) => (seen.has(t.address) ? false : (seen.add(t.address), true)))
    .map((t) => ({ ...v8Token(t), ranks: ranks.get(t.address.toLowerCase()) ?? {} }))
    .map((t) => {
      const addr = String(t.address).toLowerCase();
      if (OFFICIAL && addr === OFFICIAL) return { ...t, official: true };
      if (/^\$?cour$/i.test(String(t.tick)) || /^\$?cour$/i.test(String(t.name))) return { ...t, tick: "COUR·" + addr.slice(2, 6), notOfficial: true };
      return t;
    })
    .sort((x, y) => Number(!!(y as { official?: boolean }).official) - Number(!!(x as { official?: boolean }).official));
  // card sparkline + change = the real last 24 h (hourly closes), green/red by the 24 h change.
  // Never holds the page: whatever is not back in 2.5 s keeps its flat line (next rebuild has it cached).
  await Promise.race([
    Promise.all(tokens.map(async (t) => {
      const s = await spark24(t.address, t.lastPriceUsd).catch(() => null);
      if (s) { t.h = s.h; t.chg = s.chg; }
    })),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
  const data = {
    tokens,
    stocks: stocks.map((s, i) => ({ sym: clean(s.sym), name: clean(s.name), token: s.token, decimals: STOCK_REGISTRY.find((x) => x.token.toLowerCase() === String(s.token).toLowerCase() && x.chainId === s.chainId)?.tokenDecimals ?? 18, priceUsd: s.priceUsd, chg24h: s.chg24h, chainId: s.chainId, hist: hist[i] })),
    nativeUsd: ethUsd,
    defaultChainId: DEFAULT_CHAIN_ID,
    defaultNet: getChain(DEFAULT_CHAIN_ID)?.key ?? "robinhood",
    nets: {
      robinhood: netData(4663, {}),
      elysium: netData(99901, { nativeUsd: hypeUsd }),
    },
    topUsers: market.topUsers.map((u) => ({ address: u.address.toLowerCase(), volumeUsd: u.volumeUsd, tradeCount: u.tradeCount, name: u.name ? clean(u.name) : null })),
    totalTokens: market.totalTokens,
    // launch quotes with a USD price on-chain right now (start market cap set by the contract); other quotes need the
    // creator's start market cap in quote units, which this UI does not collect (the React create form does)
    launchQuotes: pricedQuotes,
    launchesPaused: market.launchesPaused,
    pairs: launchablePairAssets(DEFAULT_CHAIN_ID).map((a) => ({ symbol: a.symbol, address: a.address, decimals: a.decimals, quote: a.price.kind === "v4-recorded" ? a.price.quote : null, poolId: a.price.kind === "v4-recorded" ? a.price.poolId : null, fee: a.price.kind === "v4-recorded" ? a.price.fee : null })),
    hopFees,
    officialCour: OFFICIAL,
    // failed on-chain reads of the last 2 minutes (lib/server/readErrors.ts) — the UI shows them as errors
    readErrors: recentReadErrors().map((e) => ({ source: e.source, message: e.message })),
    // tokens kept out of every listing / live feed (lib/chain/excluded-tokens.json)
    excludedTokens: [...EXCLUDED_TOKENS],
    social: {
      x: /^https:\/\/(x|twitter)\.com\/\w+$/.test(process.env.COUR_X_URL ?? "") ? process.env.COUR_X_URL : null,
      discord: /^https:\/\/discord\.(gg|com)\/[\w/]+$/.test(process.env.COUR_DISCORD_URL ?? "") ? process.env.COUR_DISCORD_URL : null,
    },
  };
  // first paint already names the live network: v9's static markup says "Robinhood Chain" until the
  // bridge script runs (seconds on a slow phone) — Robinhood must never show while it is hidden
  let page = html;
  if (!VISIBLE_CHAIN_IDS.includes(4663)) {
    const netName = clean(getChain(DEFAULT_CHAIN_ID)?.name ?? "Elysium");
    page = page.replace(/<span data-net>Robinhood Chain<\/span>/g, () => `<span data-net>${netName}</span>`)
      .replace("<!--V8DATA-->", "<style>[data-rh]{display:none!important}</style><!--V8DATA-->");
  }
  return { html: page, data, tokens, at: Date.now() };
}
function refreshPublic(origin: string): Promise<PublicData> {
  if (!pubBusy) pubBusy = buildPublic(origin).then((p) => { pub = p; return p; }).finally(() => { pubBusy = null; });
  return pubBusy;
}
async function getPublic(origin: string): Promise<PublicData> {
  const age = pub ? Date.now() - pub.at : Infinity;
  if (pub && age < 4_000) return pub;
  if (pub && age < 30_000) { after(() => refreshPublic(origin).catch(() => {})); return pub; }
  return refreshPublic(origin);
}

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get("p") ?? "/";
  // token page: preload its detail (in parallel with the shared data) so v8's first render shows real stats
  const tm = /^\/token\/(0x[0-9a-fA-F]{40})$/.exec(path);
  let tokenReadError = false; // the token page's detail READ failed → shown as an error, never as "not found"
  const [P, token] = await Promise.all([getPublic(req.nextUrl.origin), tm ? v8TokenDetail(tm[1].toLowerCase()).catch(() => { tokenReadError = true; return null; }) : Promise.resolve(null)]);
  const html = P.html, tokens = P.tokens;
  // docs live inside the app shell (owner 12 Dec): /docs/<slug> → the docs view, content rendered here
  const dm = /^\/docs(?:\/([a-z0-9-]+))?$/.exec(path);
  let docs: Record<string, unknown> | null = null;
  if (dm) {
    const LEGACY: Record<string, string> = { "how-cour-works": "overview", "holder-rewards": "fee-modes", elysium: "getting-on-elysium", "robinhood-chain": "overview", keeper: "overview", integrating: "trade-via-contract" };
    const slug = DOCS2_BY_SLUG[dm[1] ?? "overview"] ? (dm[1] ?? "overview") : LEGACY[dm[1] ?? ""] ?? "overview";
    const doc = DOCS2_BY_SLUG[slug], r = renderMd(doc.md), i = DOCS2.indexOf(doc);
    docs = {
      slug, title: doc.title, group: doc.group, desc: doc.desc, html: r.html, toc: r.toc, md: mdForAi(doc.title, doc.md),
      nav: DOCS2.map((x) => ({ slug: x.slug, title: x.title, group: x.group })),
      prev: DOCS2[i - 1] ? { slug: DOCS2[i - 1].slug, title: DOCS2[i - 1].title } : null,
      next: DOCS2[i + 1] ? { slug: DOCS2[i + 1].slug, title: DOCS2[i + 1].title } : null,
      index: DOCS2.map((x) => { const rr = renderMd(x.md); return { s: x.slug, t: x.title, d: x.desc, h: rr.toc.map((h) => [h.id, h.title]), x: rr.text.slice(0, 3000) }; }),
    };
  }
  // /roadmap: public 2027 roadmap (config/roadmap.ts), rendered client-side by docs-view.js in the same shell
  const rm = /^\/roadmap\/?$/.test(path);
  const data = { ...P.data, token, tokenReadError, docs, roadmap: ROADMAP, rmBoot: rm || undefined, at: Date.now(), pubAt: P.at };
  const hash = initHash(path, tokens);
  // link previews: server-rendered og/twitter tags (crawlers do not run JS). Token pages get their
  // own title + the dynamic card from app/token/[address]/opengraph-image.tsx.
  let og: OgInput = { ...OG_DEFAULT, url: SITE + (path === "/" ? "/" : path) };
  let title: string | null = null;
  if (tm && token) {
    const listed = tokens.find((x) => x.address.toLowerCase() === token.address);
    const tick = String(listed?.tick ?? token.tick ?? "TOKEN"), pair = pairLabel(token.pair);
    title = `$${tick} — paired with ${pair} on COUR`;
    og = {
      title,
      description: `${listed?.name ?? token.name ?? tick} ($${tick}) is paired with ${pair} on COUR. Bonding curve → Uniswap v4, LP burned at graduation.`,
      url: `${SITE}/token/${token.address}`,
      image: `${SITE}/token/${token.address}/opengraph-image?v=3`,
      alt: `$${tick} on COUR — paired with ${pair}`,
    };
  }
  let page = html.replace(/<!--OG-->[\s\S]*?<!--\/OG-->/, () => ogBlock(og));
  if (title) page = page.replace(/<title>[^<]*<\/title>/, () => `<title>${title!.replace(/[<>&]/g, "")}</title>`);
  // JSON inside <script>: escape "<" so no value can close the tag.
  const inject =
    // /docs: hide Home + the side column from the first paint (no Home flash before the docs view)
    (docs || rm ? `<script>document.documentElement.classList.add("docs-boot");</script><style>.docs-boot #home,.docs-boot .news-panel{display:none!important}</style>` : "") +
    // /token/… and /stock/…: no Home flash before the token view opens (bridge.js drops the class)
    (tm || /^\/stock\/[^/]+\/?$/.test(path) ? `<script>document.documentElement.classList.add("tok-boot");</script><style>.tok-boot #home{display:none!important}</style>` : "") +
    `<script>window.__V8DATA__=${JSON.stringify(data).replace(/</g, "\\u003c")};` +
    (hash ? `if(!window.__initHash)window.__initHash=${JSON.stringify(hash)};` : "") +
    `</script>`;
  return new Response(page.replace("<!--V8DATA-->", () => inject), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
