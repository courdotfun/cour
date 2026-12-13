// desktop layout screenshots (1440×900 and 1920×1080): home, stock page; footer/chart sizes
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "http://127.0.0.1:3102";
const b = await chromium.launch({ channel: "chrome" });
for (const [w, h] of [[1440, 900], [1920, 1080]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} });
  await p.goto(APP + "/" + (process.env.SHOT_PATH === "home" ? "" : (process.env.SHOT_PATH || "stock/EQNVDA")), { waitUntil: "load" }); await p.waitForTimeout(Number(process.env.SHOT_WAIT || 5000));
  for (const b2 of await p.$$("#lgOv .lg-chk input")) await b2.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(1500);
  const m = await p.evaluate(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const x = e.getBoundingClientRect(); return [Math.round(x.left), Math.round(x.width), Math.round(x.height)]; }; return { foot: r("#courFoot"), footParent: document.querySelector("#courFoot")?.parentElement?.tagName, chart: r("#tkChart"), main: r("main"), body: document.body.scrollWidth }; });
  console.log(w, JSON.stringify(m));
  await p.screenshot({ path: `test/e2e-wallet/out/desk-stock-${w}.png` });
  await p.evaluate(() => document.getElementById("courFoot").scrollIntoView()); await p.waitForTimeout(500);
  await p.screenshot({ path: `test/e2e-wallet/out/desk-foot-${w}.png` });
  await p.close();
}
await b.close();
