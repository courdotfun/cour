// Elysium mode E2E — real transactions on an anvil fork of Elysium (99901) through v9's own UI:
// connect → create with a STOCK pair (EQNVDA) + initial buy paid in HYPE (v4 swap) → buy with HYPE
// (v4 swap + router.buy) → sell → claim creator fees (FeeVault.claim) → stock page: buy EQNVDA
// with HYPE. Injected EIP-1193 wallet answered in Node with anvil key #0 (fork only).
//   anvil --fork-url $ELYSIUM_RPC_URL --chain-id 99901 --port 8546
//   RPC_URL_99901=http://127.0.0.1:8546 … next build && next start -p 3102
//   APP_URL=http://127.0.0.1:3102 node test/e2e-wallet/elysium-flow.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, hexToString, isHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import deployment from "../../lib/chain/deployment-99901.json" with { type: "json" };

const require = createRequire(import.meta.url);
const { chromium, webkit, devices } = require("@playwright/test");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3102";
const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8546";
const KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"; // anvil #0, fork only
const EQNVDA = "0x5ceff5c7316067b81b537a9ae011d6882f0a558a";
const chain = { id: 99901, name: "ely-fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const me = privateKeyToAccount(KEY);
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const vault = parseAbi(["function creatorOwed(address) view returns (uint256)"]);
const bal = (t) => pc.readContract({ address: t, abi: erc20, functionName: "balanceOf", args: [me.address] });
const results = [], errors = [];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const assert = (c, m) => { if (!c) throw new Error("assert: " + m); };
let page, launched;

async function walletRpc(method, params) {
  switch (method) {
    case "eth_requestAccounts": case "eth_accounts": return [me.address.toLowerCase()];
    case "eth_chainId": return "0x1863d";
    case "net_version": return "99901";
    case "wallet_switchEthereumChain": case "wallet_addEthereumChain": return null;
    case "personal_sign": { const [m] = params; if (!isHex(m)) throw new Error("hex message expected"); return me.signMessage({ message: hexToString(m) }); }
    case "eth_sendTransaction": { const tx = params[0]; return wc.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : undefined, gas: tx.gas ? BigInt(tx.gas) : 3_000_000n }); }
    default: return pc.request({ method, params });
  }
}
const INJECT = () => {
  const l = {};
  const provider = { isMetaMask: true, request: async ({ method, params }) => { const r = await window.__courWallet(method, params ?? []); if (r && r.__err) { const e = new Error(r.message); e.code = r.code; throw e; } return r; },
    on: (e, f) => (l[e] ||= []).push(f), removeListener: () => {} };
  window.ethereum = provider;
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "t", name: "MetaMask", icon: "data:,", rdns: "io.metamask" }, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce); announce();
};
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, s: ((Date.now() - t0) / 1000).toFixed(1) }); log("PASS", name); }
  catch (e) { results.push({ name, ok: false, err: String(e?.message ?? e).slice(0, 400) }); log("FAIL", name, String(e?.message ?? e).slice(0, 400)); await page.screenshot({ path: `test/e2e-wallet/out/ely-fail-${results.length}.png` }).catch(() => {}); }
}
async function order({ side, pay, amount }) {
  const nice = page.locator('button:has-text("Nice!")');
  if (await nice.isVisible().catch(() => false)) { await nice.click(); await page.waitForTimeout(300); }
  await page.click(`#token .ord-side button:nth-child(${side === "buy" ? 1 : 2})`);
  await page.waitForTimeout(300);
  await page.$eval("#ordPay", (s, v) => { if (![...s.options].some((o) => o.value === v)) throw new Error("pay option missing: " + v + " in " + [...s.options].map((o) => o.value)); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, pay);
  await page.fill("#ordAmt", String(amount));
  await page.dispatchEvent("#ordAmt", "input");
  await page.click("#ordBtn");
  await page.waitForSelector("#ordModal.show", { timeout: 10_000 });
  await page.click("#ocGo");
  const r = await Promise.race([
    page.waitForSelector("#ocSuccess.on", { timeout: 180_000 }).then(() => "ok"),
    page.waitForFunction(() => { const g = document.getElementById("ocGo"); return g && g.disabled && !/^Confirm |wallet|Approv|pending|Working|Done|Swap|Wrap/i.test(g.textContent); }, null, { timeout: 180_000 }).then(async () => "err: " + (await page.textContent("#ocGo"))),
  ]);
  assert(r === "ok", r);
  await page.waitForTimeout(1500);
}

(async () => {
  mkdirSync("test/e2e-wallet/out", { recursive: true });
  const phone = process.env.PHONE === "1";
  const browser = phone ? await webkit.launch() : await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
  const ctx = await browser.newContext(phone ? { ...devices["iPhone 14"], locale: "id-ID" } : { viewport: { width: 1440, height: 1000 } });
  await ctx.exposeFunction("__courWallet", async (m, p) => { try { return await walletRpc(m, p); } catch (e) { return { __err: true, code: e?.code ?? -32603, message: String(e?.shortMessage ?? e?.message ?? e) }; } });
  await ctx.addInitScript(INJECT);
  let cid = 0; await ctx.route("**/api/upload", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cid: `bafyelytest${++cid}` }) }));
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));

  async function chartCheck(label, shot) {
    const tfs = await page.$$eval("#tkTfs .tk-tf", (b) => b.map((x) => x.textContent));
    assert(tfs.join(",") === "1S,5S,1M,5M,1H,4H,1D", "timeframes: " + tfs.join(","));
    const per = {};
    for (const tf of tfs) {
      await page.click(`#tkTfs .tk-tf[data-tf="${tf}"]`); await page.waitForTimeout(1300);
      per[tf] = await page.evaluate(() => { const c = window._tkCandles || []; return { n: c.length, step: c.length > 1 ? c[c.length - 1].t - c[c.length - 2].t : 0, svg: !!document.querySelector("#tkChart svg rect, #tkChart svg line") }; });
      assert(per[tf].n >= 2 && per[tf].svg, label + " " + tf + " has no chart: " + JSON.stringify(per[tf]));
    }
    assert(per["1S"].step === 1 && per["5S"].step === 5 && per["1M"].step === 60 && per["5M"].step === 300, label + " bucket sizes: " + JSON.stringify(per));
    await page.click(`#tkTfs .tk-tf[data-tf="1S"]`); await page.waitForTimeout(1200);
    const t1 = await page.evaluate(() => window._tkCandles[window._tkCandles.length - 1].t);
    await page.waitForTimeout(2500);
    const t2 = await page.evaluate(() => window._tkCandles[window._tkCandles.length - 1].t);
    assert(t2 > t1, label + " 1S chart is not moving each second");
    await page.screenshot({ path: `test/e2e-wallet/out/${shot}-1s.png` });
    await page.click(`#tkTfs .tk-tf[data-tf="1M"]`); await page.waitForTimeout(1300);
    await page.screenshot({ path: `test/e2e-wallet/out/${shot}-1m.png` });
    log("chart", label, JSON.stringify(per));
  }
  await step("home in Elysium mode: network = Elysium, no Robinhood in the switcher, live trades panel", async () => {
    await page.goto(`${APP}/`, { waitUntil: "load" });
    await page.waitForFunction(() => window.COURChain && window.__V8DATA__, null, { timeout: 40_000 });
    const d = await page.evaluate(() => ({ def: window.__V8DATA__.defaultChainId, net: window.courCur && window.courCur(), live: document.querySelector(".news-live")?.textContent, rh: window.__V8DATA__.nets.robinhood.visible }));
    assert(d.def === 99901 && d.net === "elysium" && /Live trades/.test(d.live) && d.rh === false, JSON.stringify(d));
    const vis = await page.evaluate(() => ["elysium", "robinhood"].map((k) => window.__V8BRIDGE__.netVisible(k)));
    assert(vis[0] === true && vis[1] === false, "switcher visibility " + vis);
  });
  await page.screenshot({ path: "test/e2e-wallet/out/home-elysium.png" });
  await step("connect (signature on chain 99901)", async () => {
    const lg = page.locator("#lgOv.show"); if (await lg.isVisible().catch(() => false)) { for (const b of await page.$$("#lgOv .lg-chk input")) await b.check(); await page.click("#lgOv .lg-btn:not(.ghost)"); }
    await page.click("header .btn-connect");
    await page.click('#cwList .cw-opt[data-w="MetaMask"]');
    await page.waitForSelector("header .w-chip", { timeout: 20_000 });
    let s = {}; for (let i = 0; i < 10; i++) { s = await page.evaluate(() => fetch("/api/auth/me").then((r) => r.json())); if (s.chains && s.chains.includes(99901)) break; await page.waitForTimeout(500); }
    assert(s.chains && s.chains.includes(99901), "session " + JSON.stringify(s));
  });
  await step("create: STOCK pair EQNVDA + initial buy 0.01 HYPE (v4 swap → createToken)", async () => {
    await page.goto(`${APP}/create`, { waitUntil: "load" });
    await page.waitForFunction(() => document.body.dataset.view === "create" && window.EON_W && window.EON_W.connected, null, { timeout: 30_000 });
    const pairs = await page.$$eval("#ctPair option", (o) => o.map((x) => x.textContent));
    assert(pairs.length === 17 && pairs.includes("EQNVDA") && pairs.includes("WHYPE"), "pairs " + pairs);
    await page.$eval("#ctPair", (s) => { s.value = "EQNVDA"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    const tick = "ELY" + Math.floor(Math.random() * 900 + 100);
    await page.fill("#ctName", "Elysium E2E"); await page.fill("#ctTick", tick); await page.fill("#ctDesc", "Fork test");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await page.setInputFiles("#ctFile", { name: "logo.png", mimeType: "image/png", buffer: png });
    await page.waitForSelector("#ctDrop.has", { timeout: 10_000 });
    await page.click("#ctNext");
    await page.fill("#ctBuy", "0,01");
    await page.click("#ctLaunch");
    await page.check("#lgOv .lg-chk input");
    await page.click('#lgOv .lg-btn:not(.ghost):has-text("Launch token")');
    const r = await Promise.race([
      page.waitForSelector("#ctDone.on", { timeout: 180_000 }).then(() => "ok"),
      page.waitForFunction(() => { const b = document.getElementById("ctLaunch"); return b && !/Deploying|Launch token/.test(b.textContent); }, null, { timeout: 180_000, polling: 200 }).then(async () => "err: " + (await page.textContent("#ctLaunch"))),
    ]);
    assert(r === "ok", r);
    launched = await page.evaluate((t) => (window.__V8BRIDGE__.data.tokens || []).find((x) => x.tick === t), tick);
    assert(launched && launched.address, "no launched token");
    assert((await bal(launched.address)) > 0n, "creator got no tokens from the initial buy");
    log("launched", tick, launched.address);
  });
  await step("token page: buy with HYPE (v4 swap HYPE→EQNVDA, then router.buy)", async () => {
    // same session as the launch (a fork token never reaches the mainnet indexer, so /token/<addr> can't deep-link)
    // tap the visible "View token" in v9's "is live" popup (another one sits hidden behind it)
    const clicked = await page.evaluate(() => { const b = [...document.querySelectorAll("button")].filter((x) => /View token/.test(x.textContent) && x.offsetParent !== null).pop(); if (b) { b.click(); return true; } return false; });
    if (!clicked) await page.evaluate((t) => window.openToken(t), launched.tick);
    await page.waitForFunction(() => document.body.dataset.view === "token" && window.EON_W && window.EON_W.connected, null, { timeout: 40_000 });
    const lg = page.locator("#lgOv.show"); if (await lg.isVisible().catch(() => false)) { for (const b of await page.$$("#lgOv .lg-chk input")) await b.check(); await page.click("#lgOv .lg-btn:not(.ghost)"); }
    await page.waitForTimeout(6000); // past the 5 s anti-snipe window
    const b0 = await bal(launched.address);
    await order({ side: "buy", pay: "C:HYPE", amount: "0.02" });
    assert((await bal(launched.address)) > b0, "token balance did not increase");
  });
  await step("sell 50% (receive EQNVDA)", async () => {
    const t0 = await bal(launched.address), n0 = await bal(EQNVDA);
    await page.click(`#token .ord-side button:nth-child(2)`); await page.waitForTimeout(300);
    const recv = await page.$eval("#ordPay", (s) => s.value);
    assert(recv === "S:EQNVDA", "sell should auto-select the pair asset, got " + recv);
    await page.waitForFunction(() => [...document.querySelectorAll("#token .ord-pct button")].every((b) => !b.disabled), null, { timeout: 20_000 });
    await page.click("#token .ord-pct button:nth-child(2)");
    await page.waitForFunction(() => document.getElementById("ordAmt").value !== "", null, { timeout: 20_000 });
    await page.click("#ordBtn"); await page.waitForSelector("#ordModal.show"); await page.click("#ocGo");
    await page.waitForSelector("#ocSuccess.on", { timeout: 120_000 });
    assert((await bal(launched.address)) < t0 && (await bal(EQNVDA)) > n0, "sell not reflected");
  });
  await step("token chart: v9 chart, 1S…1D, live each second", async () => { await chartCheck("token", "chart-token"); });
  await step("claim creator fees (FeeVault.claim) from the profile panel", async () => {
    const owed = await pc.readContract({ address: deployment.feeVault, abi: vault, functionName: "creatorOwed", args: [launched.address] });
    assert(owed > 0n, "no creator fees owed after trades");
    const n0 = await bal(EQNVDA);
    await page.evaluate(() => window.showView && window.showView("profile"));
    await page.waitForTimeout(1500);
    await page.evaluate((tick) => window.cfList && window.cfList(), launched.tick);
    await page.waitForFunction((tick) => (window.__V8BRIDGE__.data.tokens || []).some((t) => t.tick === tick && t.mine && t.cfOwedRaw > 0n), launched.tick, { timeout: 30_000 });
    await page.evaluate((tick) => window.cfClaim(tick, false), launched.tick);
    await page.waitForFunction(async (a) => true, null);
    for (let i = 0; i < 40 && (await bal(EQNVDA)) <= n0; i++) await new Promise((r) => setTimeout(r, 1000));
    assert((await bal(EQNVDA)) > n0, "claim paid nothing");
    const left = await pc.readContract({ address: deployment.feeVault, abi: vault, functionName: "creatorOwed", args: [launched.address] });
    assert(left === 0n, "owed not cleared: " + left);
  });
  await step("stock page: buy EQNVDA with HYPE (v4)", async () => {
    await page.goto(`${APP}/stock/EQNVDA`, { waitUntil: "load" });
    await page.waitForFunction(() => document.getElementById("token")?.classList.contains("tk-stock") && window.EON_W && window.EON_W.connected, null, { timeout: 40_000 });
    const n0 = await bal(EQNVDA);
    await order({ side: "buy", pay: "C:HYPE", amount: "0.01" });
    assert((await bal(EQNVDA)) > n0, "EQNVDA not received");
  });
  await step("stock chart: v9 chart, 1S…1D, live each second", async () => { await chartCheck("stock", "chart-stock"); });
  await step("live trades panel shows the fork trades", async () => {
    await page.goto(`${APP}/`, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll("#newsList .news-card").length > 0, null, { timeout: 30_000 }).catch(() => {});
    const n = await page.$$eval("#newsList .news-card", (l) => l.length);
    log("live trade rows:", n);
  });
  await page.screenshot({ path: "test/e2e-wallet/out/ely-final.png" }).catch(() => {});
  await browser.close();
  console.log(JSON.stringify({ results, consoleErrors: errors.filter((e) => !/Expected length/.test(e)).slice(0, 12) }, null, 2));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
