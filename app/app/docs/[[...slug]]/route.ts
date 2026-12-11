import { NextRequest } from "next/server";
import { DOCS, DOCS_BY_SLUG } from "@/lib/docs/content";

// /docs and /docs/<slug> — static pages in v9's own look (same CSS variables, fonts, themes and
// footer as the app). Content: lib/docs/content.ts (numbers from the contracts).
// rendered per request (cheap; static text) and cached at the edge by cache-control below

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);

const CSS = `
:root{--bg:#060907;--surface:#0e1310;--surface-2:#141b16;--border:rgba(184,220,190,.09);--lime:#c3f53c;--text:#eef2ee;--muted:#8b968e;--mono:"JetBrains Mono",ui-monospace,monospace;--sans:"Inter",system-ui,-apple-system,sans-serif}
body.theme-cartoon{--bg:#020706;--surface:#0a1c18;--surface-2:#112b25;--border:rgba(255,255,255,.10);--lime:#2cc99b;--text:#fffaf0;--muted:#b9b2d6}
body.theme-cartoon.theme-light{--bg:#f6f7f4;--surface:#fff;--surface-2:#eef1ec;--border:rgba(0,0,0,.1);--text:#0b0f0c;--muted:#5d6660}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.65 var(--sans)}
a{color:var(--lime)}body.theme-light a{color:var(--text)}
.top{display:flex;align-items:center;gap:14px;padding:16px 24px;border-bottom:1px solid var(--border)}
.top a.logo{font:800 18px var(--mono);letter-spacing:.06em;color:var(--text);text-decoration:none}
.back-btn{margin-left:auto;display:inline-flex;align-items:center;gap:6px;background:var(--surface);border:1px solid var(--lime);color:var(--text);font:600 14px var(--sans);padding:9px 15px;border-radius:11px;text-decoration:none}
body.theme-light .back-btn{border-color:#000}
.wrap{display:grid;grid-template-columns:230px minmax(0,1fr);gap:40px;max-width:1140px;margin:0 auto;padding:32px 24px}
nav.side b{display:block;font:800 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:18px 0 8px}
nav.side a{display:block;color:var(--muted);text-decoration:none;padding:5px 10px;border-radius:9px;font-size:14px}
nav.side a:hover{color:var(--text)}nav.side a.on{background:var(--surface);color:var(--text);border:1px solid var(--border)}
article h1{font-size:34px;line-height:1.15;margin:0 0 18px}article h2{font-size:19px;margin:30px 0 8px}
article code{font:13px var(--mono);background:var(--surface-2);padding:1px 6px;border-radius:6px;word-break:break-all}
table{width:100%;border-collapse:collapse;margin:14px 0;background:var(--surface);border:1px solid var(--border);border-radius:14px;overflow:hidden;font-size:14px}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:top}th{font:800 11px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
small{color:var(--muted)}.soc{margin-top:30px;font:600 13px var(--mono);color:var(--muted)}.note{margin-top:34px;font-size:12.5px;color:var(--muted);border-top:1px dashed var(--border);padding-top:14px}
@media(max-width:820px){.wrap{grid-template-columns:1fr;gap:12px;padding:20px 16px}nav.side{display:flex;flex-wrap:wrap;gap:4px}nav.side b{width:100%;margin:8px 0 2px}article h1{font-size:27px}table{display:block;overflow-x:auto}}
`;

function social(): string {
  const x = /^https:\/\/(x|twitter)\.com\/\w+$/.test(process.env.COUR_X_URL ?? "") ? process.env.COUR_X_URL! : null;
  const d = /^https:\/\/discord\.(gg|com)\/[\w/]+$/.test(process.env.COUR_DISCORD_URL ?? "") ? process.env.COUR_DISCORD_URL! : null;
  const l = [x && `<a href="${esc(x)}" target="_blank" rel="noopener">X</a>`, d && `<a href="${esc(d)}" target="_blank" rel="noopener">Discord</a>`].filter(Boolean);
  return l.length ? `<p class="soc">Official: ${l.join(" · ")}</p>` : "";
}

function page(slug: string): string {
  const p = DOCS_BY_SLUG[slug];
  const groups = ["Start", "Learn", "Build"] as const;
  const side = groups
    .map((g) => `<b>${g}</b>` + DOCS.filter((x) => x.group === g).map((x) => `<a href="/docs/${x.slug}"${x.slug === p.slug ? ' class="on"' : ""}>${esc(x.title)}</a>`).join(""))
    .join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)} · COUR docs</title><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700;800&display=swap">
<style>${CSS}</style><script src="/docs-theme.js"></script></head><body>
<header class="top"><a class="logo" href="/">COUR</a><span style="color:var(--muted);font:600 13px var(--mono)">Docs</span><a class="back-btn" href="/">← Back to COUR</a></header>
<div class="wrap"><nav class="side">${side}</nav><article><h1>${esc(p.title)}</h1>${p.html}
${social()}<p class="note">Trading tokens is risky and you can lose what you put in. Stock tokens are not shares: price exposure only, no ownership, dividends or voting rights. Nothing here is financial advice.</p></article></div>
</body></html>`;
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await ctx.params;
  const s = slug?.[0] ?? "how-cour-works";
  if (!DOCS_BY_SLUG[s] || (slug && slug.length > 1)) return new Response("Not found", { status: 404 });
  return new Response(page(s), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}
