import { NextRequest } from "next/server";
import { DOCS2, DOCS2_BY_SLUG, type DocGroup } from "@/lib/docs/v2";
import { renderMd, mdForAi } from "@/lib/docs/render";

// /docs and /docs/<slug> — three columns (groups · article · "On this page"), COUR's own look.
// Content = lib/docs/v2.ts (Markdown; numbers traced in docs/DOCS_SOURCES.md). All behaviour
// (scroll-spy, drawer, search, Copy for AI, interactive diagrams) lives in /docs-app.js (CSP: no
// inline scripts). Page data travels in a non-executable application/json block.

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
// old URLs keep working
const LEGACY: Record<string, string> = { "how-cour-works": "overview", "holder-rewards": "fee-modes", elysium: "getting-on-elysium", "robinhood-chain": "overview", keeper: "overview", integrating: "trade-via-contract" }; // copy-gate: allow (hides the removed network / old URL slugs)

const CSS = `
:root{--bg:#060907;--surface:#0e1310;--surface-2:#141b16;--border:rgba(184,220,190,.10);--lime:#c3f53c;--teal:#2dd4a0;--text:#eef2ee;--muted:#8b968e;--mono:"JetBrains Mono",ui-monospace,monospace;--sans:"Inter",system-ui,-apple-system,sans-serif}
body.theme-cartoon{--bg:#020706;--surface:#0a1c18;--surface-2:#112b25;--border:rgba(255,255,255,.10);--lime:#2cc99b;--text:#fffaf0;--muted:#b9b2d6}
body.theme-cartoon.theme-light{--bg:#f6f7f4;--surface:#fff;--surface-2:#eef1ec;--border:rgba(0,0,0,.1);--text:#0b0f0c;--muted:#5d6660}
*{box-sizing:border-box}html{scroll-padding-top:84px}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.7 var(--sans);-webkit-font-smoothing:antialiased}
a{color:var(--lime);text-decoration:none}a:hover{text-decoration:underline}body.theme-light a{color:#0b6b4c}
.top{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:12px;padding:12px 22px;background:color-mix(in srgb,var(--bg) 92%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--border)}
.top a.logo{font:800 18px var(--mono);letter-spacing:.06em;color:var(--text)}.top .tag{color:var(--muted);font:600 12px var(--mono)}
.search{position:relative;flex:1;max-width:420px;margin-left:12px}.search input{width:100%;background:var(--surface);border:1px solid var(--border);color:var(--text);border-radius:11px;padding:9px 12px;font:14px var(--sans)}
.sres{position:absolute;top:44px;left:0;right:0;background:var(--surface);border:1px solid var(--border);border-radius:12px;max-height:60vh;overflow:auto;display:none;box-shadow:0 16px 40px rgba(0,0,0,.4)}.sres.on{display:block}
.sres a{display:block;padding:10px 14px;color:var(--text);border-bottom:1px solid var(--border)}.sres a small{display:block;color:var(--muted)}.sres a:hover,.sres a.hl{background:var(--surface-2);text-decoration:none}
.tbtn{background:var(--surface);border:1px solid var(--border);color:var(--text);font:600 13px var(--sans);padding:8px 12px;border-radius:10px;cursor:pointer;white-space:nowrap}
.ai{position:relative}.ai-menu{position:absolute;right:0;top:42px;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:6px;display:none;min-width:210px;z-index:30}.ai-menu.on{display:block}
.ai-menu button{display:block;width:100%;text-align:left;background:none;border:0;color:var(--text);padding:9px 10px;border-radius:8px;font:14px var(--sans);cursor:pointer}.ai-menu button:hover{background:var(--surface-2)}
.back-btn{color:var(--text)!important;border:1px solid var(--lime);border-radius:10px;padding:8px 12px;font:600 13px var(--sans);white-space:nowrap}
.menu-btn{display:none}
.wrap{display:grid;grid-template-columns:240px minmax(0,1fr) 220px;gap:48px;max-width:1320px;margin:0 auto;padding:28px 28px 80px}
nav.side{position:sticky;top:76px;align-self:start;max-height:calc(100vh - 96px);overflow:auto;padding-right:6px}
nav.side b{display:block;font:800 11px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--muted);margin:18px 0 6px}nav.side b:first-child{margin-top:0}
nav.side a{display:block;color:var(--muted);padding:6px 10px;border-radius:9px;font-size:14.5px}nav.side a:hover{color:var(--text);text-decoration:none;background:var(--surface)}nav.side a.on{background:var(--surface);color:var(--text);border-left:2px solid var(--lime)}
article{min-width:0;max-width:760px}article .crumb{font:700 11px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--lime)}
article h1{font-size:44px;line-height:1.08;letter-spacing:-.02em;margin:8px 0 10px}article .lead{font-size:19px;color:var(--muted);margin:0 0 28px;line-height:1.55}
article h2{font-size:25px;letter-spacing:-.01em;margin:44px 0 10px;position:relative}article h3{font-size:19px;margin:28px 0 8px}
.anchor{position:absolute;left:-22px;color:var(--muted)!important;opacity:0;font-weight:400}h2:hover .anchor,h3:hover .anchor{opacity:1}
article p,article li{color:color-mix(in srgb,var(--text) 88%,var(--muted))}article p{margin:0 0 14px}article ul,article ol{padding-left:22px;margin:0 0 16px}article li{margin:4px 0}
article code{font:13px var(--mono);background:var(--surface-2);padding:1px 6px;border-radius:6px;word-break:break-word}
.code{position:relative;margin:16px 0}.code pre{background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:16px;overflow:auto;font:13px/1.55 var(--mono)}.code pre code{background:none;padding:0}
.copy-code{position:absolute;right:10px;top:10px;font:600 12px var(--sans);background:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:4px 9px;cursor:pointer}
.tbl{overflow-x:auto;margin:16px 0}table{width:100%;border-collapse:collapse;background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden;font-size:14.5px}
th,td{text-align:left;padding:11px 13px;border-bottom:1px solid var(--border);vertical-align:top}th{font:800 11px var(--mono);letter-spacing:.07em;text-transform:uppercase;color:var(--muted)}tr:last-child td{border-bottom:0}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:22px 0 26px}.metric{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:16px}
.metric b{display:block;font:800 26px/1.1 var(--sans);letter-spacing:-.02em;color:var(--text)}.metric span{display:block;margin-top:6px;font-size:13px;color:var(--muted)}
.widget{margin:22px 0;background:var(--surface);border:1px solid var(--border);border-radius:18px;padding:18px;min-height:120px}
.widget h4{margin:0 0 4px;font-size:15px}.widget .sub{color:var(--muted);font-size:13px;margin-bottom:12px}.widget svg{display:block;width:100%;height:auto}
.wrow{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:10px 0}.wrow label{font-size:13px;color:var(--muted)}.wrow input[type=range]{flex:1;min-width:160px;accent-color:var(--lime)}
.chip{border:1px solid var(--border);background:var(--surface-2);color:var(--text);border-radius:999px;padding:6px 12px;font:600 13px var(--sans);cursor:pointer}.chip.on{border-color:var(--lime);color:var(--lime)}
.kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:12px}.kv div{background:var(--surface-2);border-radius:12px;padding:10px 12px}.kv b{display:block;font:800 19px var(--sans)}.kv span{font-size:12px;color:var(--muted)}
.toc{position:sticky;top:76px;align-self:start;font-size:13.5px}.toc b{display:block;font:800 11px var(--mono);letter-spacing:.09em;text-transform:uppercase;color:var(--muted);margin-bottom:8px}
.toc a{display:block;color:var(--muted);padding:4px 0 4px 10px;border-left:2px solid var(--border)}.toc a.on{color:var(--text);border-left-color:var(--lime);text-decoration:none}
.toc-m{display:none;margin:0 0 18px;background:var(--surface);border:1px solid var(--border);border-radius:12px}.toc-m summary{padding:10px 14px;cursor:pointer;font-weight:600}.toc-m a{display:block;padding:7px 14px;color:var(--muted)}
.pn{display:flex;justify-content:space-between;gap:12px;margin-top:48px}.pn a{flex:1;border:1px solid var(--border);border-radius:14px;padding:14px 16px;color:var(--text)}.pn a small{display:block;color:var(--muted);font-size:12px}.pn a.nx{text-align:right}
.note{margin-top:40px;font-size:12.5px;color:var(--muted);border-top:1px dashed var(--border);padding-top:14px}
.toast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:var(--surface);border:1px solid var(--lime);padding:10px 16px;border-radius:12px;font-size:14px;display:none;z-index:50}.toast.on{display:block}
@media(max-width:1100px){.wrap{grid-template-columns:220px minmax(0,1fr);gap:36px}.toc{display:none}.toc-m{display:block}}
@media(max-width:820px){.wrap{grid-template-columns:1fr;padding:18px 16px 70px}.menu-btn{display:inline-block}
 nav.side{position:fixed;top:0;left:0;bottom:0;width:82vw;max-width:320px;max-height:none;background:var(--bg);border-right:1px solid var(--border);padding:70px 18px 24px;transform:translateX(-102%);transition:transform .2s;z-index:40}
 nav.side.open{transform:none}.scrim{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:35;display:none}.scrim.on{display:block}
 article h1{font-size:32px}article .lead{font-size:17px}.search{margin-left:0}.top .tag,.back-btn{display:none}.top{gap:8px;padding:10px 12px}.ai .tbtn{padding:8px 9px}}
`;

