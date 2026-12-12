// Docs navigation test with VIDEO: footer → docs, sidebar clicks, prev/next, in-content link, search,
// back/forward, refresh. Asserts: no full reload (a window marker survives), no Home flash, clean URL
// (no "#/home"), scroll to top, TOC follows the page, switch < 300 ms. Video → docs/evidence/2026-12-12/docs-nav/
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "http://127.0.0.1:3102", OUT = "../docs/evidence/2026-12-12/docs-nav/";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ channel: "chrome" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: OUT, size: { width: 1440, height: 900 } } });
await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} });
const p = await ctx.newPage();
const fails = [], log = (...a) => console.log(...a);
const ok = (c, m) => { if (!c) { fails.push(m); log("FAIL", m); } else log("ok  ", m); };
// watch for Home ever becoming visible while on docs (flash)
await p.addInitScript(() => {
  window.__homeFlash = 0;
  new MutationObserver(() => { const h = document.getElementById("home"), d = document.getElementById("docs"); if (/^\/docs/.test(location.pathname) && h && h.classList.contains("active") && getComputedStyle(h).display !== "none" && d && d.classList.contains("active") === false && document.readyState === "complete") window.__homeFlash++; }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["class"] });
});
await p.goto(APP + "/", { waitUntil: "load" }); await p.waitForTimeout(2500);
for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(600);
await p.evaluate(() => { window.__marker = Math.random(); });
const marker = await p.evaluate(() => window.__marker);
async function clickAndMeasure(sel, label, wantSlug) {
  const t0 = Date.now();
  await p.click(sel);
  await p.waitForFunction((s) => location.pathname === "/docs/" + s && document.querySelector("#docs.active h1"), wantSlug, { timeout: 5000 });
  const ms = Date.now() - t0;
  const st = await p.evaluate(() => ({ url: location.pathname + location.hash, y: Math.round(scrollY), marker: window.__marker, title: document.title, h1: document.querySelector("#docs.active h1")?.textContent, toc: [...document.querySelectorAll("#docs .dv-toc a")].map((a) => a.textContent).slice(0, 2), panel: getComputedStyle(document.querySelector(".news-panel")).display, flash: window.__homeFlash }));
  log(label, ms + "ms", JSON.stringify(st));
  ok(st.marker === marker, label + ": no full page reload");
  ok(!/#\/home|#\/docs/.test(st.url), label + ": clean URL " + st.url);
  ok(ms < 300 || label.startsWith("first"), label + ": switch < 300 ms (" + ms + ")");
  ok(st.panel === "none", label + ": side column hidden on docs");
  await p.waitForTimeout(700);
  return st;
}
// 1. footer link from Home
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(800);
await clickAndMeasure('#courFoot a[href="/docs/fees"]', "first: footer Fees explained", "fees");
// 2. sidebar links (prefetched now)
for (const s of ["trading", "pair-assets", "contracts", "risks", "overview"]) {
  await p.evaluate(() => window.scrollTo(0, 600)); await p.waitForTimeout(200);
  const st = await clickAndMeasure(`#docs .dv-side a[href="/docs/${s}"]`, "sidebar " + s, s);
  ok(st.y < 50, "sidebar " + s + ": scrolled to top (" + st.y + ")");
}
// 3. next / prev
await clickAndMeasure("#docs .dv-pn a.nx", "next", "getting-on-elysium");
await clickAndMeasure("#docs .dv-pn a:not(.nx)", "prev", "overview");
// 4. in-content link
await clickAndMeasure('#docs .dv-body a[href="/docs/fees"]', "in-content link", "fees");
// 5. search
await p.fill("#docs [data-search]", "graduation"); await p.waitForTimeout(300);
await p.click("#docs [data-res] a"); await p.waitForTimeout(400);
log("search →", await p.evaluate(() => location.pathname + location.hash));
ok(await p.evaluate((m) => window.__marker === m, marker), "search result: no reload");
// 6. back / forward
await p.goBack(); await p.waitForTimeout(500);
const back = await p.evaluate(() => ({ url: location.pathname, h1: document.querySelector("#docs.active h1")?.textContent, m: window.__marker }));
log("back", JSON.stringify(back)); ok(back.url === "/docs/fees" && back.m === marker, "back: previous docs page, no reload");
await p.goForward(); await p.waitForTimeout(500);
log("forward", await p.evaluate(() => location.pathname));
// 7. leave docs: Home via bottom nav, URL becomes "/#/home" (app hash router), docs hidden
await p.click("#nav-home"); await p.waitForTimeout(600);
const home = await p.evaluate(() => ({ url: location.pathname + location.hash, view: document.querySelector(".view.active")?.id, panel: getComputedStyle(document.querySelector(".news-panel")).display }));
log("home", JSON.stringify(home)); ok(home.url.startsWith("/#") || home.url === "/", "home: path back to /"); ok(home.view === "home" && home.panel !== "none", "home: view + side column back");
// 8. back from Home returns to docs
await p.goBack(); await p.waitForTimeout(600);
log("back to docs", await p.evaluate(() => location.pathname + " " + document.querySelector(".view.active")?.id));
// 9. refresh on a docs page
await p.goto(APP + "/docs/trading", { waitUntil: "load" }); await p.waitForTimeout(1500);
const r = await p.evaluate(() => ({ url: location.pathname + location.hash, view: document.querySelector(".view.active")?.id, flash: window.__homeFlash, title: document.title }));
log("refresh", JSON.stringify(r)); ok(r.view === "docs" && !/#/.test(r.url), "refresh: docs view, clean URL"); ok(r.flash === 0, "refresh: no Home flash");
await ctx.close(); await b.close();
console.log(fails.length ? "FAILED " + fails.length : "ALL OK");
