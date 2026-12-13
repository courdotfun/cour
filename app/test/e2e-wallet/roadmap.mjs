// /roadmap on preview: direct load + client-side nav (footer, docs sidebar, $COUR doc, back button),
// forbidden-wording check, layout overflow check, and screenshots dark/light at 1440/1920/2560 + phones.
// → docs/visual-diff/roadmap/
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun", OUT = fileURLToPath(new URL("../../../docs/visual-diff/roadmap/", import.meta.url));
mkdirSync(OUT, { recursive: true });
const BAD = [/25\s*\/\s*75/, /10[–-]20\s*%/, /1[.,]1\s*×/, /1[.,]25/, /1[.,]5\s*×/, /cooldown/i, /7[- ]day/i, /usulan/i, /proposal/i, /OpenSea/i, /legal/i, /debt securities/i, /licensed partners/i, /track the real share price/i, /\b1:1\b/];
async function prep(ctx, theme) {
  await ctx.addInitScript((th) => { try { localStorage.setItem("cour_legal_ok", "1"); localStorage.setItem("eon-theme", th); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} }, theme);
}
async function closeGate(p) { for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {}); await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {}); }
async function shots(b, opts, tag, theme, full) {
  const ctx = await b.newContext(opts); await prep(ctx, theme);
  const p = await ctx.newPage();
  await p.goto(APP + "/roadmap", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6000); await closeGate(p); await p.waitForTimeout(400);
  const info = await p.evaluate((bad) => {
    const s = document.getElementById("roadmap"), txt = s ? s.innerText : "";
    return {
      path: location.pathname, view: document.body.dataset.view, active: !!(s && s.classList.contains("active")), title: document.title,
      quarters: s ? s.querySelectorAll(".rm-q").length : 0, months: s ? s.querySelectorAll(".rm-m").length : 0, badges: s ? s.querySelectorAll(".rm-m .rm-b.planned").length : 0,
      chains: s ? [...s.querySelectorAll(".rm-c")].map((c) => c.querySelector("b").textContent + ": " + c.querySelector(".rm-b").textContent) : [],
      newsHidden: getComputedStyle(document.querySelector(".news-panel") || document.body).display === "none" || !document.querySelector(".news-panel"),
      overflowX: document.documentElement.scrollWidth - innerWidth,
      bad: bad.map((r) => new RegExp(r[0], r[1])).filter((r) => r.test(txt)).map(String),
      staking: /Stake \$COUR to earn a share \(20%\) of platform revenue, paid in real yield\. Audited before launch\./.test(txt),
      disclaimer: /Roadmap is a plan, not a promise\. Dates and features may change\. Features that hold user funds go live only after an audit\./.test(txt),
    };
  }, BAD.map((r) => [r.source, r.flags]));
  console.log(tag, theme, JSON.stringify(info));
  if (full) await p.screenshot({ path: `${OUT}${tag}-${theme}-full.png`, fullPage: true });
  else await p.screenshot({ path: `${OUT}${tag}-${theme}.png` });
  await ctx.close();
}
async function nav(b) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); await prep(ctx, "cartoon");
  const p = await ctx.newPage(); let loads = 0; p.on("load", () => loads++);
  await p.goto(APP + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6000); await closeGate(p);
  const l0 = loads;
  const step = async (name, fn) => { await fn(); await p.waitForTimeout(700); console.log("nav", name, JSON.stringify(await p.evaluate(() => ({ path: location.pathname, view: document.body.dataset.view, h1: (document.querySelector(".view.active h1") || {}).textContent || null }))), "reloads:", loads - l0); };
  await step("footer → Roadmap", () => p.click('#courFoot a[href="/roadmap"]'));
  await step("hero link → $COUR doc", () => p.click('#roadmap a[href="/docs/cour"]'));
  console.log("nav $COUR doc has roadmap link:", await p.evaluate(() => !!document.querySelector('#docs .dv-body a[href="/roadmap"]')));
  await step("$COUR doc → Roadmap", () => p.click('#docs .dv-body a[href="/roadmap"]'));
  await step("back", () => p.goBack());
  await step("docs sidebar → Roadmap", () => p.click('#docs .dv-side a[href="/roadmap"]'));
  await step("bottom nav home", () => p.evaluate(() => window.showView("home")));
  await step("back", () => p.goBack());
  await ctx.close();
}
const cb = await chromium.launch({ channel: "chrome" });
await nav(cb);
for (const th of ["cartoon", "light"]) {
  await shots(cb, { viewport: { width: 1440, height: 900 } }, "1440", th, true);
  await shots(cb, { viewport: { width: 1920, height: 1080 } }, "1920", th, false);
  await shots(cb, { viewport: { width: 2560, height: 1440 } }, "2560", th, false);
  await shots(cb, { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, "360", th, true);
}
await cb.close();
const wb = await webkit.launch();
for (const th of ["cartoon", "light"]) await shots(wb, { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, "390", th, true);
await wb.close();
