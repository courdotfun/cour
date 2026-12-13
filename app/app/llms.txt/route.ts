import { DOCS2 } from "@/lib/docs/v2";
import { mdForAi } from "@/lib/docs/render";

// /llms.txt — the COUR docs as one Markdown file (index first, then every page), for AI tools.
export async function GET() {
  const index = DOCS2.map((d) => `- [${d.title}](https://cour.fun/docs/${d.slug}): ${d.desc}`).join("\n");
  const body = `# COUR docs\n\n> Launchpad on Elysium (chain 99901): tokens paired with crypto (HYPE, KNTQ) or stock tokens; bonding curve → Uniswap v4.\n\n## Pages\n${index}\n\n---\n\n` +
    DOCS2.map((d) => mdForAi(d.title, d.md)).join("\n\n---\n\n");
  return new Response(body, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300, s-maxage=3600" } });
}
