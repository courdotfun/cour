// Token metadata JSON is untrusted (anyone can launch with any metadataURI): keep a description ≤ 600 chars and
// links that are https:// URLs (≤ 200 chars) on the known keys only. Pure — shared by the server and tests.
const LINK_KEYS = ["website", "web", "x", "twitter", "telegram", "tg", "discord", "dc"];
export function cleanMeta(j: unknown): { description: string | null; links: Record<string, string> | null } {
  const o = (j && typeof j === "object" ? j : {}) as { description?: unknown; links?: unknown };
  const description = typeof o.description === "string" && o.description.trim() ? o.description.trim().slice(0, 600) : null;
  const links: Record<string, string> = {};
  if (o.links && typeof o.links === "object") {
    for (const [k, v] of Object.entries(o.links as Record<string, unknown>)) {
      if (!LINK_KEYS.includes(k) || typeof v !== "string" || v.length > 200) continue;
      try {
        const u = new URL(v);
        if (u.protocol === "https:") links[k] = u.toString();
      } catch {
        /* not a URL */
      }
    }
  }
  return { description, links: Object.keys(links).length ? links : null };
}
