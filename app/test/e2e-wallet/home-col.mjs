// Home right column: Top users → Live trades → Top Movers, sticky, at 1280/1440/1920/2560 → docs/visual-diff/home-col/
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "http://127.0.0.1:3102", OUT = "../docs/visual-diff/home-col/";
mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ channel: "chrome" });
for (const w of [1280, 1440, 1920, 2560]) {
  const p = await b.newPage({ viewport: { width: w, height: Math.round(w * 0.5625) } });
  await p.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} });
  await p.goto(APP + "/", { waitUntil: "load" }); await p.waitForTimeout(3000);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(800);
  const order = await p.evaluate(() => [...document.querySelector(".news-panel").children].map((c) => c.id || c.className));
  await p.screenshot({ path: `${OUT}${w}-top.png` });
  await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.55)); await p.waitForTimeout(700);
  const r = await p.evaluate(() => { const n = document.querySelector(".news-panel").getBoundingClientRect(); return { top: Math.round(n.top), bottom: Math.round(n.bottom), vh: innerHeight }; });
  await p.screenshot({ path: `${OUT}${w}-scrolled.png` });
  console.log(w, JSON.stringify({ order, panelInViewportAfterScroll: r }));
  await p.close();
}
await b.close();
