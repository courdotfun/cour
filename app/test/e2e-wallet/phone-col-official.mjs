// Phone 390 (WebKit iPhone): Home right-column order + Official badge (simulation deployment) → docs/visual-diff/official/phone-*.png
import { createRequire } from "node:module";
const { webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const SIM = process.env.SIM, OUT = "../docs/visual-diff/official/";
const b = await webkit.launch(), ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: 390, height: 844 } });
await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
const p = await ctx.newPage();
await p.goto(SIM + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(7000);
for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 2000 }).catch(() => {}); await p.waitForTimeout(800);
const r = await p.evaluate(() => ({
  order: [...document.querySelector(".news-panel").children].map((c) => c.id || c.className),
  sw: document.documentElement.scrollWidth,
  official: window.__V8BRIDGE__.officialCour(),
  badges: document.querySelectorAll(".cour-off").length,
  cryptoFirst: document.querySelector("#cryRow .card .name")?.textContent,
  firstPerSection: [...document.querySelectorAll("#sections .row-head")].map((h) => h.textContent.trim().slice(0, 12) + " -> " + (h.parentElement.querySelector(".card .name")?.textContent || "")),
}));
console.log(JSON.stringify(r));
await p.evaluate(() => { const r = document.getElementById("cryRow"); window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 120); }); await p.waitForTimeout(800);
await p.screenshot({ path: OUT + "phone-390-home-crypto.png" });
await p.evaluate(() => { const r = document.querySelector(".news-panel"); window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 70); }); await p.waitForTimeout(800);
await p.screenshot({ path: OUT + "phone-390-right-column.png" });
await p.goto(SIM + "/token/0x564b3e6736c62ba584ebdbe640d599d65310c1a3", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(7000);
console.log("token badge:", await p.evaluate(() => document.querySelector("#token .cour-off")?.textContent), "scrollWidth", await p.evaluate(() => document.documentElement.scrollWidth));
await p.screenshot({ path: OUT + "phone-390-token.png" });
await b.close();
