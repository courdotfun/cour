// Home vs /docs/<page> side by side: 1440 / 390 px × dark (cartoon) / light → docs/visual-diff/docs-v9/
import { createRequire } from "node:module";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "http://127.0.0.1:3102", OUT = "../docs/visual-diff/docs-v9/", PAGE = process.env.DOC || "trading";
const errs = [];
async function run(browserType, ctxOpts, size) {
  const b = await browserType.launch(browserType === chromium ? { channel: "chrome" } : {});
  for (const theme of ["cartoon", "light"]) {
    const ctx = await b.newContext(ctxOpts);
    await ctx.addInitScript((t) => { try { localStorage.setItem("eon-theme", t); localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} }, theme);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(size + " " + theme + ": " + String(e).slice(0, 160)));
    p.on("console", (m) => { if (m.type() === "error") errs.push(size + " " + theme + " console: " + m.text().slice(0, 160)); });
    for (const [name, path] of [["home", "/"], ["docs-" + PAGE, "/docs/" + PAGE]]) {
      await p.goto(APP + path, { waitUntil: "load" }); await p.waitForTimeout(2500);
      for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
      await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(600);
      const info = await p.evaluate(() => ({ view: document.querySelector(".view.active")?.id, hdr: !!document.querySelector("header .brand"), nav: !!document.querySelector(".navbar"), foot: !!document.getElementById("courFoot"), h1Font: getComputedStyle(document.querySelector("#docs h1") || document.body).fontFamily.slice(0, 40), bodyFont: getComputedStyle(document.body).fontFamily.slice(0, 40), theme: document.body.dataset.theme }));
      console.log(size, theme, name, JSON.stringify(info));
      await p.screenshot({ path: `${OUT}${size}-${theme === "cartoon" ? "dark" : "light"}-${name}.png` });
    }
    await ctx.close();
  }
  await b.close();
}
await run(chromium, { viewport: { width: 1440, height: 900 } }, "1440");
await run(webkit, { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, "390");
console.log("errors", JSON.stringify(errs.slice(0, 10)));
