// Official $COUR simulation (OFFICIAL_COUR_ADDRESS = a test CA): pinned first, gold badge on its page,
// first card of the Crypto section. Screenshots → docs/visual-diff/official/
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "http://127.0.0.1:3102", OUT = "../docs/visual-diff/official/"; mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ channel: "chrome" }), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} });
await p.goto(APP + "/", { waitUntil: "load" }); await p.waitForTimeout(3000);
for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
await p.click("#lgOv .lg-btn:not(.ghost)").catch(() => {}); await p.waitForTimeout(1000);
const r = await p.evaluate(() => ({
  official: window.__V8BRIDGE__.officialCour(),
  firstInNew: [...document.querySelectorAll("#sections .row-head")].map((h) => h.textContent.trim().slice(0, 14) + " → " + (h.nextElementSibling?.querySelector(".card .name")?.textContent || "")),
  cryptoFirst: document.querySelector("#cryRow .card")?.textContent.trim().slice(0, 30),
}));
console.log(JSON.stringify(r));
await p.evaluate(() => document.getElementById("cryRow")?.scrollIntoView({ block: "center" })); await p.waitForTimeout(400);
await p.screenshot({ path: OUT + "home-crypto.png" });
await p.goto(APP + "/token/0x564b3e6736c62ba584ebdbe640d599d65310c1a3", { waitUntil: "load" }); await p.waitForTimeout(3500);
console.log("token page badge:", await p.evaluate(() => document.querySelector("#token .cour-off")?.textContent));
await p.screenshot({ path: OUT + "token-page.png" });
await b.close();
