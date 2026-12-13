// Read-only production watcher: keeps cour.fun open (Home Live trades + one token page), and for every
// NEW trade row prints how long after its block it appeared — no refresh, no wallet, no transactions.
// Block time comes from the chain (ELYSIUM_RPC_URL); timestamps are whole seconds, so each number can be
// up to ~1 s too high. Runs WATCH_MIN minutes (default 20).
//   ELYSIUM_RPC_URL=… TOKEN=0x… node test/e2e-wallet/prod-latency-watch.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = (process.env.APP_URL || "https://cour.fun").replace(/\/$/, "");
const TOKEN = (process.env.TOKEN || "0xe8f0ef36eec2955af58c2d46b14f9b961f0660de").toLowerCase();
const RPC = process.env.ELYSIUM_RPC_URL; if (!RPC) throw new Error("ELYSIUM_RPC_URL missing");
const MIN = Number(process.env.WATCH_MIN || 20);
const call = (m, p) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }) }).then((r) => r.json()).then((j) => j.result);
const seen = new Set(), rows = [];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function report(where, tx, shownAt) {
  const key = where + tx; if (seen.has(key)) return; seen.add(key);
  const rc = await call("eth_getTransactionReceipt", [tx]); if (!rc) return log(where, tx, "no receipt yet");
  const blk = await call("eth_getBlockByNumber", [rc.blockNumber, false]);
  const ms = shownAt - parseInt(blk.timestamp, 16) * 1000;
  rows.push({ where, ms });
  log(`NEW ${where} tx ${tx.slice(0, 12)} block ${parseInt(rc.blockNumber, 16)} → on screen ${(ms / 1000).toFixed(2)} s after its block (≤ ~1 s rounding)${ms < 2000 ? "  < 2 s ✅" : "  ≥ 2 s ⚠️"}`);
}

const b = await chromium.launch({ channel: "chrome" });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
const errs = [];
async function open(path, where, selector) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errs.push(where + " pageerror: " + e.message.slice(0, 160)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(where + ": " + m.text().slice(0, 160)); });
  await p.exposeFunction("__seenTx", (tx, at) => report(where, tx, at).catch((e) => log("report error", e.message)));
  await p.goto(APP + path, { waitUntil: "domcontentloaded", timeout: 90000 });
  await p.waitForTimeout(8000);
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {}); await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {});
  // existing rows are history; only rows added from now on count
  await p.evaluate((sel) => {
    const txOf = (el) => { const a = [...el.querySelectorAll("a")].map((x) => x.href).find((h) => /\/tx\/0x[0-9a-f]{64}/i.test(h)); return a ? a.match(/0x[0-9a-f]{64}/i)[0].toLowerCase() : null; };
    const known = new Set([...document.querySelectorAll(sel)].map(txOf).filter(Boolean));
    new MutationObserver(() => { const at = Date.now(); document.querySelectorAll(sel).forEach((el) => { const tx = txOf(el); if (tx && !known.has(tx)) { known.add(tx); window.__seenTx(tx, at); } }); })
      .observe(document.body, { subtree: true, childList: true });
  }, selector);
  log("watching", where, APP + path);
  return p;
}
await open("/", "LiveTrades", ".news-card");
await open(`/token/${TOKEN}`, "TokenPage", "#tkTradeList > *");
await new Promise((r) => setTimeout(r, MIN * 60_000));
const ok = rows.filter((r) => r.ms < 2000).length;
log(`SUMMARY: ${rows.length} new trade rows, ${ok} under 2 s; console errors: ${errs.length}`, errs.slice(0, 3));
await b.close();
