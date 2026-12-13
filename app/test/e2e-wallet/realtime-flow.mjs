// Realtime + optimistic E2E on an anvil fork of Elysium (99901). The app reads the PRODUCTION
// indexer, which never sees fork trades — the hardest case for the indexer↔RPC merge: our trades
// must appear from the receipt at once and STAY (row, price, market cap, holders) through every
// indexer reconcile, with no duplicate rows. Fresh unfunded-on-mainnet key, funded on the fork only.
//   anvil --fork-url $ELYSIUM_RPC_URL --chain-id 99901 --port 8546
//   RPC_URL_99901=http://127.0.0.1:8546 INDEXER_URL=<elysium indexer> COUR_LOCAL_HTTP=1 next build && next start -p 3102
//   APP_URL=http://127.0.0.1:3102 node test/e2e-wallet/realtime-flow.mjs
import { createRequire } from "node:module";
import { createPublicClient, createWalletClient, http, hexToString, isHex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3102";
const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8546";
const TOKEN = (process.env.TOKEN ?? "0xf1b3cb8ffd045de7943e7b0959b048a767b48802").toLowerCase(); // GICOR (KNTQ pair)
const chain = { id: 99901, name: "ely-fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const me = privateKeyToAccount(generatePrivateKey());
await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "anvil_setBalance", params: [me.address, "0x" + (100n * 10n ** 18n).toString(16)] }) });
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });
const hashes = [];
let fails = 0, page;
const ok = (n, c, i) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i !== undefined ? " — " + JSON.stringify(i) : ""}`); };
async function walletRpc(method, params) {
  switch (method) {
    case "eth_requestAccounts": case "eth_accounts": return [me.address.toLowerCase()];
    case "eth_chainId": return "0x1863d";
    case "net_version": return "99901";
    case "wallet_switchEthereumChain": case "wallet_addEthereumChain": return null;
    case "personal_sign": { const [m] = params; return me.signMessage({ message: isHex(m) ? hexToString(m) : m }); }
    case "eth_sendTransaction": { const tx = params[0]; const h = await wc.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : undefined, gas: tx.gas ? BigInt(tx.gas) : 3_000_000n }); hashes.push(h); return h; }
    default: return pc.request({ method, params });
  }
}
const INJECT = () => {
  const l = {};
  const provider = { isMetaMask: true, request: async ({ method, params }) => { const r = await window.__courWallet(method, params ?? []); if (r && r.__err) { const e = new Error(r.message); e.code = r.code; throw e; } return r; }, on: (e, f) => (l[e] ||= []).push(f), removeListener: () => {} };
  window.ethereum = provider;
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "t", name: "MetaMask", icon: "data:,", rdns: "io.metamask" }, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce); announce();
};
async function dismiss() {
  for (let i = 0; i < 3; i++) {
    const c = await page.evaluate(() => { const b = [...document.querySelectorAll("button")].filter((x) => /^(Close|Nice!)$/.test(x.textContent.trim()) && x.offsetParent !== null); if (b[0]) { b[0].click(); return true; } return false; });
    if (!c) break; await page.waitForTimeout(250);
  }
}
async function confirmOrder() {
  await page.click("#ordBtn"); await page.waitForSelector("#ordModal.show", { timeout: 10000 }).catch(async (e) => { await page.screenshot({ path: "test/e2e-wallet/out/rt-fail.png" }); console.log("ordBtn:", await page.evaluate(() => { const b = document.getElementById("ordBtn"); const el = document.getElementById("ordAmt"); return b && { text: b.textContent, amt: el.value, last: el.__courLast, exact: el.__courExact && { value: el.__courExact.value, raw: String(el.__courExact.raw), payKey: el.__courExact.payKey }, sellTxt: (document.querySelector("#token .ord-est, #ordEst, .ord-sum") || {}).textContent }; })); throw e; }); await page.click("#ocGo");
  const r = await Promise.race([
    page.waitForSelector("#ocSuccess.on", { timeout: 240000 }).then(() => "ok"),
    page.waitForSelector("#courOrdErr:not([style*='none'])", { timeout: 240000 }).then(async () => "err: " + (await page.textContent("#courOrdErr"))),
  ]);
  if (r !== "ok") throw new Error(r);
  return Date.now();
}
const state = (hs) => page.evaluate((hs) => {
  hs = [].concat(hs);
  const rows = [...document.querySelectorAll("#tkTradeList > *")];
  const mine = rows.filter((r) => [...r.querySelectorAll("a")].some((a) => hs.some((h) => (a.href || "").toLowerCase().includes(h))));
  const stat = (lab) => { const s = [...document.querySelectorAll("#tkStats .tk-stat")].find((e) => e.querySelector(".tk-stat-l")?.textContent === lab); return s ? s.querySelector(".tk-stat-v").textContent : null; };
  const lat = (window.__courLatency || []).filter((x) => hs.includes(String(x.tx).toLowerCase()));
  return { rows: rows.length, mineRows: mine.length, holders: stat("Holders"), mcap: stat("Market cap"), price: document.getElementById("tkPrice")?.textContent, via: lat.map((x) => x.via), rcpt: (window.__rcpt || []).filter((h) => hs.includes(h)).length };
}, [].concat(hs).map((x) => x.toLowerCase()));

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.exposeFunction("__courWallet", async (m, p) => { try { return await walletRpc(m, p); } catch (e) { return { __err: true, code: e?.code ?? -32603, message: String(e?.shortMessage ?? e?.message ?? e) }; } });
await ctx.addInitScript(INJECT);
await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push("pageerror: " + e.message.slice(0, 200) + " @ " + String(e.stack || "").split("\n").slice(1, 3).join(" | ").slice(0, 300)));
page.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 200)); });
await page.goto(`${APP}/token/${TOKEN}`, { waitUntil: "load", timeout: 90000 });
await page.waitForTimeout(6000);
for (const c of await page.$$("#lgOv .lg-chk input")) await c.check().catch(() => {}); await page.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {});
await dismiss();
await page.click("header .btn-connect"); await page.click('#cwList .cw-opt[data-w="MetaMask"]');
await page.waitForSelector("header .w-chip", { timeout: 30000 });
await page.waitForTimeout(2000); await dismiss();
await page.evaluate(() => { window.__rcpt = []; window.__V8BRIDGE__.onReceiptLogs((logs) => { logs.forEach((l) => { const h = String(l.transactionHash).toLowerCase(); if (!window.__rcpt.includes(h)) window.__rcpt.push(h); }); }); });
const s0 = await state("0x00");
console.log("before", JSON.stringify(s0));
// chart: candles only where there are trades → after our buy the chart gets a candle in the CURRENT 5M bucket
await page.evaluate(() => window.tkSetTf && window.tkSetTf("5M")); await page.waitForTimeout(1500);
const chartOf = () => page.evaluate(() => { const a = window._tkCandles || [], l = a[a.length - 1] || {}, cur = Math.floor(Date.now() / 300000) * 300; const v = window.courLwc && window.courLwc.view(); return { n: a.length, lastT: l.t, cur, lastC: l.c, bars: v ? v.bars : null }; });
const ch0 = await chartOf();

// ---- BUY 0.01 HYPE: optimistic row from the receipt
await page.click("#token .ord-side button:nth-child(1)"); await page.waitForTimeout(300);
await page.$eval("#ordPay", (s) => { s.value = "C:HYPE"; s.dispatchEvent(new Event("change", { bubbles: true })); });
await page.fill("#ordAmt", "0.01"); await page.dispatchEvent("#ordAmt", "input");
const nB = hashes.length; const tBuy = await confirmOrder();
const hBuy = hashes.slice(nB);
let s1; for (let i = 0; i < 20; i++) { s1 = await state(hBuy); if (s1.mineRows) break; await page.waitForTimeout(250); }
console.log("after buy", JSON.stringify({ ...s1, shownAfterSuccessMs: Date.now() - tBuy }));
ok("buy row on screen", s1.mineRows === 1, s1);
let ch1; for (let i = 0; i < 12; i++) { ch1 = await chartOf(); if (ch1.lastT === ch1.cur) break; await page.waitForTimeout(500); }
ok("chart: the buy drew a candle in the current 5M bucket (chart only moves on trades), also on the TradingView chart", ch1.lastT === ch1.cur && ch1.bars === ch1.n && ch1.bars > ch0.bars, { before: ch0, after: ch1 });
let s1r; for (let i = 0; i < 20; i++) { s1r = await state(hBuy); if (s1r.rcpt) break; await page.waitForTimeout(250); }
ok("own tx receipt read right after success (optimistic path)", s1r.rcpt >= 1, { rcpt: s1r.rcpt, drawnVia: s1.via });
let s1h; for (let i = 0; i < 20; i++) { s1h = await state(hBuy); if (s1h.holders !== s0.holders) break; await page.waitForTimeout(300); }
ok("holders +1 in realtime", Number(String(s1h.holders).replace(/\D/g, "")) === Number(String(s0.holders).replace(/\D/g, "")) + 1, { before: s0.holders, after: s1h.holders });
ok("market cap moved with the price", s1h.mcap !== s0.mcap || s1h.price !== s0.price, { mcap: [s0.mcap, s1h.mcap], price: [s0.price, s1h.price] });

// ---- through every indexer reconcile (3/9/20/45 s): stays, no duplicate, holders kept
await page.waitForTimeout(50000);
const s2 = await state(hBuy);
console.log("after 50 s (reconciles done)", JSON.stringify(s2));
ok("buy row kept through indexer reconciles, exactly once", s2.mineRows === 1, s2.mineRows);
ok("holders kept through reconciles", s2.holders === s1h.holders, { s1: s1h.holders, s2: s2.holders });
ok("drawn exactly once (poll + receipt deduped)", s2.via.length === 1, s2.via);

// ---- SELL 100%: holders back
await dismiss();
await page.click("#token .ord-side button:nth-child(2)"); await page.waitForTimeout(400);
await page.waitForFunction(() => [...document.querySelectorAll("#token .ord-pct button")].every((b) => !b.disabled), null, { timeout: 20000 });
await page.click("#token .ord-pct button:nth-child(4)");
await page.waitForFunction(() => document.getElementById("ordAmt").value !== "", null, { timeout: 20000 });
// like a user: wait until the button offers the sell (Max adjusts the receive amount if v9 says "Not enough")
await page.waitForFunction(() => !/^Not enough/.test(document.getElementById("ordBtn").textContent), null, { timeout: 8000 }).catch(() => {});
const nS = hashes.length; await confirmOrder();
const hSell = hashes.slice(nS);
let s3; for (let i = 0; i < 30; i++) { s3 = await state(hSell); if (s3.mineRows && s3.holders === s0.holders) break; await page.waitForTimeout(300); }
console.log("after sell", JSON.stringify(s3));
ok("sell row on screen, once", s3.mineRows === 1 && s3.via.length === 1, s3);
ok("holders back to the start after selling everything", s3.holders === s0.holders, { start: s0.holders, now: s3.holders });

// ---- Home Live trades: our two trades, once each
await page.goto(`${APP}/`, { waitUntil: "load" }); await page.waitForTimeout(9000);
const live = await page.evaluate((groups) => groups.map((hs) => [...document.querySelectorAll(".news-card a")].filter((a) => hs.some((h) => (a.href || "").toLowerCase().includes(h))).length), [hBuy.map((x) => x.toLowerCase()), hSell.map((x) => x.toLowerCase())]);
ok("Live trades shows each of our trades exactly once", live[0] === 1 && live[1] === 1, live);
ok("no console errors", errs.length === 0, errs.slice(0, 5));
await browser.close();
console.log(fails ? `RESULT: ${fails} FAIL` : "RESULT: ALL PASS"); process.exit(fails ? 1 : 0);
