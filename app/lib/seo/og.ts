// Link-preview tags (X / Telegram / Discord / iMessage). Rendered server-side into every v8 page
// by app/v8doc/route.ts (replacing the <!--OG-->…<!--/OG--> block of doc.html) and mirrored in the
// root layout's metadata for the few non-v8 pages.
export const SITE = "https://cour.fun";
export const OG_TITLE = "COUR — Token launchpad on Elysium";
export const OG_DESC = "Launch tokens paired with stocks & crypto. Bonding curve → Uniswap v4, LP locked forever in the COUR hook.";
export const OG_IMAGE_PATH = "/og/cour-og-v2.png?v=3";
export const OG_IMAGE = `${SITE}${OG_IMAGE_PATH}`;
export const OG_ALT = "COUR — launch tokens paired with stocks & crypto on Elysium";
export const TWITTER_SITE = "@courdotfun";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export type OgInput = { title: string; description: string; url: string; image: string; alt: string };
export const OG_DEFAULT: OgInput = { title: OG_TITLE, description: OG_DESC, url: `${SITE}/`, image: OG_IMAGE, alt: OG_ALT };

export function ogBlock(o: OgInput): string {
  const p = (k: string, v: string) => `<meta property="${k}" content="${esc(v)}">`;
  const n = (k: string, v: string) => `<meta name="${k}" content="${esc(v)}">`;
  return [
    "<!--OG-->",
    n("description", o.description),
    p("og:type", "website"), p("og:site_name", "COUR"), p("og:url", o.url),
    p("og:title", o.title), p("og:description", o.description),
    p("og:image", o.image), p("og:image:type", "image/png"), p("og:image:width", "1200"), p("og:image:height", "630"), p("og:image:alt", o.alt),
    n("twitter:card", "summary_large_image"), n("twitter:site", TWITTER_SITE),
    n("twitter:title", o.title), n("twitter:description", o.description),
    n("twitter:image", o.image), n("twitter:image:alt", o.alt),
    "<!--/OG-->",
  ].join("\n");
}

/** pair label as people know it: WHYPE → HYPE */
export const pairLabel = (sym: string) => (sym === "WHYPE" ? "HYPE" : sym);
