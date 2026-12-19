// The v8 page (public/v8/doc.html, verbatim design file) is served with lib/server/v8copy.ts applied. Proves every
// anchor still matches the design file, the replaced chatbot block is valid JavaScript, and the served copy passes the
// same rules as the docs (LP locked forever, no $60K / 99 % / burned LP / Stock Reserve / fake features).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyV8Copy } from "@/lib/server/v8copy";

const raw = readFileSync("public/v8/doc.html", "utf8");
const { html, missing } = applyV8Copy(raw);

describe("v8 copy fixes", () => {
  it("every anchor matches doc.html", () => {
    expect(missing).toEqual([]);
  });

  it("the chatbot block is valid JavaScript and answers from live data", () => {
    const a = html.indexOf("    var TOPICS=(function(){");
    const b = html.indexOf("\n    var cur='main', QA=TOPICS.main;", a);
    expect(a).toBeGreaterThan(0);
    const src = html.slice(a, b);
    const run = (D: unknown) => new Function("window", src + "\nreturn TOPICS;")({ __V8DATA__: D }) as Record<string, { q: string; a?: string }[]>;
    const paused = run({ launchesPaused: true, pairs: [{ symbol: "WHYPE", address: "0xAA" }, { symbol: "EQTSLA", address: "0xbb" }], launchQuotes: ["0xaa"] });
    const launch = paused.launch.map((x) => x.a ?? "").join("\n");
    expect(launch).toContain("Launches are paused right now.");
    expect(launch).toContain("Pairs with a USD price on COUR (start at a $4,000 market cap): HYPE.");
    expect(launch).not.toContain("EQTSLA");
    const official = run({ officialCour: "0x1234" }).official.find((x) => x.q === "Contract address")!.a!;
    expect(official).toContain("0x1234");
    expect(run({}).official.find((x) => x.q === "Contract address")!.a).toContain("isn't live yet");
  });

  it("served page has none of the ruled-out copy in visible strings", () => {
    const visible = [
      /LP burned|liquidity gets burned|Liquidity is <b>burned<\/b>|graduation liquidity is burned/i,
      /\$60K|\$60,000/,
      /falls from 99%|99% down to 0/,
      /Initial buy \(ETH\)/,
      /Stock Reserve<\/|the Stock Reserve\.|from Stock Reserve|Stock Reserve<\/div>/,
      /Most pools pay about|Yep! Open a token or stock, pick Limit/,
      /NVDA, TSLA, AAPL, META, MSFT, AMZN, GOOGL, SPY and QQQ/,
      /Earn fees on every swap|earn trading fees|earn a share of every swap fee|earn swap fees|Earn fees while you wait|You earn fees|Earn \/ Pools/i,
    ];
    for (const re of visible) expect(html, String(re)).not.toMatch(re);
  });
});
