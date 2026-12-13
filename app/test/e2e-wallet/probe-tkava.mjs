import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const b = await chromium.launch({ channel: "chrome" }), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); localStorage.setItem("eon-theme", "cartoon"); } catch (e) {} });
await p.goto((process.env.APP_URL || "https://preview.cour.fun") + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6500);
for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {}); await p.waitForTimeout(500);
await p.evaluate(() => window.openStock("EQAAPL")); await p.waitForTimeout(2500); await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(400);
console.log(await p.evaluate(() => {
  const a = document.getElementById("tkAva"), cs = getComputedStyle(a);
  const st = a.getAttribute("style") || "", m = /base64,([^"')]+)/.exec(st);
  let fillInfo = null; if (m) { const svg = atob(m[1]); fillInfo = (svg.match(/<svg[^>]*>/) || [""])[0].slice(0, 200); }
  return JSON.stringify({ cls: a.className, bgColor: cs.backgroundColor, inlineStart: st.slice(0, 80), children: [...a.children].map((c) => c.tagName + "." + c.className + " " + (c.getAttribute("src") || "").slice(0, 40)), svgTag: fillInfo, filter: cs.filter });
}));
await p.screenshot({ path: "../docs/visual-diff/logo-theme/probe-dark-EQAAPL.png", clip: { x: 20, y: 80, width: 420, height: 80 } });
await b.close();
