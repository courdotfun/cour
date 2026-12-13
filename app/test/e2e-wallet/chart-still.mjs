// Token chart: opens on 5M; with no trade the chart stays still (no new flat "–" candle every second);
// Home card sparklines are ONE colour (24 h change). Read-only, works against any deployment.
//   APP_URL=http://127.0.0.1:3102 TOKEN=0x… node test/e2e-wallet/chart-still.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3102";
const TOKEN = process.env.TOKEN ?? "0x067f0c08a1bd1d4b2d6e8c0c6d9e2a1ae0e01617";
let fails = 0;
const ok = (n, c, i) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i !== undefined ? " — " + JSON.stringify(i) : ""}`); };
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 1440, height: 1000 } });
await c.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
const p = await c.newPage(); const errs = [];
p.on("pageerror", (e) => errs.push(e.message.slice(0, 160)));
// Home sparklines
await p.goto(APP + "/", { waitUntil: "load" }); await p.waitForTimeout(5000);
for (const x of await p.$$("#lgOv .lg-chk input")) await x.check().catch(() => {});
await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {});
const sp = await p.evaluate(() => [...document.querySelectorAll("#sections .card")].map((cd) => {
  const up = !!cd.querySelector(".chg.up"), cols = new Set([...cd.querySelectorAll("svg.spark line")].map((l) => l.getAttribute("stroke")));
  return { tick: cd.dataset.tick, up, cols: [...cols] };
}));
const mixed = sp.filter((x) => x.cols.length > 1 || (x.cols[0] && x.cols[0] !== (x.up ? "#4ade80" : "#f87171")));
ok("Home: every card sparkline is one colour = its 24 h change", sp.length > 0 && mixed.length === 0, { cards: sp.length, mixed: mixed.slice(0, 3) });
// Crypto / Stock cards: line = 5-minute closes from /api/v8/sparks (realtime), many points, one colour
await p.waitForTimeout(7000);
const st = await p.evaluate(() => ({ whype: (window.__V8BRIDGE__.spark5m("WHYPE") || []).length, cards: [...document.querySelectorAll(".stk-sp svg")].map((g) => ({ pts: g.querySelectorAll("line").length + 1, cols: [...new Set([...g.querySelectorAll("line")].map((l) => l.getAttribute("stroke")))].length })) }));
const rich = st.cards.filter((c) => c.pts >= 12).length;
ok("Home: Crypto/Stock card lines use 5-minute data (realtime), one colour each", st.whype >= 12 && rich >= 2 && st.cards.every((c) => c.cols <= 1), { whypePoints: st.whype, cardsWith12plusPoints: rich, cards: st.cards.length });
// token page
await p.goto(APP + "/token/" + TOKEN, { waitUntil: "load" }); await p.waitForTimeout(7000);
const ui = await p.evaluate(() => ({
  toolbars: [...document.querySelectorAll("#token .tk-draws, #token .tk-inds")].filter((e) => e.offsetParent !== null).length,
  inds: [...document.querySelectorAll("#tkChart svg text")].map((e) => e.textContent).filter((x) => /^(MA|RSI|Vol)/i.test(x)),
}));
ok("chart: no MA / Vol / RSI and no drawing toolbar", ui.toolbars === 0 && ui.inds.length === 0, ui);
// TradingView Lightweight Charts drives the chart, with attribution
const lw = await p.evaluate(() => ({ on: !!document.querySelector("#token.lwc-on #tkLwc canvas"), oldSvgHidden: getComputedStyle(document.getElementById("tkChartWrap")).display === "none", logo: !!document.querySelector('#tkLwc a[href*="tradingview.com"]'), credit: (document.querySelector(".tk-lwc-credit") || {}).textContent || "" }));
ok("chart = TradingView Lightweight Charts (old SVG chart hidden), TradingView logo + credit line", lw.on && lw.oldSvgHidden && lw.logo && /TradingView/.test(lw.credit), lw);
// zoom out with the wheel (desktop): the visible range gets wider and stays (live updates don't undo it)
const box = await p.locator("#tkLwc").boundingBox();
const v0 = await p.evaluate(() => window.courLwc.view());
await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, 240); await p.waitForTimeout(120); }
await p.waitForTimeout(2600);
const v1 = await p.evaluate(() => window.courLwc.view());
ok("chart: wheel zooms OUT (wider range) and it sticks through live updates", v1.to - v1.from > (v0.to - v0.from) * 1.3, { before: v0, after: v1 });
// theme switch re-colours the chart but keeps the zoom
const th = await p.evaluate(async () => { const a = window.courLwc.view(); window.toggleTheme && window.toggleTheme(); await new Promise((r) => setTimeout(r, 600)); const b = window.courLwc.view(); window.toggleTheme && window.toggleTheme(); await new Promise((r) => setTimeout(r, 300)); return { a, b, light: document.body.classList.contains("theme-light") }; });
ok("chart: theme switch keeps the zoom", Math.abs((th.b.to - th.b.from) - (th.a.to - th.a.from)) < 0.5, th);
const tf = await p.evaluate(() => window._tkTf);
ok("token page opens on 5M", tf === "5M", tf);
const snap = () => p.evaluate(() => { const a = window._tkCandles || []; const l = a[a.length - 1] || {}; const v = window.courLwc && window.courLwc.view(); return { n: a.length, lastT: l.t, bars: v && v.bars, tf: v && v.tf }; });
for (const T of ["1S", "1M", "5M"]) {
  await p.evaluate((T) => window.tkSetTf && window.tkSetTf(T), T); await p.waitForTimeout(1500);
  const a = await snap(); await p.waitForTimeout(6000); const z = await snap();
  const sec = { "1S": 1, "1M": 60, "5M": 300 }[T], cur = Math.floor(Date.now() / 1000 / sec) * sec;
  ok(`${T}: realtime — the chart reaches the current bucket and keeps moving${T === "1S" ? " (new candle every second)" : ""}`, z.tf === T && z.bars === z.n && z.lastT >= cur - sec && (T !== "1S" || z.lastT > a.lastT), { before: a, after: z, cur });
}
ok("no page errors", errs.length === 0, errs.slice(0, 3));
await b.close();
console.log(fails ? `RESULT: ${fails} FAIL` : "RESULT: ALL PASS"); process.exit(fails ? 1 : 0);
