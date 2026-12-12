// Home sections on preview: which sections show, tokens per section (order), graduation bars,
// and the Show more page. Screenshots → docs/visual-diff/home-sections/
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun", OUT = "../docs/visual-diff/home-sections/";
mkdirSync(OUT, { recursive: true });
async function run(b, opts, tag) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
  const p = await ctx.newPage();
  await p.goto(APP + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(7000);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
  await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 2000 }).catch(() => {}); await p.waitForTimeout(1000);
  const r = await p.evaluate(() => [...document.querySelectorAll("#sections .hscroll[data-sec]")].map((h) => ({
    sec: h.dataset.sec, title: h.parentElement.querySelector(".row-head h2")?.textContent.replace(/\s+/g, " ").trim(),
    cards: [...h.querySelectorAll(".card")].map((c) => c.querySelector(".tick")?.textContent + " mc " + (c.querySelector(".mc")?.textContent || "") + (getComputedStyle(c.querySelector(".gbar") || c).display !== "none" && c.querySelector(".gbar") ? " grad " + c.querySelector(".gbar b").textContent : "")),
  })));
  console.log(tag, JSON.stringify(r));
  console.log(tag, "marquee:", JSON.stringify(await p.evaluate(() => (document.getElementById("mtrack")?.textContent || "").replace(/\s+/g, " ").slice(0, 160))));
  console.log(tag, "card badges:", JSON.stringify(await p.evaluate(() => [...new Set([...document.querySelectorAll("#sections .card .badge")].map((b) => b.textContent))])));
  const g = await p.$('.hscroll[data-sec="graduating"]');
  if (g) { await g.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 260)); await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}${tag}-sections.png` }); }
  // Show more on Graduation
  const ok = await p.evaluate(() => { if (!window.openCategory) return null; window.openCategory("graduating"); return [...document.querySelectorAll("#catGrid .card .gbar b")].map((b) => b.textContent); });
  console.log(tag, "show more (Graduation):", JSON.stringify(ok));
  await p.waitForTimeout(600); await p.screenshot({ path: `${OUT}${tag}-show-more-graduation.png` });
  await p.goto(APP + "/token/0x564b3e6736c62ba584ebdbe640d599d65310c1a3", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6000);
  console.log(tag, "token page:", JSON.stringify(await p.evaluate(() => ({ badge: document.getElementById("tkBadge")?.textContent, chip: document.getElementById("tkGradChip")?.textContent }))));
  await p.screenshot({ path: `${OUT}${tag}-token-page.png` });
  await ctx.close();
}
const cb = await chromium.launch({ channel: "chrome" });
await run(cb, { viewport: { width: 1920, height: 1080 } }, "1920");
await cb.close();
const wb = await webkit.launch();
await run(wb, { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, "390");
await wb.close();
