// v8 port — real transactions through v8's own UI on an anvil fork of Robinhood Chain (4663).
// Same harness as wallet-flow.mjs (docs/E2E_WALLET.md): injected EIP-1193 wallet answered in
// Node (anvil dev key), everything else forwarded to the fork.
//   anvil --fork-url $RH_RPC --chain-id 4663 --port 8545 ; node test/e2e-wallet/setup-fork.mjs
//   bash test/e2e-wallet/serve-fork.sh build && bash test/e2e-wallet/serve-fork.sh start
//   APP_URL=http://127.0.0.1:3101 node test/e2e-wallet/v8-trade.mjs
// Flow: v8 connect modal (MetaMask) → buy with ETH → buy with NVDA (approve) → sell → balances.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, hexToString, isHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import deployment from "../../lib/chain/deployment.json" with { type: "json" };
import { TEST_KEY } from "./testKey.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3101";
const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const CSMOKE = "0x9662f473d5810aa832ed4282bcb0b0f3348fa7bc";
const chain = { id: 4663, name: "rh-fork", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const me = privateKeyToAccount(TEST_KEY);
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const bal = (t) => pc.readContract({ address: t, abi: erc20, functionName: "balanceOf", args: [me.address] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [], errors = [], signed = [];
let rejectNextSign = false;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const assert = (c, m) => { if (!c) throw new Error("assert: " + m); };
let page;

async function walletRpc(method, params) {
  switch (method) {
    // like Bitget / Trust on iOS: accounts come back LOWERCASE (the SIWE bug of 2026-12-11)
    case "eth_requestAccounts": case "eth_accounts": return [me.address.toLowerCase()];
    case "eth_chainId": return "0x1237";
    case "net_version": return "4663";
    case "wallet_switchEthereumChain": case "wallet_addEthereumChain": return null;
    case "personal_sign": {
      const [m, a] = params;
      if (rejectNextSign) { rejectNextSign = false; return { __err: true, code: 4001, message: "User rejected the request." }; }
      if (!isHex(m)) throw new Error("e2e wallet expects a 0x-hex UTF-8 message"); // what we send now
      if (String(a).toLowerCase() !== me.address.toLowerCase()) throw new Error("personal_sign param order must be [message, address]");
      const txt = hexToString(m); signed.push(txt); return me.signMessage({ message: txt });
    }
    case "eth_sendTransaction": { const tx = params[0]; return wc.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : undefined, gas: tx.gas ? BigInt(tx.gas) : undefined }); }
    default: return pc.request({ method, params });
  }
}
const INJECT = () => {
  const l = {};
  const provider = { isMetaMask: true, request: async ({ method, params }) => { const r = await window.__courWallet(method, params ?? []); if (r && r.__err) { const e = new Error(r.message); e.code = r.code; throw e; } return r; },
    on: (e, f) => (l[e] ||= []).push(f), removeListener: (e, f) => { l[e] = (l[e] || []).filter((x) => x !== f); } };
  window.ethereum = provider;
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "t", name: "MetaMask", icon: "data:,", rdns: "io.metamask" }, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce); announce();
};

async function step(name, fn) {
  // ONLY_LAUNCH=1: open + connect + launch only (fast loop while debugging the create wizard)
  if (process.env.ONLY_LAUNCH && !/^(open token|connect|launch)/.test(name)) return;
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, s: ((Date.now() - t0) / 1000).toFixed(1) }); log("PASS", name); }
  catch (e) { results.push({ name, ok: false, err: String(e?.message ?? e).slice(0, 300) }); log("FAIL", name, String(e?.message ?? e).slice(0, 300)); await page.screenshot({ path: `test/e2e-wallet/out/v8-fail-${results.length}.png` }).catch(() => {}); throw e; }
}