function page(slug: string): string {
  const p = DOCS2_BY_SLUG[slug];
  const r = renderMd(p.md);
  const groups: DocGroup[] = ["For everyone", "For builders", "Legal"];
  const side = groups.map((g) => `<b>${g}</b>` + DOCS2.filter((x) => x.group === g).map((x) => `<a href="/docs/${x.slug}"${x.slug === p.slug ? ' class="on" aria-current="page"' : ""}>${esc(x.title)}</a>`).join("")).join("");
  const toc = r.toc.map((t) => `<a href="#${t.id}" data-toc="${t.id}">${esc(t.title)}</a>`).join("");
  const idx = DOCS2.indexOf(p), prev = DOCS2[idx - 1], next = DOCS2[idx + 1];
  const pn = `<div class="pn">${prev ? `<a href="/docs/${prev.slug}"><small>Previous</small>${esc(prev.title)}</a>` : "<span></span>"}${next ? `<a class="nx" href="/docs/${next.slug}"><small>Next</small>${esc(next.title)}</a>` : ""}</div>`;
  // search index + this page's Markdown for "Copy for AI" (JSON, never executed)
  const data = {
    slug: p.slug,
    md: mdForAi(p.title, p.md),
    index: DOCS2.map((x) => { const rr = renderMd(x.md); return { s: x.slug, t: x.title, d: x.desc, h: rr.toc.map((h) => [h.id, h.title]), x: rr.text.slice(0, 4000) }; }),
  };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)} · COUR docs</title><meta name="description" content="${esc(p.desc)}">
