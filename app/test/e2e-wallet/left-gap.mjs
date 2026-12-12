// Home desktop: empty space under the left column (last section → footer) at 1440/1920, sections shown,
// visible Live-trade rows. Screenshot → docs/visual-diff/home-col/gap-<w>.png
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun", OUT = "../docs/visual-diff/home-col/";
const b = await chromium.launch({ channel: "chrome" });
for (const w of [1440, 1920]) {
  const p = await b.newPage({ viewport: { width: w, height: Math.round(w * 0.5625) } });
  await p.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
  await p.goto(APP + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(7000);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 2000 }).catch(() => {}); await p.waitForTimeout(1200);
  const r = await p.evaluate(() => {
    const secs = [...document.querySelectorAll("#home .sec-card, #home > *:not(#topUsers)")].filter((e) => e.offsetHeight && getComputedStyle(e).display !== "none");
    const lastBottom = Math.max(...secs.map((e) => e.getBoundingClientRect().bottom));
    const foot = document.getElementById("courFoot").getBoundingClientRect().top;
    const col = document.querySelector(".news-panel").getBoundingClientRect();
    return {
      sections: [...document.querySelectorAll("#sections .row-head h2")].map((h) => h.textContent.replace(/\s+/g, " ").trim()),
      leftGapCssPx: Math.round(foot - lastBottom), columnBottomToFooter: Math.round(foot - col.bottom),
      trades: [...document.querySelectorAll("#newsList > *")].filter((e) => getComputedStyle(e).display !== "none").length,
      scale: Math.round(document.getElementById("stage").getBoundingClientRect().width / 1920 * 1000) / 1000,
    };
  });
  console.log(w, JSON.stringify(r));
  await p.evaluate(() => { const f = document.getElementById("courFoot"); window.scrollTo(0, f.getBoundingClientRect().top + scrollY - innerHeight * 0.7); }); await p.waitForTimeout(600);
  await p.screenshot({ path: `${OUT}gap-${w}.png` });
  await p.close();
}
await b.close();