async function order({ side, pay, amount }) {
  // v8 celebrates Oink tier changes with a modal (real balance) — dismiss it like a user would
  const nice = page.locator('button:has-text("Nice!")');
  if (await nice.isVisible().catch(() => false)) { await nice.click(); await page.waitForTimeout(400); }
  await page.click(`#token .ord-side button:nth-child(${side === "buy" ? 1 : 2})`);
  await page.waitForTimeout(300);
  // v8 hides <select id="ordPay"> behind its logo picker; the select stays the source of truth
  await page.$eval("#ordPay", (s, v) => { if (![...s.options].some((o) => o.value === v)) throw new Error("pay option missing: " + v + " in " + [...s.options].map((o) => o.value)); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, pay);
  await page.fill("#ordAmt", String(amount));
  await page.dispatchEvent("#ordAmt", "input");
  await page.click("#ordBtn");
  await page.waitForSelector("#ordModal.show", { timeout: 10_000 });
  await page.click("#ocGo");
  const r = await Promise.race([
    page.waitForSelector("#ocSuccess.on", { timeout: 180_000 }).then(() => "ok"),
    page.waitForFunction(() => { const g = document.getElementById("ocGo"); return g && g.disabled && !/^Confirm |wallet|Approv|pending|Working|Done/i.test(g.textContent); }, null, { timeout: 180_000 }).then(async () => "err: " + (await page.textContent("#ocGo"))),
  ]);
  assert(r === "ok", r);
  await page.waitForTimeout(1800);
}

(async () => {
  mkdirSync("test/e2e-wallet/out", { recursive: true });
  // BROWSER=webkit → Playwright WebKit (closest to iOS Safari / WKWebView in Bitget, Trust, MetaMask)
  const { webkit } = require("@playwright/test");
  const browser = process.env.BROWSER === "webkit"
    ? await webkit.launch()
    : await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
  const { devices } = require("@playwright/test");
  const ctx = await browser.newContext(process.env.BROWSER === "webkit" && process.env.PHONE ? { ...devices["iPhone 14"] } : { viewport: { width: 1440, height: 1000 } });
  await ctx.exposeFunction("__courWallet", async (m, p) => { try { return await walletRpc(m, p); } catch (e) { return { __err: true, code: e?.code ?? -32603, message: String(e?.shortMessage ?? e?.message ?? e) }; } });
  await ctx.addInitScript(INJECT);
  // no real IPFS pins from tests: /api/upload answers with a test CID
  let cidN = 0;
  await ctx.route("**/api/upload", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cid: `bafyv8test${++cidN}` }) }));
  page = await ctx.newPage();
  if (process.env.ONLY_LAUNCH) page.on("request", (r) => { const b = r.postData() || ""; if (/api\/rpc/.test(r.url()) && /eth_call|eth_estimateGas/.test(b) && /0x[0-9a-f]{8}/.test(b) && b.includes(process.env.SEL || "@@")) log("RPC", b.slice(0, 400)); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200) + " @" + page.url().replace(APP, "")));
  try {
    await step("open token page (v8)", async () => {
      await page.goto(`${APP}/token/${CSMOKE}`, { waitUntil: "load" });
      await page.waitForFunction(() => document.body.dataset.view === "token" && window.COURChain, null, { timeout: 30_000 });
      await page.waitForSelector("#lgOv.show", { timeout: 10_000 });
      const boxes = await page.$$("#lgOv .lg-chk input");
      assert(boxes.length === 3, "risk popup must have 3 attestations, got " + boxes.length);
      assert(await page.isDisabled("#lgOv .lg-btn"), "Continue must be disabled until all 3 are ticked");
      for (const b of boxes) await b.check();
      await page.click("#lgOv .lg-btn:not(.ghost)");
      await page.waitForSelector("#lgOv.show", { state: "detached", timeout: 5000 }).catch(() => {});
    });
    await step("connect: user cancels the signature → clear message, spinner stops, Try again / Use another wallet", async () => {
      rejectNextSign = true;
      await page.click("header .btn-connect");
      await page.click('#cwList .cw-opt[data-w="MetaMask"]');
      await page.waitForSelector("#cwFailActs [data-cwretry]", { timeout: 15_000 });
      const t = await page.textContent("#cwWaitT");
      assert(/You cancelled the signature/.test(t ?? ""), "message: " + t);
      assert(await page.$eval("#cwWait .cw-spin", (e) => getComputedStyle(e).display === "none"), "spinner still visible with the error");
      assert(await page.isVisible("#cwFailActs [data-cwother]"), "no 'Use another wallet'");
    });
    await step("connect (Try again → EIP-4361 approval signature → 7-day session)", async () => {
      await page.click("#cwFailActs [data-cwretry]");
      await page.waitForSelector("header .w-chip", { timeout: 15_000 });
      await page.waitForFunction(() => window.EON_W && window.EON_W.cash.ETH > 0, null, { timeout: 20_000 });
      const me2 = await page.evaluate(() => fetch("/api/auth/me").then((r) => r.json()));
      assert(me2.address === me.address.toLowerCase() && me2.chains.includes(4663), "no signed session: " + JSON.stringify(me2));
      const ck = (await page.context().cookies()).find((c) => c.name === "cour_session");
      assert(ck && ck.httpOnly && ck.expires - Date.now() / 1000 > 6.9 * 86400, "session cookie must be httpOnly, ~7 days");
      assert(signed.length === 1 && /wants you to sign in with your Ethereum account/.test(signed[0]) && /Chain ID: 4663/.test(signed[0]) && /Nonce: /.test(signed[0]) && /Issued At: /.test(signed[0]), "EIP-4361 message: " + signed[0]);
    });
    await step("reload keeps the session (no second signature)", async () => {
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector("header .w-chip", { timeout: 15_000 });
      assert(signed.length === 1, "asked to sign again after reload");
    });
    await step("buy with ETH (curve)", async () => {
      const b0 = await bal(CSMOKE);
      await order({ side: "buy", pay: "C:ETH", amount: "0.002" });
      assert((await bal(CSMOKE)) > b0, "token balance did not increase");
    });
    await step("buy with NVDA (approve + buy)", async () => {
      const b0 = await bal(CSMOKE), n0 = await bal(deployment.nvda);
      await order({ side: "buy", pay: "S:NVDA", amount: "0.01" });
      assert((await bal(CSMOKE)) > b0 && (await bal(deployment.nvda)) < n0, "NVDA buy not reflected");
    });
    await step("sell for NVDA", async () => {
      const b0 = await bal(CSMOKE), n0 = await bal(deployment.nvda);
      await order({ side: "sell", pay: "S:NVDA", amount: "0.002" });
      assert((await bal(CSMOKE)) < b0 && (await bal(deployment.nvda)) > n0, "sell not reflected");
    });
    await step("stock page /stock/NVDA (v8 stockFill, real price)", async () => {
      await page.goto(`${APP}/stock/NVDA`, { waitUntil: "load" });
      await page.waitForFunction(() => document.getElementById("token")?.classList.contains("tk-stock") && /^\$\d/.test(document.getElementById("tkPrice")?.textContent || ""), null, { timeout: 30_000 });
      await page.waitForFunction(() => window.EON_W && window.EON_W.connected, null, { timeout: 20_000 });
    });
    await step("buy NVDA with ETH (v3 SwapRouter02)", async () => {
      const n0 = await bal(deployment.nvda);
      await order({ side: "buy", pay: "C:ETH", amount: "0.002" });
      assert((await bal(deployment.nvda)) > n0, "NVDA balance did not increase");
    });
    await step("sell NVDA for ETH (v3 SwapRouter02 + unwrap)", async () => {
      const n0 = await bal(deployment.nvda), e0 = await pc.getBalance({ address: me.address });
      await order({ side: "sell", pay: "C:ETH", amount: "0.0005" });
      assert((await bal(deployment.nvda)) < n0, "NVDA balance did not decrease");
      void e0;
    });
    await step("launch via v8 create wizard (IPFS → ETH→NVDA initial buy → createToken)", async () => {
      await page.goto(`${APP}/create`, { waitUntil: "load" });
      await page.waitForFunction(() => document.body.dataset.view === "create" && window.EON_W && window.EON_W.connected, null, { timeout: 30_000 });
      const pairs = await page.$$eval("#ctPair option", (o) => o.map((x) => x.textContent));
      assert(pairs.length >= 1 && pairs.every((p) => p === "NVDA"), "pair list must be the launchable set (NVDA), got " + pairs);
      const tick = "V8T" + Math.floor(Math.random() * 900 + 100);
      await page.fill("#ctName", "V8 Port Test");
      await page.fill("#ctTick", tick);
      await page.fill("#ctDesc", "Launched by the v8-port E2E on a local fork.");
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
      await page.setInputFiles("#ctFile", { name: "logo.png", mimeType: "image/png", buffer: png });
      await page.waitForSelector("#ctDrop.has", { timeout: 10_000 });
      await page.click("#ctNext");
      await page.fill("#ctBuy", "0.001");
      await page.click("#ctLaunch");
      // v9's own "Before you launch" gate: tick the box, then "Launch token"
      await page.check("#lgOv .lg-chk input");
      await page.click('#lgOv .lg-btn:not(.ghost):has-text("Launch token")');
      await page.waitForSelector("#ctDone.on", { timeout: 120_000 });
      const sub = await page.textContent("#ctDoneSub");
      const m = /0x[0-9a-f]{4}…[0-9a-f]{4}/i.exec(sub || "");
      assert(m, "no real token address in done screen: " + sub);
      const launched = await page.evaluate((t) => (window.__V8BRIDGE__.data.tokens || []).find((x) => x.tick === t)?.address, tick);
      const curve = await pc.readContract({ address: deployment.factory, abi: parseAbi(["function curveOf(address) view returns (address)"]), functionName: "curveOf", args: [launched] });
      assert(/^0x[0-9a-fA-F]{40}$/.test(curve) && !/^0x0+$/.test(curve), "factory has no curve for " + launched);
      assert((await bal(launched)) > 0n, "creator got no tokens from the initial buy");
      log("launched", tick, launched);
    });
    await step("header shows real balance after trades", async () => {
      const chip = await page.textContent("header .w-chip");
      assert(/\$[\d,.]+/.test(chip ?? ""), "no USD total in chip: " + chip);
    });
  } catch {}
  await page.screenshot({ path: "test/e2e-wallet/out/v8-final.png" }).catch(() => {});
  await browser.close();
  console.log(JSON.stringify({ results, consoleErrors: errors.filter((e) => !/Expected length/.test(e)).slice(0, 15), svgNaN: [...new Set(errors.filter((e) => /Expected length/.test(e)).map((e) => e.split(" @")[1]))] }, null, 2));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
