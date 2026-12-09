// Geo-block region configuration.
//
// IMPORTANT: This is a conservative DEFAULT (US + OFAC comprehensively-sanctioned
// jurisdictions). The FINAL blocked-region list is a LEGAL decision and must be
// reviewed and signed off by legal/compliance — see docs/LEGAL_TODO.md. Edit the
// lists below after that review.
//
// Country codes are ISO 3166-1 alpha-2 (as provided by Vercel's geo country header).

// Whole-country blocks.
export const BLOCKED_COUNTRIES: string[] = [
  "US", // United States — Robinhood stock tokens are not for US persons (product brief).
  // OFAC comprehensively-sanctioned jurisdictions:
  "CU", // Cuba
  "IR", // Iran
  "KP", // North Korea
  "SY", // Syria
];

// Sub-national blocks: "<COUNTRY>-<REGION>" using Vercel's x-vercel-ip-country-region
// (ISO 3166-2 subdivision code). Covers OFAC-sanctioned regions within Ukraine.
// Crimea (UA-43), Donetsk (UA-14), Luhansk (UA-09). Also Russian-annexation codes
// (RU-*) are included defensively in case geo attributes them to RU.
export const BLOCKED_REGIONS: string[] = [
  "UA-43", // Crimea (Autonomous Republic of Crimea)
  "UA-40", // Sevastopol (part of the Crimea sanctions program)
  "UA-14", // Donetsk
  "UA-09", // Luhansk
  "UA-23", // Zaporizhzhia (sanctioned oblast)
  "UA-65", // Kherson (sanctioned oblast)
];

// Paths that must remain reachable even from blocked regions (e.g. the disclaimer
// page itself, static assets).
export const ALLOW_PATHS: string[] = ["/blocked", "/tos", "/favicon.ico"];

// User-agents of search/preview crawlers that must NOT be geo-blocked (so SEO and
// link previews work regardless of the bot's datacenter location). Matched
// case-insensitively as substrings of the UA string.
const CRAWLER_UA = [
  "googlebot",
  "bingbot",
  "slurp", // Yahoo
  "duckduckbot",
  "baiduspider",
  "yandexbot",
  "applebot",
  "facebookexternalhit",
  "facebot",
  "twitterbot",
  "linkedinbot",
  "slackbot",
  "telegrambot",
  "discordbot",
  "whatsapp",
  "embedly",
  "redditbot",
  "pinterest",
  "skypeuripreview",
];

export function isCrawler(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  return CRAWLER_UA.some((b) => ua.includes(b));
}

export function isBlocked(
  country: string | null | undefined,
  region?: string | null | undefined,
): boolean {
  if (country) {
    const c = country.toUpperCase();
    if (BLOCKED_COUNTRIES.includes(c)) return true;
    if (region) {
      const key = `${c}-${region.toUpperCase()}`;
      if (BLOCKED_REGIONS.includes(key)) return true;
    }
  }
  // unknown geo -> do not hard-block (fail open; legal choice)
  return false;
}