<link rel="icon" href="/icon-192.png" type="image/png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="alternate" type="text/markdown" href="/llms.txt">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700;800&display=swap">
<style>${CSS}</style><script src="/docs-theme.js"></script><script src="/docs-app.js" defer></script></head><body>
<header class="top"><button class="tbtn menu-btn" type="button" aria-label="Menu" data-menu>☰</button><a class="logo" href="/">COUR</a><span class="tag">Docs</span>
<div class="search"><input type="search" placeholder="Search docs…" aria-label="Search docs" data-search autocomplete="off"><div class="sres" data-sres></div></div>
<div class="ai"><button class="tbtn" type="button" data-ai>Copy for AI ▾</button><div class="ai-menu" data-ai-menu><button type="button" data-copy="page">Copy this page (Markdown)</button><button type="button" data-copy="all">Copy all docs (Markdown)</button><button type="button" data-open-llms>Open /llms.txt</button></div></div>
<a class="back-btn" href="/">← Back to COUR</a></header>
<div class="scrim" data-scrim></div>
<div class="wrap"><nav class="side" data-side aria-label="Docs">${side}</nav>
<article><div class="crumb">${esc(p.group)}</div><h1>${esc(p.title)}</h1><p class="lead">${esc(p.desc)}</p>
${r.toc.length > 1 ? `<details class="toc-m"><summary>On this page</summary>${toc}</details>` : ""}
${r.html}
${pn}
<p class="note">Trading tokens is risky and you can lose what you put in. Stock tokens are not shares: price exposure only, no ownership, dividends or voting rights. Nothing here is financial advice.</p></article>
<aside class="toc">${r.toc.length ? `<b>On this page</b>${toc}` : ""}</aside></div>
<div class="toast" data-toast></div>
<script type="application/json" id="docs-data">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>
</body></html>`;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await ctx.params;
  const s = slug?.[0] ?? "overview";
  if (LEGACY[s]) return Response.redirect(new URL(`/docs/${LEGACY[s]}`, _req.nextUrl.origin), 308);
  if (!DOCS2_BY_SLUG[s] || (slug && slug.length > 1)) return new Response("Not found", { status: 404 });
  return new Response(page(s), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60, s-maxage=300" } });
}
