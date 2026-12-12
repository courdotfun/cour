// footer screenshots + geometry at 1280/1440/1920/2560 and phone 390 → docs/visual-diff/footer/<tag>-<w>.png
import { createRequire } from "node:module";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "http://127.0.0.1:3102", TAG = process.env.TAG || "before", OUT = "../docs/visual-diff/footer/";
import { mkdirSync } from "node:fs"; mkdirSync(OUT, { recursive: true });
async function one(b, opts, w) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(APP + "/", { waitUntil: "load" }); await p.waitForTimeout(2500);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(500);
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(800);
  const g = await p.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), Math.round(b.width)]; };
    return { vw: innerWidth, foot: r("#courFoot"), sections: r("#sections"), main: r("main"), legal: document.querySelectorAll(".legal-links").length, title: document.title };
  });
  console.log(w, JSON.stringify(g));
  await p.screenshot({ path: `${OUT}${TAG}-${w}.png` });
  await ctx.close();
}
const cb = await chromium.launch({ channel: "chrome" });
for (const w of [1280, 1440, 1920, 2560]) await one(cb, { viewport: { width: w, height: 900 } }, w);
await cb.close();
const wb = await webkit.launch();
await one(wb, { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, 390);
await wb.close();
