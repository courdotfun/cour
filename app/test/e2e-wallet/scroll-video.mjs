// Home scroll test with VIDEO: slow + fast scroll from top to footer and back.
// Desktop 1440/1920 in Chrome and Edge, phone 390 in WebKit (iPhone).
// Objective check every frame: the right column keeps the same offset from the left content (no jump /
// lag), never has an inner scrollbar, and the page ends below both columns.
// Videos → docs/evidence/2026-12-12/scroll/<browser>-<w>.webm
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, renameSync, statSync } from "node:fs";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun", OUT = "../docs/evidence/2026-12-12/scroll/";
mkdirSync(OUT, { recursive: true });
const runs = [
  { name: "chrome", launch: () => chromium.launch({ channel: "chrome" }), w: 1440, h: 900 },
  { name: "chrome", launch: () => chromium.launch({ channel: "chrome" }), w: 1920, h: 1080 },
  { name: "edge", launch: () => chromium.launch({ channel: "msedge" }), w: 1440, h: 900 },
  { name: "edge", launch: () => chromium.launch({ channel: "msedge" }), w: 1920, h: 1080 },
  { name: "iphone-webkit", launch: () => webkit.launch(), w: 390, h: 844, phone: true },
].filter((r) => !process.env.ONLY || process.env.ONLY.split(",").includes(r.name + "-" + r.w));
let fails = 0;
for (const r of runs) {
  let b; try { b = await r.launch(); } catch (e) { console.log(r.name, r.w, "SKIP (browser not installed):", String(e.message).split("\n")[0]); continue; }
  const vs = r.phone ? { width: 390, height: 844 } : { width: Math.min(r.w, 1280), height: Math.round(Math.min(r.w, 1280) * r.h / r.w) };
  const dir = OUT + "tmp-" + r.name + "-" + r.w + "/"; mkdirSync(dir, { recursive: true });
  const ctx = await b.newContext({ ...(r.phone ? devices["iPhone 13"] : {}), viewport: { width: r.w, height: r.h }, recordVideo: { dir, size: vs } });
  await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(APP + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6000);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 2000 }).catch(() => {}); await p.waitForTimeout(1000);
  // sample: offset between the column and the left content, inner scrollbars
  await p.evaluate(() => {
    window.__S = []; const P = document.querySelector(".news-panel"), L = document.querySelector("#home .promos") || document.querySelector("main");
    (function tick() { const a = P.getBoundingClientRect(), c = L.getBoundingClientRect(); window.__S.push({ d: Math.round((a.top - c.top) * 10) / 10, y: scrollY }); requestAnimationFrame(tick); })();
  });
  const H = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (const [label, step, wait] of [["slow", 40, 16], ["fast", 400, 16]]) {
    for (let y = 0; y <= H; y += step) { await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(wait); }
    await p.waitForTimeout(600);
    for (let y = H; y >= 0; y -= step * 2) { await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(wait); }
    await p.waitForTimeout(600);
    console.log(r.name, r.w, label, "done");
  }
  await p.evaluate(() => { const f = document.getElementById("courFoot"); window.scrollTo(0, f.getBoundingClientRect().top + scrollY - innerHeight * 0.55); }); await p.waitForTimeout(700);
  await p.screenshot({ path: OUT + r.name + "-" + r.w + "-footer.png" });
  const res = await p.evaluate(() => {
    const ds = window.__S.map((s) => s.d), P = document.querySelector(".news-panel");
    const inner = [...P.querySelectorAll("*"), P].filter((e) => e.scrollHeight > e.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map((e) => e.className || e.id);
    const foot = document.getElementById("courFoot"), pb = P.getBoundingClientRect().bottom + scrollY, fb = foot ? foot.getBoundingClientRect().top + scrollY : 0;
    return { frames: ds.length, offsetMin: Math.min(...ds), offsetMax: Math.max(...ds), innerScroll: inner, columnEndsAboveFooter: !foot || pb <= fb + 1, rows: { trades: [...document.querySelectorAll("#newsList > *")].filter((e) => getComputedStyle(e).display !== "none").length, movers: [...document.querySelectorAll("#moversList > *")].filter((e) => getComputedStyle(e).display !== "none").length } };
  });
  const ok = (res.offsetMax - res.offsetMin) < 1 && !res.innerScroll.length && res.columnEndsAboveFooter;
  if (!ok) fails++;
  console.log(r.name, r.w, ok ? "OK" : "FAIL", JSON.stringify(res));
  await ctx.close(); await b.close();
  const f = readdirSync(dir).filter((x) => x.endsWith(".webm")).map((x) => dir + x).sort((a, b) => statSync(b).size - statSync(a).size)[0];
  if (f) renameSync(f, OUT + r.name + "-" + r.w + ".webm");
}
console.log(fails ? "FAILED " + fails : "ALL OK");
