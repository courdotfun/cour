// Logos follow the theme: dark vs light screenshots (Home, token page, Create pair chips, wallet modal)
// at 1440 and phone 390, plus a no-flash check (after a theme toggle the logos are already swapped in the
// same task, before the next frame) and plate colours per theme. → docs/visual-diff/logo-theme/
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL || "https://preview.cour.fun", OUT = "../docs/visual-diff/logo-theme/";
mkdirSync(OUT, { recursive: true });
async function shots(b, opts, w, theme) {
  const ctx = await b.newContext(opts);
  await ctx.addInitScript((th) => { try { localStorage.setItem("cour_legal_ok", "1"); localStorage.setItem("eon-theme", th); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} }, theme);
  const p = await ctx.newPage();
  const go = async (path) => { await p.goto(APP + path, { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6500); for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {}); await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {}); await p.waitForTimeout(500); };
  await go("/");
  const info = await p.evaluate(() => ({
    theme: document.body.dataset.theme, light: document.body.classList.contains("theme-light"),
    plates: [...new Set([...document.querySelectorAll(".lg-plate")].map((e) => getComputedStyle(e).backgroundColor))],
    nPlates: document.querySelectorAll(".lg-plate").length,
  }));
  console.log(w, theme, JSON.stringify(info));
  await p.evaluate(() => { const r = document.getElementById("cryRow"); if (r) window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 160); }); await p.waitForTimeout(700);
  await p.screenshot({ path: `${OUT}${w}-${theme}-home.png` });
  if (w > 800) { await p.evaluate(() => { const r = document.getElementById("stkRow"); if (r) window.scrollTo(0, r.getBoundingClientRect().top + scrollY - 300); }); await p.waitForTimeout(600); await p.screenshot({ path: `${OUT}${w}-${theme}-home-stocks.png` }); }
  await p.evaluate(() => window.openStock && window.openStock("EQAAPL")); await p.waitForTimeout(2500); await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}${w}-${theme}-token-EQAAPL.png` });
  console.log(w, theme, "token avatar:", JSON.stringify(await p.evaluate(() => { const a = document.getElementById("tkAva"); const st = a.getAttribute("style") || ""; const m = /base64,([^"')]+)/.exec(st); return { plate: getComputedStyle(a).backgroundColor, logoFill: m ? ((atob(m[1]).match(/<svg[^>]*>/) || [""])[0].match(/fill="[^"]*"/) || ["original"])[0] : null }; })));
  await p.evaluate(() => window.showView && window.showView("create")); await p.waitForTimeout(1500);
  await p.evaluate(() => { const g = document.querySelector('.pairgrid[data-for="ctPair"]'); if (g) window.scrollTo(0, g.getBoundingClientRect().top + scrollY - 200); }); await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}${w}-${theme}-create-chips.png` });
  const opened = await p.evaluate(() => { try { if (window.openWModal) { window.openWModal("swap"); return true; } } catch (e) {} return false; });
  await p.waitForTimeout(1200); if (opened) await p.screenshot({ path: `${OUT}${w}-${theme}-wallet-modal.png` });
  await ctx.close();
}
async function noFlash(b) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); localStorage.setItem("eon-theme", "cartoon"); } catch (e) {} });
  const p = await ctx.newPage(); await p.goto(APP + "/", { waitUntil: "domcontentloaded", timeout: 90000 }); await p.waitForTimeout(6500);
  const r = await p.evaluate(async () => {
    const pick = () => [...document.querySelectorAll('img[src^="data:image/svg"],[style*="data:image/svg"]')].map((e) => (e.getAttribute("src") || e.getAttribute("style")).length).join(",");
    const before = pick(); window.toggleTheme ? window.toggleTheme() : null;
    await Promise.resolve(); // mutation-observer microtask has run; no frame painted yet
    const sameTask = pick(), light = document.body.classList.contains("theme-light");
    const bg = [...document.querySelectorAll(".lg-plate")].slice(0, 3).map((e) => getComputedStyle(e).backgroundColor);
    return { toggled: !!window.toggleTheme, light, changedBeforePaint: before !== sameTask, plateBg: bg };
  });
  console.log("no-flash", JSON.stringify(r));
  await ctx.close();
}
const cb = await chromium.launch({ channel: "chrome" });
for (const th of ["cartoon", "light"]) await shots(cb, { viewport: { width: 1440, height: 900 } }, 1440, th);
await noFlash(cb);
await cb.close();
const wb = await webkit.launch();
for (const th of ["cartoon", "light"]) await shots(wb, { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } }, 390, th);
await wb.close();
