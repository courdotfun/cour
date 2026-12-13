// Top users: reference (index (2).html, local file) vs preview, side by side → docs/visual-diff/top-users/sbs-<w>.png
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun", REF = process.env.REF, OUT = "../docs/visual-diff/top-users/";
mkdirSync(OUT, { recursive: true });
async function grab(b, opts, url, file) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6000);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 2000 }).catch(() => {}); await p.waitForTimeout(800);
  await p.evaluate(() => { document.querySelectorAll("#lgOv,.lg-ov").forEach((e) => e.remove()); });
  const el = await p.$("#topUsers");
  const g = await p.evaluate(() => { const t = document.getElementById("topUsers"); const r = t.getBoundingClientRect(); const h = t.querySelector(".row-head").getBoundingClientRect(); return { w: Math.round(r.width), headGap: Math.round(h.top - r.top), pod: [...t.querySelectorAll(".tu-pc")].map((c) => c.className.replace("tu-pc ", "") + ":" + c.querySelector(".tu-nm").textContent), rows: t.querySelectorAll(".tu-row").length, nmClipped: [...t.querySelectorAll(".tu-pc .tu-nm")].some((n) => n.scrollWidth > n.clientWidth + 1 && n.textContent !== "—") }; });
  await el.scrollIntoViewIfNeeded(); await p.waitForTimeout(400);
  await el.screenshot({ path: file });
  await ctx.close();
  return g;
}
const cb = await chromium.launch({ channel: "chrome" }), wb = await webkit.launch();
const pairs = [];
for (const w of [1280, 1440, 1920, 2560, 390]) {
  const b = w === 390 ? wb : cb, opts = w === 390 ? { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } } : { viewport: { width: w, height: Math.round(w * 0.5625) } };
  const rg = await grab(b, opts, REF, `${OUT}ref-${w}.png`);
  const pg = await grab(b, opts, APP + "/", `${OUT}preview-${w}.png`);
  console.log(w, "ref", JSON.stringify(rg)); console.log(w, "preview", JSON.stringify(pg));
  pairs.push(w);
}
// compose side-by-side images
const p = await (await cb.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
for (const w of pairs) {
  const a = readFileSync(`${OUT}ref-${w}.png`).toString("base64"), b = readFileSync(`${OUT}preview-${w}.png`).toString("base64");
  await p.setContent(`<body style="margin:0;background:#06100c;font:600 15px system-ui;color:#cfe;display:flex;gap:24px;padding:18px;align-items:flex-start;width:max-content"><div><div style="margin-bottom:8px">Reference · index (2).html · ${w}px</div><img src="data:image/png;base64,${a}"></div><div><div style="margin-bottom:8px">preview.cour.fun · ${w}px</div><img src="data:image/png;base64,${b}"></div></body>`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}sbs-${w}.png`, fullPage: true });
}
await cb.close(); await wb.close();
