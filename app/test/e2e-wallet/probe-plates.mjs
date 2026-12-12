import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const b = await chromium.launch({ channel: "chrome" });
for (const th of ["cartoon", "light"]) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.addInitScript((t) => { try { localStorage.setItem("cour_legal_ok", "1"); localStorage.setItem("eon-theme", t); } catch (e) {} }, th);
  await p.goto((process.env.APP_URL || "https://preview.cour.fun") + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(7000);
  console.log(th, await p.evaluate(() => JSON.stringify([...document.querySelectorAll(".lg-plate.lg-dark,.lg-plate.lg-light")].map((e) => {
    const u = e.tagName === "IMG" ? e.getAttribute("src") : ((/url\(["']?([^"')]+)/.exec(e.getAttribute("style") || "") || [])[1] || (e.querySelector("img") || {}).src || "");
    const card = e.closest("[data-stk],[data-tick],.mv-row,.news-item,.net-o,.net-dd");
    return (e.classList.contains("lg-dark") ? "dark:" : "light:") + (card ? (card.dataset.stk || card.dataset.tick || card.textContent.trim().slice(0, 12)) : e.className) + " " + (u.startsWith("data:") ? u.slice(0, 22) : u.slice(-28));
  }).filter((v, i, a) => a.indexOf(v) === i))));
  await p.close();
}
await b.close();
