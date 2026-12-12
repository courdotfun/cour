import { DOCS2 } from "@/lib/docs/v2";
import { renderMd, mdForAi } from "@/lib/docs/render";

// Every docs page, pre-rendered, in one cacheable JSON: the in-app docs view prefetches it once and
// then switches pages client-side (no reload, < 300 ms). Same content as /docs/<slug> and /llms.txt.
export async function GET() {
  const pages: Record<string, unknown> = {};
  DOCS2.forEach((d, i) => {
    const r = renderMd(d.md);
    pages[d.slug] = {
      slug: d.slug, title: d.title, group: d.group, desc: d.desc, html: r.html, toc: r.toc, md: mdForAi(d.title, d.md),
      prev: DOCS2[i - 1] ? { slug: DOCS2[i - 1].slug, title: DOCS2[i - 1].title } : null,
      next: DOCS2[i + 1] ? { slug: DOCS2[i + 1].slug, title: DOCS2[i + 1].title } : null,
    };
  });
  return Response.json({ pages, nav: DOCS2.map((x) => ({ slug: x.slug, title: x.title, group: x.group })) }, { headers: { "cache-control": "public, max-age=120, s-maxage=600, stale-while-revalidate=3600" } });
}
