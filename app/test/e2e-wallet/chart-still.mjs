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
// token page
await p.goto(APP + "/token/" + TOKEN, { waitUntil: "load" }); await p.waitForTimeout(7000);
const ui = await p.evaluate(() => ({
  toolbars: [...document.querySelectorAll("#token .tk-draws, #token .tk-inds")].filter((e) => e.offsetParent !== null).length,
  inds: [...document.querySelectorAll("#tkChart svg text")].map((e) => e.textContent).filter((x) => /^(MA|RSI|Vol)/i.test(x)),
}));
ok("chart: no MA / Vol / RSI and no drawing toolbar", ui.toolbars === 0 && ui.inds.length === 0, ui);
// zoom out with the wheel (desktop): more candles fit on screen
const vc0 = await p.evaluate(() => window._tkVc);
const box = await p.locator("#tkChartWrap").boundingBox();
await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

for (let i = 0; i < 5; i++) { await p.mouse.wheel(0, 120); await p.waitForTimeout(120); }
await p.waitForTimeout(400);
await p.waitForTimeout(2500); // the per-second live update must NOT undo it
const vc1 = await p.evaluate(() => window._tkVc), n1 = await p.evaluate(() => (window._tkCandles || []).length);
ok("chart: wheel zooms OUT (more slots) and it sticks through live updates, also past the candle count", vc1 > vc0, { slotsBefore: vc0, after: vc1, candles: n1 });
const tf = await p.evaluate(() => window._tkTf);
ok("token page opens on 5M", tf === "5M", tf);
const snap = () => p.evaluate(() => { const a = window._tkCandles || []; const l = a[a.length - 1] || {}; return { n: a.length, lastT: l.t, flat: a.filter((k) => k.o === k.c && k.h === k.l).length }; });
for (const T of ["1S", "1M", "5M"]) {
  await p.evaluate((T) => window.tkSetTf && window.tkSetTf(T), T); await p.waitForTimeout(1500);
  const a = await snap(); await p.waitForTimeout(6000); const z = await snap();
  ok(`${T}: no trade → chart still (no candle added in 6 s)`, a.n === z.n && a.lastT === z.lastT, { before: a, after: z });
}
ok("no page errors", errs.length === 0, errs.slice(0, 3));
await b.close();
console.log(fails ? `RESULT: ${fails} FAIL` : "RESULT: ALL PASS"); process.exit(fails ? 1 : 0);
