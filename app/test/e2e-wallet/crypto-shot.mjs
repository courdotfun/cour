// Crypto section + WHYPE/KNTQ detail at 360/390/430 (WebKit iPhone) and 1440 desktop → docs/visual-diff/crypto-phone/<TAG>-...
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun", TAG = process.env.TAG || "before", OUT = "../docs/visual-diff/crypto-phone/";
mkdirSync(OUT, { recursive: true });
const ONLY = (process.env.W || "360,390,430,1440").split(",").map(Number);
async function shoot(b, opts, w) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(APP + "/", { waitUntil: "load" }); await p.waitForTimeout(3500);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(800);
  await p.evaluate(() => document.getElementById("cryRow")?.closest(".sec-card,section,div")?.scrollIntoView({ block: "start" }));
  await p.evaluate(() => { const r = document.getElementById("cryRow"); if (r) window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 140); }); await p.waitForTimeout(900);
  await p.screenshot({ path: `${OUT}${TAG}-${w}-home-crypto.png` });
  const info = await p.evaluate(() => [...document.querySelectorAll("#cryRow .stk-card, #cryRow .card")].map((c) => c.innerText.replace(/\s+/g, " ").slice(0, 90)));
  console.log(w, "crypto cards:", JSON.stringify(info));
  for (const s of ["WHYPE", "KNTQ"]) {
    await p.evaluate((s) => window.openStock(s), s); await p.waitForTimeout(2500);
    const g = await p.evaluate(() => { const r = (q) => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }; return { vw: innerWidth, sw: document.documentElement.scrollWidth, token: r("#token"), about: r("#tkAbout"), chg: document.getElementById("tkChg")?.textContent, trades: document.querySelector("#token .tk-tabs + *, #tkTrades")?.innerText?.slice(0, 80) }; });
    console.log(w, s, JSON.stringify(g));
    await p.screenshot({ path: `${OUT}${TAG}-${w}-${s}.png`, fullPage: w < 800 });
  }
  await ctx.close();
}
const wb = await webkit.launch();
for (const w of ONLY.filter((x) => x < 800)) await shoot(wb, { ...devices["iPhone 13"], viewport: { width: w, height: 844 } }, w);
await wb.close();
if (ONLY.includes(1440)) { const cb = await chromium.launch({ channel: "chrome" }); await shoot(cb, { viewport: { width: 1440, height: 900 } }, 1440); await cb.close(); }
