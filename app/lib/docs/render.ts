// Tiny Markdown → HTML for the docs (only what the docs use): headings (with ids), paragraphs,
// lists, tables, fenced code, inline code/bold/links, and ::widget lines. Input is our own text.
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const slugify = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function inline(s: string): string {
  const parts = s.split(/(`[^`]+`)/g);
  return parts.map((p) => {
    if (p.startsWith("`") && p.endsWith("`") && p.length > 1) return `<code>${esc(p.slice(1, -1))}</code>`;
    let h = esc(p);
    h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
      const ext = /^https?:/.test(u);
      return `<a href="${u}"${ext ? ' target="_blank" rel="noopener"' : ""}>${t}</a>`;
    });
    h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    return h;
  }).join("").replace(/\[<code>([^<]+)<\/code>\]\(([^)\s]+)\)/g, (_, c, u) => `<a href="${u}" target="_blank" rel="noopener"><code>${c}</code></a>`);
}

export interface Rendered { html: string; toc: { id: string; title: string }[]; text: string }

export function renderMd(md: string): Rendered {
  // links whose label is inline code: render before splitting code spans
  md = md.replace(/\[`([^`]+)`\]\(([^)\s]+)\)/g, (_, c, u) => `\u0000L${encodeURIComponent(c)}\u0001${encodeURIComponent(u)}\u0000`);
  const lines = md.split("\n"), out: string[] = [], toc: { id: string; title: string }[] = [];
  let i = 0;
  const fix = (h: string) => h.replace(/\u0000L([^\u0001]+)\u0001([^\u0000]+)\u0000/g, (_, c, u) => { const url = decodeURIComponent(u); return `<a href="${esc(url)}" target="_blank" rel="noopener"><code>${esc(decodeURIComponent(c))}</code></a>`; });
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (l.startsWith("```")) {
      const buf: string[] = []; i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++; out.push(`<div class="code"><button class="copy-code" type="button">Copy</button><pre><code>${esc(buf.join("\n"))}</code></pre></div>`); continue;
    }
    const w = /^::(\w+)\s*(.*)$/.exec(l);
    if (w) {
      if (w[1] === "metrics") {
        const items = w[2].split("|").map((x) => { const k = x.indexOf("="); return [x.slice(0, k), x.slice(k + 1)]; });
        out.push(`<div class="metrics">${items.map(([v, t]) => `<div class="metric"><b>${esc(v)}</b><span>${esc(t)}</span></div>`).join("")}</div>`);
      } else out.push(`<div class="widget" data-widget="${esc(w[1])}"></div>`);
      i++; continue;
    }
    const h = /^(#{2,3})\s+(.*)$/.exec(l);
    if (h) {
      const id = slugify(h[2]); const tag = h[1].length === 2 ? "h2" : "h3";
      if (tag === "h2") toc.push({ id, title: h[2] });
      out.push(`<${tag} id="${id}"><a class="anchor" href="#${id}">#</a>${fix(inline(h[2]))}</${tag}>`); i++; continue;
    }
    if (l.startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (r: string) => r.replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
      const head = cells(rows[0]), body = rows.slice(2);
      out.push(`<div class="tbl"><table><thead><tr>${head.map((c) => `<th>${fix(inline(c))}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${cells(r).map((c) => `<td>${fix(inline(c))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if (/^(\d+\.|-)\s/.test(l)) {
      const ordered = /^\d+\./.test(l), items: string[] = [];
      while (i < lines.length && /^(\d+\.|-)\s/.test(lines[i])) items.push(lines[i++].replace(/^(\d+\.|-)\s+/, ""));
      out.push(`<${ordered ? "ol" : "ul"}>${items.map((x) => `<li>${fix(inline(x))}</li>`).join("")}</${ordered ? "ol" : "ul"}>`); continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{2,3}\s|\||```|::|\d+\.\s|-\s)/.test(lines[i])) para.push(lines[i++]);
    out.push(`<p>${fix(inline(para.join(" ")))}</p>`);
  }
  const text = md.replace(/\u0000L([^\u0001]+)\u0001[^\u0000]+\u0000/g, (_, c) => decodeURIComponent(c)).replace(/[#*`|>]/g, " ").replace(/\s+/g, " ").trim();
  return { html: out.join("\n"), toc, text };
}

/** Markdown for AI tools: our source, with widget lines replaced by a sentence */
export function mdForAi(title: string, md: string): string {
  return `# ${title}\n\n` + md.replace(/^::metrics (.*)$/gm, (_, s) => s.split("|").map((x: string) => { const k = x.indexOf("="); return `- ${x.slice(k + 1)}: ${x.slice(0, k)}`; }).join("\n"))
    .replace(/^::(\w+).*$/gm, (_, w) => `(interactive ${w} diagram on cour.fun/docs)`);
}
