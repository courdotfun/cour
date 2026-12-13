// Production connect check (read-only, NO transactions): a fresh unfunded key, wallet starts on
// Ethereum (chainId 1) to prove the app asks to switch to 99901, then SIWE signature → session.
// Reads go to the Elysium RPC (ELYSIUM_RPC_URL). Also checks live data on a launched token page.
import { createRequire } from "node:module";
import { createPublicClient, http, hexToString, isHex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = (process.env.APP_URL || "https://cour.fun").replace(/\/$/, "");
const RPC = process.env.ELYSIUM_RPC_URL; if (!RPC) throw new Error("ELYSIUM_RPC_URL missing");
const TOKEN = process.env.TOKEN || "0xf1b3cb8ffd045de7943e7b0959b048a767b48802"; // GICOR
const pc = createPublicClient({ transport: http(RPC) });
let fails = 0;
const ok = (n, c, i) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i !== undefined ? " — " + JSON.stringify(i) : ""}`); };

async function run(b, opts, tag) {
  const me = privateKeyToAccount(generatePrivateKey());
  let chainId = "0x1"; const switches = [];
  const ctx = await b.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", (e) => errs.push(e.message.slice(0, 160)));
  p.on("console", (m) => { if (m.type() === "error") errs.push(m.text().slice(0, 160)); });
  await p.exposeFunction("__courWallet", async (method, params) => {
    try {
      switch (method) {
        case "eth_requestAccounts": case "eth_accounts": return [me.address.toLowerCase()];
        case "eth_chainId": return chainId;
        case "net_version": return String(parseInt(chainId, 16));
        case "wallet_switchEthereumChain": case "wallet_addEthereumChain": switches.push(params[0] && params[0].chainId); chainId = params[0].chainId; await p.evaluate((c) => window.__courEmit("chainChanged", c), chainId); return null;
        case "personal_sign": { const [m] = params; return me.signMessage({ message: isHex(m) ? hexToString(m) : m }); }
        case "eth_sendTransaction": return { __err: 1, code: 4001, message: "smoke test: transactions are refused" };
        default: return await pc.request({ method, params });
      }
    } catch (e) { return { __err: 1, code: e.code || -32603, message: String(e.message || e) }; }
  });
  await p.addInitScript(() => {
    const l = {};
    const provider = { isMetaMask: true, request: async ({ method, params }) => { const r = await window.__courWallet(method, params ?? []); if (r && r.__err) { const e = new Error(r.message); e.code = r.code; throw e; } return r; },
      on: (e, f) => (l[e] ||= []).push(f), removeListener: () => {} };
    window.__courEmit = (e, v) => (l[e] || []).forEach((f) => { try { f(v); } catch (x) {} });
    window.ethereum = provider;
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "t", name: "MetaMask", icon: "data:,", rdns: "io.metamask" }, provider }) }));
    window.addEventListener("eip6963:requestProvider", announce); announce();
  });
  await p.goto(APP + "/", { waitUntil: "load", timeout: 90000 });
  await p.waitForFunction(() => window.COURChain && window.__V8DATA__, null, { timeout: 40000 });
  for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {}); await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {});
  const d = await p.evaluate(() => ({ def: window.__V8DATA__.defaultChainId, rh: window.__V8DATA__.nets.robinhood && window.__V8DATA__.nets.robinhood.visible }));
  ok(`${tag} defaultChainId 99901, Robinhood hidden`, d.def === 99901 && !d.rh, d);
  // live trades panel has real rows
  const live = await p.evaluate(() => { const n = document.querySelector(".news-live"); const rows = document.querySelectorAll(".ll-list > *, #llList > *"); return { label: n && n.textContent.trim().slice(0, 30), rows: rows.length }; });
  ok(`${tag} live trades panel`, live.rows > 0, live);
  // connect
  await p.click("header .btn-connect", { timeout: 15000 });
  await p.click('#cwList .cw-opt[data-w="MetaMask"]', { timeout: 15000 });
  await p.waitForSelector("header .w-chip", { timeout: 30000 }).catch(() => {});
  let s = {}; for (let i = 0; i < 20; i++) { s = await p.evaluate(() => fetch("/api/auth/me").then((r) => r.json()).catch(() => ({}))); if (s.chains && s.chains.includes(99901)) break; await p.waitForTimeout(500); }
  ok(`${tag} connect + SIWE session on 99901`, !!(s.chains && s.chains.includes(99901)), { chains: s.chains });
  ok(`${tag} auto switch requested to 0x1863d`, switches.includes("0x1863d"), switches);
  // launched token page: price, mcap, trades, holders, chart
  await p.goto(`${APP}/token/${TOKEN}`, { waitUntil: "load", timeout: 90000 }); await p.waitForTimeout(9000);
  const t = await p.evaluate(() => {
    const el = document.querySelector("#token") || document.body; const txt = el.innerText;
    const cv = [...el.querySelectorAll("canvas")].filter((c) => c.width > 100 && c.height > 100).length;
    return { mcap: (txt.match(/(market cap|mcap)[^\n]*\n?[^\n]*/i) || [""])[0].replace(/\n/g, " ").slice(0, 60), usd: (txt.match(/\$[\d.,]+[KMB]?/g) || []).slice(0, 3), trades: /Recent trades|Trades/.test(txt) && /(\d+[smhd] ago|just now|ago)/i.test(txt), holders: (txt.match(/Holders?[^\n]*\n?[^\n]*/i) || [""])[0].replace(/\n/g, " ").slice(0, 60), canvases: cv };
  });
  ok(`${tag} token page price + mcap`, t.usd.length > 0 && !!t.mcap, { usd: t.usd, mcap: t.mcap });
  ok(`${tag} token page trades + holders`, t.trades && !!t.holders, { trades: t.trades, holders: t.holders });
  ok(`${tag} token page chart rendered`, t.canvases > 0, { canvases: t.canvases });
  ok(`${tag} no console errors`, errs.length === 0, errs.slice(0, 4));
  await ctx.close();
}
const cb = await chromium.launch({ channel: "chrome" });
await run(cb, { viewport: { width: 1440, height: 900 } }, "desktop"); await cb.close();
const wb = await webkit.launch();
await run(wb, { ...devices["iPhone 13"], locale: "id-ID" }, "mobile"); await wb.close();
console.log(fails ? `RESULT: ${fails} FAIL` : "RESULT: ALL PASS"); process.exit(fails ? 1 : 0);
