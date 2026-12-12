import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const b = await chromium.launch({ channel: "chrome" });
for (const w of [1920, 390]) {
  const p = await b.newPage({ viewport: { width: w, height: 900 } });
  await p.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); } catch (e) {} });
  await p.goto("http://127.0.0.1:3102/", { waitUntil: "load" }); await p.waitForTimeout(2500);
  const r = await p.evaluate(() => {
    const f = document.getElementById("courFoot"), fb = f.getBoundingClientRect().bottom + scrollY;
    const out = [];
    document.querySelectorAll("body > *, main > *, #stage, #stage > *").forEach((e) => { const b = e.getBoundingClientRect(); if (b.height && b.bottom + scrollY > fb + 5) out.push((e.id || e.className || e.tagName).toString().slice(0, 40) + " top " + Math.round(b.top + scrollY) + " bottom " + Math.round(b.bottom + scrollY) + " pos " + getComputedStyle(e).position); });
    const m = document.querySelector("main"), cs = getComputedStyle(m);
    return { docH: document.documentElement.scrollHeight, footBottom: Math.round(fb), mainPadB: cs.paddingBottom, below: out.slice(0, 12), footParent: f.parentElement.tagName + "#" + f.parentElement.id };
  });
  console.log(w, JSON.stringify(r, null, 1));
  await p.close();
}
await b.close();
