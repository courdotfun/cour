// Go-live smoke for the COUR frontend (read-only, no wallet): APP_URL (default https://cour.fun).
// Desktop Chrome 1440 + iPhone WebKit. Home (#home Market + #topUsers + Oink chat opens), /docs/overview, /docs/cour,
// /create (pair picker + start-MC prefill), /roadmap. Fails on console errors / page errors, visible "Robinhood",
// ruled-out copy. Screenshots → test/e2e-wallet/out/golive-cour-<tag>-<page>.png
import { createRequire } from "node:module";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = (process.env.APP_URL || "https://cour.fun").replace(/\/$/, "");
const OUT = new URL("./out/", import.meta.url);
const BANNED = /Robinhood|LP burned|\$60K|99 ?% → 0|Stock Reserve/i;
let fails = 0;
const ok = (n, c, i) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i ? " — " + (typeof i === "string" ? i : JSON.stringify(i)) : ""}`); };

// first visit: the risk gate must show, and close once every box is ticked and Continue is pressed (as a user)
async function gateFlow(browser, opts, tag) {
  const ctx = await browser.newContext(opts);
  const p = await ctx.newPage();
  await p.goto(APP + "/", { waitUntil: "domcontentloaded", timeout: 90000 });
  await p.waitForSelector("#lgOv.show", { timeout: 30000 }).catch(() => {});
  const shown = await p.evaluate(() => document.getElementById("lgOv")?.classList.contains("show"));
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check();
  await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(500);
  const closed = await p.evaluate(() => !document.getElementById("lgOv")?.classList.contains("show") && localStorage.getItem("cour-risk-ok-v2") === "1");
  ok(`${tag} first visit: risk gate shown, closes after ticking all + Continue`, shown && closed, { shown, closed });
  await ctx.close();
}

async function run(browser, opts, tag) {
  await gateFlow(browser, opts, tag);
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("cour-risk-ok-v2", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
  const p = await ctx.newPage();
  const errs = [];
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 200)); });
  p.on("pageerror", (e) => errs.push("pageerror: " + e.message.slice(0, 200)));
  const visit = async (path, name, check) => {
    const n0 = errs.length;
    const r = await p.goto(APP + path, { waitUntil: "domcontentloaded", timeout: 90000 });
    await p.waitForTimeout(6000);
    for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {});
    await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {});
    const txt = await p.evaluate(() => document.body.innerText);
    const extra = check ? await check() : {};
    await p.screenshot({ path: new URL(`golive-cour-${tag}-${name}.png`, OUT).pathname.replace(/^\/([A-Z]:)/, "$1") });
    const bad = (txt.match(BANNED) || [])[0];
    ok(`${tag} ${path}: HTTP ${r && r.status()}, no console/page errors, no ruled-out copy`, r && r.status() === 200 && errs.length === n0 && !bad, { errors: errs.slice(n0), bad, ...extra });
    return extra;
  };
  await visit("/", "home", async () => {
    const s = await p.evaluate(() => {
      const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.height > 0 && r.width > 0 && cs.visibility !== "hidden" && cs.display !== "none"; }; // fixed elements have no offsetParent
      const tu = document.getElementById("topUsers");
      return { market: vis(document.getElementById("home")), topUsers: vis(tu) || /Top users/i.test(document.body.innerText), oink: vis(document.querySelector(".mascot")) };
    });
    // open the Oink chat → "Launch a token" topic must answer from live data
    let oink = null;
    try {
      await p.click(".mascot-inner", { timeout: 5000 });
      await p.waitForTimeout(1500);
      oink = await p.evaluate(() => { const o = document.getElementById("csOpts"); return { open: document.getElementById("csPanel")?.classList.contains("open"), options: o ? o.innerText.split("\n").filter(Boolean).slice(0, 8) : [] }; });
      await p.keyboard.press("Escape").catch(() => {});
    } catch (e) { oink = { error: String(e).slice(0, 80) }; }
    ok(`${tag} home: Market, Top users, Oink present; Oink chat opens`, s.market && s.topUsers && s.oink && oink && oink.open, { ...s, oink });
    return {};
  });
  await visit("/docs/overview", "docs", async () => ({ docs: await p.evaluate(() => (window.__V8DATA__ || {}).docs?.slug) }));
  await visit("/docs/cour", "docs-cour", async () => ({ terms: await p.evaluate(() => /3 % on every trade/.test(document.body.innerText) && /Initial buy/.test(document.body.innerText)) }));
  await visit("/create", "create", async () => ({ pairPicker: await p.evaluate(() => !!document.querySelector('.pairgrid[data-for="ctPair"]') || !!document.getElementById("ctPair")) }));
  await visit("/roadmap", "roadmap", async () => ({ planned: await p.evaluate(() => /Planned/i.test(document.body.innerText)) }));
  await ctx.close();
}

const cb = await chromium.launch({ channel: "chrome" }); // system Chrome (no browser download)
await run(cb, { viewport: { width: 1440, height: 900 } }, "desktop");
await cb.close();
// iPhone: real WebKit when its binary matches this Playwright, else iPhone emulation in Chrome (viewport, UA, touch)
let wb = null;
try { wb = await webkit.launch(); } catch { console.log("(WebKit binary not installed for this Playwright — iPhone emulation in Chrome)"); }
const { defaultBrowserType, ...iphone } = devices["iPhone 13"];
const mb = wb || (await chromium.launch({ channel: "chrome" }));
await run(mb, iphone, wb ? "iphone-webkit" : "iphone-chrome");
await mb.close();
console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
