// v8 port gate: design/cour-v8.html (the spec) vs the running app, same view, same width.
// Areas that show REAL data on the app (token cards, prices, counts, news, toasts) are
// masked on both sides; everything else must match within GATE (0.5%).
// Usage: APP_URL=http://127.0.0.1:3102 node test/v8port-diff.mjs <view> [widths]
//   view: home | token | stock | create | pools | profile   (hash route in v8)
// Output: docs/visual-diff/v8-port/<view>/<width>-{v8,app,diff}.png + summary.json
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { chromium } from "@playwright/test";

const APP = process.env.APP_URL || "http://127.0.0.1:3102";
const view = process.argv[2] || "home";
const widths = (process.argv[3] || "375,390,768,1024,1440,1920").split(",").map(Number);
const GATE = 0.005;
const repo = resolve(process.cwd(), "..");
const V8 = pathToFileURL(join(repo, "design", "cour-v8.html")).href;
const out = join(repo, "docs", "visual-diff", "v8-port", view);
mkdirSync(out, { recursive: true });

// per view: [v8 hash, app path, masked selectors (real-data regions)]
const VIEWS = {
  home: ["#/home", "/", ["#sections", "#tokCount", "#topUsers", "#newsList", "#moversList", ".toaster", ".mascot", "#csPanel", ".promos", ".end-run"]],
  token: ["#/token/NOVA", "/token/0x9662f473d5810aa832ed4282bcb0b0f3348fa7bc", ["#tkAva", "#tkName", "#tkTick", "#tkBadge", "#tkAddr", "#tkPrice", "#tkChg", "#tkChart", "#tkStats", ".tk-card:has(#tkTradeList)", ".tk-card:has(#tkAbout)", ".tk-priceline", ".tk-tfs", "#tkTfs", "#tkUpdCard", "#tkResCard", "#tkOrdersCard", "#ordRoute", "#ordPayBal", "#ordPayPx", "#ordCost", "#ordBtn", ".toaster", ".mascot", "#csPanel", "#newsList", "#moversList", ".news-panel"]],
  stock: ["#/token/NVDA", "/stock/NVDA", ["#tkPrice", "#tkChg", "#tkChart", "#tkStats", ".tk-card:has(#tkTradeList)", ".tk-card:has(#tkAbout)", ".tk-priceline", "#ordRoute", "#ordPayBal", "#ordPayPx", "#ordCost", "#stkNote2", ".toaster", ".mascot", "#csPanel", "#newsList", "#moversList", "#tkResCard", "#tkOrdersCard"]],
  create: ["#/create", "/create", [".toaster", ".mascot", "#csPanel"]],
  profile: ["#/profile", "/profile", [".toaster", ".mascot", "#csPanel"]],
  pools: ["#/pools", "/pools", [".toaster", ".mascot", "#csPanel", ".pl-card"]],
};
const [hash, path, masks] = VIEWS[view] ?? VIEWS.home;

const FREEZE = `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}`;

async function shot(page, url, w) {
  await page.setViewportSize({ width: w, height: w <= 820 ? 844 : 1000 });
  await page.goto(url, { waitUntil: "load", timeout: 90000 });
  await page.addStyleTag({ content: FREEZE }).catch(() => {});
  await page.waitForTimeout(1800);
  // close first-visit overlays identically on both sides
  await page.evaluate(() => { document.querySelectorAll(".lg-ov.show,#lgOv.show").forEach((e) => e.classList.remove("show")); window.scrollTo(0, 0); });
  await page.waitForTimeout(300);
  const rects = await page.evaluate((sels) => sels.flatMap((s) => [...document.querySelectorAll(s)].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })), masks);
  return { png: PNG.sync.read(await page.screenshot({ fullPage: false })), rects };
}

function paint(png, rects) {
  for (const [x, y, w, h] of rects)
    for (let j = Math.max(0, y | 0); j < Math.min(png.height, (y + h) | 0); j++)
      for (let i = Math.max(0, x | 0); i < Math.min(png.width, (x + w) | 0); i++) {
        const k = (j * png.width + i) * 4; png.data[k] = 255; png.data[k + 1] = 0; png.data[k + 2] = 255; png.data[k + 3] = 255;
      }
}

const b = await chromium.launch({ channel: "chrome" });
const summary = [];
for (const w of widths) {
  const ctx = await b.newContext({ deviceScaleFactor: 1, isMobile: w <= 820, hasTouch: w <= 820 });
  const p = await ctx.newPage();
  const a = await shot(p, V8 + hash, w);
  const c = await shot(p, APP + path, w);
  const all = [...a.rects, ...c.rects];
  paint(a.png, all); paint(c.png, all);
  const W = Math.min(a.png.width, c.png.width), H = Math.min(a.png.height, c.png.height);
  const crop = (s) => { const o = new PNG({ width: W, height: H }); PNG.bitblt(s, o, 0, 0, W, H, 0, 0); return o; };
  const A = crop(a.png), C = crop(c.png), D = new PNG({ width: W, height: H });
  const n = pixelmatch(A.data, C.data, D.data, W, H, { threshold: 0.1 });
  const ratio = n / (W * H);
  writeFileSync(join(out, `${w}-v8.png`), PNG.sync.write(A));
  writeFileSync(join(out, `${w}-app.png`), PNG.sync.write(C));
  writeFileSync(join(out, `${w}-diff.png`), PNG.sync.write(D));
  summary.push({ width: w, diffPct: +(ratio * 100).toFixed(3), pass: ratio <= GATE });
  console.log(`${view} ${w}px diff ${(ratio * 100).toFixed(3)}% ${ratio <= GATE ? "PASS" : "FAIL"}`);
  await ctx.close();
}
await b.close();
writeFileSync(join(out, "summary.json"), JSON.stringify({ view, gatePct: GATE * 100, at: new Date().toISOString(), results: summary }, null, 2));
