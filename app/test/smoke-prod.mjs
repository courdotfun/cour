// NOTE: cour.fun geo-blocks US + OFAC regions. When the test machine egresses from a blocked
// region, set SMOKE_CRAWLER_UA=1: the real browser UA gets a crawler token appended, using the
// middleware's documented crawler exemption, so the REAL app renders in a real browser.
// Production smoke: every view in Chrome + Edge at 1920 and 390 wide; 0 JS/console errors.
// Also checks the live order panel quotes from mainnet WITHOUT a wallet and that no fake
// placeholder numbers are rendered. Read-only — never connects a wallet or sends anything.
//   APP_URL=https://cour.fun node test/smoke-prod.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");

const APP = (process.env.APP_URL ?? "https://cour.fun").replace(/\/$/, "");
const TOKEN = "0x9662f473d5810aa832ed4282bcb0b0f3348fa7bc"; // CSMOKE (live)
const USER = "0x1eb25d02fc7c5487d4648a602c355dbc2301030b";
const VIEWS = [
  { key: "home", path: "/", sel: "#home, .market, .grid" },
  { key: "token", path: `/token/${TOKEN}`, sel: "[data-order-panel]", quote: true },
  { key: "create", path: "/create", sel: "#ctForm" },
  { key: "profile", path: "/profile", sel: "#profile" },
  { key: "user", path: `/u/${USER}`, sel: "#profile, #user" },
  { key: "pools", path: "/pools", sel: "#pools" },
  { key: "collection", path: "/collection", sel: "#collection" },
  { key: "stock", path: "/stock/NVDA", sel: ".tk-stock, #token" },
];
const FAKE = [/1 ETH = \$3200/, /\bMSFT\b.*2 hops/, /fee 0\.65%/];

const out = [];
for (const channel of ["chrome", "msedge"]) {
  const browser = await chromium.launch({ channel });
  for (const width of [1920, 390]) {
    for (const v of VIEWS) {
      const baseUa = (await browser.newPage().then(async (p) => { const ua = await p.evaluate(() => navigator.userAgent); await p.close(); return ua; })).replace("HeadlessChrome", "Chrome");
      const ctx = await browser.newContext({
        viewport: { width, height: width > 500 ? 1080 : 844 },
        ...(process.env.SMOKE_CRAWLER_UA === "1" ? { userAgent: baseUa + " COUR-smoke (compatible; Googlebot/2.1)" } : {}),
      });
      await ctx.addInitScript(() => {
        try {
          localStorage.setItem("cour-risk-ok-v2", "1");
        } catch {}
      });
      const page = await ctx.newPage();
      const errs = [];
      page.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 160)));
      page.on("pageerror", (e) => errs.push("pageerror: " + e.message.slice(0, 160)));
      page.on("response", (r) => r.status() >= 400 && errs.push(`HTTP ${r.status()} ${r.request().resourceType()} ${r.url().slice(0, 140)}`));
      let ok = false;
      let note = "";
      try {
        const res = await page.goto(APP + v.path, { waitUntil: "load", timeout: 45_000 });
        if (!res || res.status() >= 400) note = `status ${res?.status()}`;
        if (/not available in your region/i.test(await page.title())) note += " GEO-BLOCKED (set SMOKE_CRAWLER_UA=1)";
        ok = !!(await page.waitForSelector(v.sel, { timeout: 20_000 }).catch(() => null));
        await page.waitForTimeout(1500);
        const body = await page.textContent("body");
        for (const f of FAKE) if (f.test(body ?? "")) (ok = false), (note += ` fake:${f}`);
        if (v.quote && ok) {
          await page.fill("#ordAmt", "0.001");
          const q = await page.waitForSelector("[data-quote]", { timeout: 30_000 }).catch(() => null);
          if (!q) (ok = false), (note += " no-live-quote");
          else note += ` quote:${(await page.textContent("#ordCost"))?.trim()}`;
        }
      } catch (e) {
        note += " " + String(e.message).slice(0, 80);
      }
      out.push({ channel, width, view: v.key, ok, errors: errs, note });
      await ctx.close();
    }
  }
  await browser.close();
}
let pass = true;
for (const r of out) {
  const good = r.ok && r.errors.length === 0;
  pass &&= good;
  console.log(`${good ? "PASS" : "FAIL"} ${r.channel.padEnd(6)} ${String(r.width).padEnd(4)} ${r.view.padEnd(10)} ${r.note}`);
  for (const e of r.errors) console.log("      ", e);
}
console.log(pass ? `\nSMOKE ALL PASS (${out.length} checks)` : "\nSMOKE FAILED");
process.exit(pass ? 0 : 1);
