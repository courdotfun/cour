import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const b = await chromium.launch({ channel: "chrome" }), p = await b.newPage({ viewport: { width: 1440, height: 900 } });
p.on("pageerror", (e) => console.log("pageerror", e.message));
await p.goto(process.env.SIM + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(7000);
console.log(await p.evaluate(() => {
  const row = document.getElementById("cryRow"); console.log; window.__cr = { scrollLeft: row.scrollLeft, first: row.firstElementChild.className + " " + row.firstElementChild.textContent.replace(/s+/g," ").slice(0,40), order: getComputedStyle(row.firstElementChild).order, dir: getComputedStyle(row).flexDirection };
  const c = [...document.querySelectorAll("#sections .card")].find((x) => /coink/i.test(x.textContent));
  const nodes = []; const w = document.createTreeWalker(c, 4); let t; while ((t = w.nextNode())) if (/coink/i.test(t.nodeValue)) nodes.push(JSON.stringify(t.nodeValue) + " in ." + t.parentElement.className);
  const tok = (window.__V8DATA__.tokens || []).find((x) => /coink/i.test(x.tick));
  return JSON.stringify({ nodes, tick: tok && tok.tick, addr: tok && tok.address, off: window.__V8DATA__.officialCour, badges: document.querySelectorAll(".cour-off").length, cr: window.__cr });
}));
await b.close();
