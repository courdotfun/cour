// docs + home screenshots (desktop 1440 / iPhone WebKit) and console-error check
import { createRequire } from "node:module";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "http://127.0.0.1:3102";
const out = "test/e2e-wallet/out/";
const errs = [];
async function shots(browser, ctxOpts, tag) {
  const ctx = await browser.newContext(ctxOpts), p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error") errs.push(tag + ": " + m.text().slice(0, 200)); });
  p.on("pageerror", (e) => errs.push(tag + " pageerror: " + String(e).slice(0, 200)));
  for (const s of ["overview", "fees", "trading", "fee-modes", "pair-assets", "contracts"]) {
    await p.goto(`${APP}/docs/${s}`, { waitUntil: "load" }); await p.waitForTimeout(1200);
    const info = await p.evaluate(() => ({ widgets: [...document.querySelectorAll(".widget")].map((w) => w.dataset.widget + ":" + (w.querySelector("svg,.kv,div") ? "ok" : "EMPTY")), toc: document.querySelectorAll(".toc a").length, h1: document.querySelector("h1")?.textContent }));
    console.log(tag, s, JSON.stringify(info));
    await p.screenshot({ path: `${out}docs-${tag}-${s}.png`, fullPage: s === "fees" });
  }
  // search + copy menu
  await p.goto(`${APP}/docs/overview`, { waitUntil: "load" });
  await p.fill("[data-search]", "graduation"); await p.waitForTimeout(400);
  console.log(tag, "search results", await p.$$eval("[data-sres] a", (a) => a.length));
  await p.screenshot({ path: `${out}docs-${tag}-search.png` });
  await ctx.close();
}
const cb = await chromium.launch({ channel: "chrome" });
await shots(cb, { viewport: { width: 1440, height: 900 } }, "desk");
// home with the Crypto section
const hp = await (await cb.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await hp.goto(APP + "/", { waitUntil: "load" }); await hp.waitForTimeout(3000);
for (const c of await hp.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
await hp.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await hp.waitForTimeout(800);
console.log("home sections", JSON.stringify(await hp.$$eval(".row-head h2", (h) => h.map((x) => x.textContent))), await hp.textContent("#tokCount").catch(() => ""));
await hp.evaluate(() => document.getElementById("cryRow")?.scrollIntoView({ block: "center" })); await hp.waitForTimeout(500);
await hp.screenshot({ path: `${out}home-crypto-desk.png` });
await hp.goto(APP + "/stock/KNTQ", { waitUntil: "load" }); await hp.waitForTimeout(3500);
console.log("KNTQ page", JSON.stringify(await hp.evaluate(() => ({ stats: [...document.querySelectorAll("#tkStats .tk-stat-l")].map((x) => x.textContent), about: [...document.querySelectorAll("#tkAbout .tk-ab span")].map((x) => x.textContent), badge: document.getElementById("tkBadge")?.textContent }))));
await hp.screenshot({ path: `${out}crypto-kntq-desk.png` });
await cb.close();
const wb = await webkit.launch();
await shots(wb, { ...devices["iPhone 13"], locale: "id-ID" }, "phone");
await wb.close();
console.log("errors", JSON.stringify(errs.slice(0, 10)));
