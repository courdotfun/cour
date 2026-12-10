// Render-smoke E2E: load every one of the 10 app views (incl. the two global modals) in a real
// browser and assert each renders its key element with ZERO console errors / page errors. This is
// a read-only app-level smoke — it does NOT exercise the on-chain buy/sell/launch/claim flows,
// which are proven at the contract level in test/fork/* (an injected-wallet anvil-fork E2E for the
// app is a separate harness; see docs/UI_PORT_PLAN.md). Usage: APP_URL=… node test/e2e.mjs
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire("C:/Users/Lenovo/cour/frontend/package.json");
const { chromium } = require("@playwright/test");

const APP = process.env.APP_URL || "http://127.0.0.1:3012";
const A = "0x0000000000000000000000000000000000000005";
const U = "0x0000000000000000000000000000000000001337";
const VIEWS = [
  { key: "home", path: "/", sel: "#home, .grid, .market" },
  { key: "token", path: `/token/${A}`, sel: "#token .tk-grid" },
  { key: "create", path: "/create", sel: "#create, .ct-wrap, form" },
  { key: "profile", path: "/profile", sel: "#profile" },
  { key: "user", path: `/u/${U}`, sel: "#profile, #user" },
  { key: "pools", path: "/pools", sel: "#pools .pl-head" },
  { key: "collection", path: "/collection", sel: "#collection" },
  { key: "stock", path: "/stock/NVDA", sel: "#token.tk-stock, #token.tk-stock .tk-grid, .tk-stock" },
  { key: "wallet", path: "/", sel: "#wModal.show, .modal-back.show", ev: "window.dispatchEvent(new CustomEvent('cour:wallet',{detail:'receive'}))" },
  { key: "scan", path: "/", sel: "#scanModal.show, .modal-back.show", ev: "window.dispatchEvent(new CustomEvent('cour:scan'))" },
];

function resolveChrome() {
  const def = chromium.executablePath();
  if (existsSync(def)) return def;
  const base = join(process.env.LOCALAPPDATA, "ms-playwright");
  const b = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, c) => Number(c.split("-")[1]) - Number(a.split("-")[1]))[0];
  return join(base, b, "chrome-win64", "chrome.exe");
}

(async () => {
  const browser = await chromium.launch({ executablePath: resolveChrome() });
  const results = [];
  for (const v of VIEWS) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
    await ctx.addInitScript(() => { try { localStorage.setItem("cour-risk-ok-v2", "1"); } catch {} });
    const page = await ctx.newPage();
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 140)); });
    page.on("pageerror", (e) => errors.push("pageerror: " + String(e.message).slice(0, 140)));
    let rendered = false, note = "";
    try {
      await page.goto(APP + v.path, { waitUntil: "load", timeout: 30000 });
      await page.waitForTimeout(700);
      if (v.ev) { await page.evaluate(v.ev).catch(() => {}); await page.waitForTimeout(500); }
      rendered = await page.$(v.sel).then((h) => !!h).catch(() => false);
    } catch (e) { note = String(e.message).slice(0, 80); }
    // Ignore benign network-fetch errors in the fixture (no DB/indexer): only JS/runtime errors count.
    const jsErrors = errors.filter((e) => !/Failed to load resource|net::ERR|status of 4|status of 5|favicon/.test(e));
    results.push({ key: v.key, rendered, jsErrors, note });
    await ctx.close();
  }
  await browser.close();

  let ok = true;
  for (const r of results) {
    const bad = !r.rendered || r.jsErrors.length > 0 || r.note;
    if (bad) ok = false;
    console.log(`${bad ? "FAIL" : "ok  "} ${r.key.padEnd(11)} rendered=${r.rendered} jsErrors=${r.jsErrors.length}${r.note ? " note=" + r.note : ""}${r.jsErrors.length ? "\n      " + r.jsErrors.join("\n      ") : ""}`);
  }
  console.log(ok ? "\nE2E RENDER SMOKE PASSED — all 10 views render with no JS/runtime console errors." : "\nE2E RENDER SMOKE FAILED.");
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error("e2e error:", e.message); process.exit(1); });
