// phone screenshots (WebKit iPhone 13, id-ID): header + given path
import { createRequire } from "node:module";
const { webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun";
const b = await webkit.launch();
const ctx = await b.newContext({ ...devices["iPhone 13"], locale: "id-ID" });
const p = await ctx.newPage();
await p.goto(APP + "/" + (process.env.SHOT_PATH === "home" || !process.env.SHOT_PATH ? "" : process.env.SHOT_PATH), { waitUntil: "load" });
await p.waitForTimeout(Number(process.env.SHOT_WAIT || 5000));
for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(800);
console.log(JSON.stringify(await p.evaluate(() => { const h = document.querySelector("header, .top, .topbar, nav"); const r = h && h.getBoundingClientRect(); return { tag: h && (h.tagName + "." + h.className), h: r && Math.round(r.height) }; })));
await p.screenshot({ path: `test/e2e-wallet/out/phone-${(process.env.SHOT_PATH || "home").replace(/\W/g, "_")}.png` });
await b.close();
