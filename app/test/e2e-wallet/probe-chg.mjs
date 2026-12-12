import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const b = await chromium.launch({ channel: "chrome" }); const p = await b.newPage();
const reqs = []; p.on("response", (r) => { if (r.url().includes("stock-hist")) reqs.push(r.status() + " " + r.url().split("?")[1]); });
await p.goto("https://preview.cour.fun/stock/WHYPE", { waitUntil: "load" }); await p.waitForTimeout(15000);
console.log(JSON.stringify(await p.evaluate(() => ({ chg: window.__V8BRIDGE__.stockChg().WHYPE, hasEX: !!window.EX, tkChg: document.getElementById("tkChg")?.textContent, badge: document.getElementById("tkBadge")?.textContent, stocks: (window.__V8BRIDGE__.data.stocks || []).slice(0, 2).map((s) => [s.sym, s.chainId, s.chg24h, (s.hist || []).length]) }))));
console.log(reqs.slice(0, 4).join("\n")); await b.close();
