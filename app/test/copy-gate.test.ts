// Copy gate (2c-H): the public copy may only state what the deployed contracts do. Fails on wording the owner ruled out
// (docs/v2/PUBLIC_COPY.md, docs/v2/STAGE2C.md): LP "burned" / LP at 0x…dEaD, "$60K", "99 %", "automatic" buybacks,
// Stock Reserve, version mentions, the previous contract set's API, the previous $COUR, Robinhood.
// Scans the rendered docs (lib/docs/v2.ts incl. the generated integration kit) and the public static UI files.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DOCS2 } from "@/lib/docs/v2";

const BANNED: [RegExp, string][] = [
  [/burned at graduation|LP burned|liquidity (is|gets) burned|LP NFT|burned on purpose|burned LP|LP is burned/i, "LP burned"],
  [/\$60K|\$60,000|\$60k/i, "$60K"],
  [/99 ?% → 0|99 ?%/, "99 %"],
  [/automatic(ally)? buyback|auto-?buyback|buybacks? (run|happen)s? automatically/i, "automatic buyback"],
  [/Stock Reserve/i, "Stock Reserve"],
  [/(?<![-\w])v1\b|\bCOUR v2\b|legacy contracts|previous (factory|version|contracts)|old (factory|contracts)/i, "version mention"],
  [/COURRouter|Router\.buy|curveOf\(|CurveTrade|PriceReaderV4|Curve implementation/i, "previous contract set"],
  [/0xe1f86f20eb53bc08044c9c9fff7ac307cb78bbbe|0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10/i, "previous addresses"],
  [/Robinhood/i, "Robinhood"],
  [/\$50 minimum|≥ \$50/i, "$50 buyback minimum"],
  [/20 ?% of platform revenue|rewards paid in \$COUR|\(vested\)/i, "old team commitment"],
];
// 0x…dEaD may appear only for BUYBACK_BURN and the holder-eligibility list, never next to LP / liquidity
const DEAD_OK = /buyback|burn|not eligible|eligible/i;

function offenders(text: string): string[] {
  const out: string[] = [];
  text.split("\n").forEach((line, i) => {
    if (line.includes("copy-gate: allow")) return; // explicit, reviewed exception (e.g. old URL slugs → redirects)
    for (const [re, name] of BANNED) if (re.test(line)) out.push(`${name} @${i + 1}: ${line.trim().slice(0, 140)}`);
    if (/0x…dEaD|0x0+dEaD/i.test(line) && (!DEAD_OK.test(line) || /\bLP\b|liquidity/i.test(line))) out.push(`dEaD @${i + 1}: ${line.trim().slice(0, 140)}`);
  });
  return out;
}

/** every UI source file of the React app (the rollback path, COUR_UI=react) — the gate covers all paths */
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts)$/.test(n) && !/\.test\./.test(n)) out.push(p.replace(/\\/g, "/"));
  }
  return out;
}

describe("public copy gate", () => {
  it("docs (all pages, rendered) state only contract facts", () => {
    const all = DOCS2.map((d) => `${d.title}\n${d.desc}\n${d.md}`).join("\n");
    expect(all).not.toMatch(/\$\{/); // no unrendered template
    expect(offenders(all)).toEqual([]);
    // owner 19 Dec: the $COUR page never mentions buybacks
    expect(DOCS2.find((d) => d.slug === "cour")!.md).not.toMatch(/buyback/i);
  });
  it("public static UI copy (docs widgets, SEO strings)", () => {
    const files = [
      "public/v8/docs-view.js", "public/docs-app.js", "public/oink-mascot.js", "lib/seo/og.ts",
      "app/token/[address]/opengraph-image.tsx", "components/market/Promos.tsx", "components/shell/BottomNav.tsx",
    ];
    const found = files.flatMap((f) => offenders(readFileSync(f, "utf8")).map((o) => `${f} ${o}`));
    expect(found).toEqual([]);
  });
  it("React app (rollback path): components/ and app/ UI sources", () => {
    const files = [...walk("components"), ...walk("app"), ...walk("config")].filter((f) => !f.startsWith("app/api/"));
    const found = files.flatMap((f) => offenders(readFileSync(f, "utf8")).map((o) => `${f} ${o}`));
    expect(found).toEqual([]);
  });
});
