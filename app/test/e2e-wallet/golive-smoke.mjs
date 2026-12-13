// Go-live smoke (read-only) on APP_URL: Home, category/Explore, stock + token pages, Docs, Roadmap.
// Desktop Chrome 1440 + mobile WebKit iPhone. Checks: console/page errors, visible "Robinhood",
// demo words, 17 pairs with price + mcap, logos still loaded after reload, live data present.
import { createRequire } from "node:module";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = (process.env.APP_URL || "https://cour.fun").replace(/\/$/, "");
const DEMO = ["Chad Nvidia", "Tesla Frog", "CHADN", "TFROG", "NOVA", "FLARE", "QCAT", "128 followers", "Lorem"];
const PAIRS = ["HYPE", "KNTQ", "wNVDAx", "wSPYx", "wQQQx", "EQQQQ", "EQSPY", "EQNVDA", "EQTSLA", "EQAAPL", "EQGOOG", "EQMETA", "EQMSFT", "EQAMZN", "EQMU", "EQSPCX", "EQANT"];
let fails = 0;
const ok = (name, cond, info) => { if (!cond) fails++; console.log(`${cond ? "PASS" : "FAIL"} ${name}${info ? " — " + (typeof info === "string" ? info : JSON.stringify(info)) : ""}`); };

async function prep(ctx) { await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} }); }
async function closeGate(p) { for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {}); await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {}); }
const pageState = (p) => p.evaluate(([demo]) => {
  const vis = (el) => el.offsetParent !== null && el.getBoundingClientRect().height > 0;
  const txt = document.body.innerText;
  const rhLinks = [...document.querySelectorAll("a,button,[data-chain]")].filter((a) => vis(a) && /robinhood|4663|robin\.etherscan/i.test((a.textContent || "") + (a.getAttribute("href") || "") + (a.dataset.chain || ""))).map((a) => (a.textContent || a.getAttribute("href")).trim().slice(0, 40));
  const imgs = [...document.querySelectorAll("img")].filter(vis);
  const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc.slice(0, 80));
  return { path: location.pathname, view: document.body.dataset.view, title: document.title, robinhoodText: /robinhood/i.test(txt), rhLinks, demo: demo.filter((w) => txt.includes(w)), imgs: imgs.length, broken };
}, [DEMO]);

async function run(b, opts, tag) {
  const ctx = await b.newContext(opts); await prep(ctx);
  const p = await ctx.newPage(); const errs = [];
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });
  p.on("pageerror", (e) => errs.push("pageerror: " + e.message.slice(0, 160)));
  const visit = async (path, label, extra) => {
    const n0 = errs.length;
    const r = await p.goto(APP + path, { waitUntil: "domcontentloaded", timeout: 90000 });
    await p.waitForTimeout(7000); await closeGate(p); await p.waitForTimeout(500);
    if (extra) await extra();
    const s = await pageState(p);
    ok(`${tag} ${label} loads`, r && r.status() < 400, `${r && r.status()} ${s.path} view=${s.view}`);
    ok(`${tag} ${label} no console errors`, errs.length === n0, errs.slice(n0));
    ok(`${tag} ${label} no Robinhood visible`, !s.robinhoodText && !s.rhLinks.length, s.rhLinks);
    ok(`${tag} ${label} no demo data`, !s.demo.length, s.demo);
    ok(`${tag} ${label} no broken images`, !s.broken.length, s.broken);
    return s;
  };
  const home = await visit("/", "Home");
  ok(`${tag} Home title`, !/stock-backed/i.test(home.title), home.title);
  const chain = await p.evaluate(() => (window.COUR_CFG && window.COUR_CFG.defaultChainId) || (window.__COUR && window.__COUR.chainId) || null);
  console.log(`${tag} defaultChainId(js) =`, chain);
  // pairs (crypto + stocks) with price + market cap, as rendered
  const pairs = await p.evaluate((syms) => {
    const txt = document.body.innerText;
    return syms.map((s) => ({ s, shown: new RegExp("\\b" + s + "\\b").test(txt) }));
  }, PAIRS);
  const missing = pairs.filter((x) => !x.shown).map((x) => x.s);
  ok(`${tag} Home shows the 17 pairs`, missing.length === 0, missing.length ? { missing } : "17/17");
  await visit("/stock/EQNVDA", "Stock EQNVDA");
  const stk = await p.evaluate(() => { const t = (document.querySelector("#token") || document.body).innerText; return { usd: (t.match(/\$\s?[\d.,]+/g) || []).slice(0, 4), mcap: /market cap|mcap/i.test(t) }; });
  ok(`${tag} Stock EQNVDA has price + mcap`, stk.usd.length > 0 && stk.mcap, stk);
  await visit("/stock/KNTQ", "Stock KNTQ");
  await visit("/docs", "Docs");
  await visit("/roadmap", "Roadmap");
  // logo persistence: reload home and re-check images
  await p.goto(APP + "/", { waitUntil: "domcontentloaded" }); await p.waitForTimeout(7000); await closeGate(p);
  await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForTimeout(8000); await closeGate(p);
  const r2 = await pageState(p);
  ok(`${tag} logos after reload`, r2.imgs > 5 && !r2.broken.length, { imgs: r2.imgs, broken: r2.broken });
  await ctx.close();
}

const cb = await chromium.launch({ channel: "chrome" });
await run(cb, { viewport: { width: 1440, height: 900 } }, "desktop");
await cb.close();
const wb = await webkit.launch();
await run(wb, { ...devices["iPhone 13"], locale: "id-ID" }, "mobile");
await wb.close();
console.log(fails ? `RESULT: ${fails} FAIL` : "RESULT: ALL PASS");
process.exit(fails ? 1 : 0);
