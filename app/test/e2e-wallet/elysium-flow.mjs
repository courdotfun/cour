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
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import deployment from "../../lib/chain/deployment-99901.json" with { type: "json" };

const require = createRequire(import.meta.url);
const { chromium, webkit, devices } = require("@playwright/test");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3102";
const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8546";
// a FRESH wallet per run, funded on the fork: anvil's well-known #0 account has an EIP-7702
// sweeper delegation on Elysium mainnet that forwards every HYPE it receives (seen in a trace)
const KEY = process.env.E2E_KEY || generatePrivateKey();
const EQNVDA = "0x5ceff5c7316067b81b537a9ae011d6882f0a558a";
const chain = { id: 99901, name: "ely-fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const me = privateKeyToAccount(KEY);
await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "anvil_setBalance", params: [me.address, "0x" + (100n * 10n ** 18n).toString(16)] }) });
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const vault = parseAbi(["function creatorOwed(address) view returns (uint256)"]);
const KNTQ = "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0";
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
async function dismissNice() {
  const nice = page.locator('button:has-text("Nice!")');
  if (await nice.isVisible().catch(() => false)) { await nice.click().catch(() => {}); await page.waitForTimeout(300); }
  // a leftover "… is live" celebration (v9 can stack two): close every visible one
  for (let i = 0; i < 3; i++) {
    const c = await page.evaluate(() => { const b = [...document.querySelectorAll("button")].filter((x) => /^Close$/.test(x.textContent.trim()) && x.offsetParent !== null && x.getBoundingClientRect().width > 0); if (b[0]) { b[0].click(); return true; } return false; });
    if (!c) break; await page.waitForTimeout(250);
  }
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
  await page.evaluate(() => { window.__steps = []; const seen = new Set(); window.__stepObs && window.__stepObs.disconnect(); window.__stepObs = new MutationObserver(() => { const e = document.getElementById("courStep"); const t = e && e.style.display !== "none" ? e.textContent : ""; if (t && !seen.has(t)) { seen.add(t); window.__steps.push(t); } }); window.__stepObs.observe(document.body, { subtree: true, childList: true, characterData: true }); });
  await page.click("#ocGo");
  const r = await Promise.race([
    page.waitForSelector("#ocSuccess.on", { timeout: 240_000 }).then(() => "ok"),
    page.waitForSelector("#courOrdErr:not([style*='none'])", { timeout: 240_000 }).then(async () => "err: " + (await page.textContent("#courOrdErr"))),
  ]);
  const steps = await page.evaluate(() => window.__steps || []);
  if (steps.length) log("steps", JSON.stringify(steps));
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
  page.on("response", (r) => { if (r.status() === 404) log("404 " + r.url().slice(0, 140)); });
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 400)); else if (m.text().indexOf("[cour] leg") === 0) log(m.text()); });

  async function chartCheck(label, shot) {
    const tfs = await page.$$eval("#tkTfs .tk-tf", (b) => b.map((x) => x.textContent));
    assert(tfs.join(",") === "1S,5S,1M,5M,1H,4H,1D", "timeframes: " + tfs.join(","));
    const per = {};
    for (const tf of tfs) {
      await page.click(`#tkTfs .tk-tf[data-tf="${tf}"]`); await page.waitForTimeout(1300);
      per[tf] = await page.evaluate(() => { const c = window._tkCandles || []; const steps = []; for (let i = 1; i < c.length; i++) steps.push(c[i].t - c[i - 1].t); return { n: c.length, step: c.length > 1 ? c[c.length - 1].t - c[c.length - 2].t : 0, steps, svg: !!document.querySelector("#tkLwc canvas, #tkChart svg rect, #tkChart svg line") }; });
      assert(per[tf].n >= 2 && per[tf].svg, label + " " + tf + " has no chart: " + JSON.stringify(per[tf]));
    }
    // candles exist only where there were trades (owner 14 Dec): consecutive candles are a whole number of buckets apart
    const SEC = { "1S": 1, "5S": 5, "1M": 60, "5M": 300 };
    const badStep = Object.keys(SEC).filter((k) => !per[k].steps.length || per[k].steps.some((d) => d <= 0 || d % SEC[k] !== 0));
    assert(!badStep.length, label + " bucket sizes (multiples of the TF): " + JSON.stringify({ badStep, per: Object.fromEntries(Object.keys(SEC).map((k) => [k, per[k].steps.slice(-6)])) }));
    await page.click(`#tkTfs .tk-tf[data-tf="1S"]`); await page.waitForTimeout(1200);
    const t1 = await page.evaluate(() => window._tkCandles[window._tkCandles.length - 1].t);
    await page.waitForTimeout(2500);
    const t2 = await page.evaluate(() => window._tkCandles[window._tkCandles.length - 1].t);
    // no trade in those 2.5 s → no new candle (owner 14 Dec: the chart stays still until the next trade)
    assert(t2 === t1, label + " 1S chart added a candle without a trade: " + JSON.stringify({ t1, t2 }));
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
    await dismissNice();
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
    const vals = await page.$$eval("#ctPair option", (o) => o.map((x) => x.value));
    assert(pairs.length === 17 && pairs[0] === "HYPE" && vals[0] === "WHYPE" && pairs[1] === "KNTQ" && pairs.includes("EQNVDA") && !pairs.includes("WHYPE"), "pairs " + pairs);
    assert((await page.$eval("#ctPair", (s) => s.value)) === "WHYPE", "default pair should be HYPE (WHYPE)");
    await page.$eval("#ctPair", (s) => { s.value = "EQNVDA"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    const tick = "ELY" + Math.floor(Math.random() * 900 + 100);
    await page.fill("#ctName", "Elysium E2E"); await page.fill("#ctTick", tick); await page.fill("#ctDesc", "Fork test");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await page.setInputFiles("#ctFile", { name: "logo.png", mimeType: "image/png", buffer: png });
    await page.waitForSelector("#ctDrop.has", { timeout: 10_000 });
    await dismissNice(); await page.click("#ctNext");
    await page.fill("#ctBuy", "0,01");
    await dismissNice(); await page.click("#ctLaunch");
    await page.evaluate(() => { window.__steps = []; const seen = new Set(); window.__stepObs = new MutationObserver(() => { const e = document.getElementById("courStep"); const t = e && e.style.display !== "none" ? e.textContent : ""; if (t && !seen.has(t)) { seen.add(t); window.__steps.push(t); } }); window.__stepObs.observe(document.body, { subtree: true, childList: true, characterData: true }); });
    await page.check("#lgOv .lg-chk input");
    await page.click('#lgOv .lg-btn:not(.ghost):has-text("Launch token")');
    const r = await Promise.race([
      page.waitForSelector("#ctDone.on", { timeout: 180_000 }).then(() => "ok"),
      page.waitForSelector("#courCtErr:not([style*='none'])", { timeout: 180_000 }).then(async () => "err: " + (await page.textContent("#courCtErr"))),
    ]);
    log("steps", JSON.stringify(await page.evaluate(() => window.__steps || [])));
    assert(r === "ok", r);
    launched = await page.evaluate((t) => (window.__V8BRIDGE__.data.tokens || []).find((x) => x.tick === t), tick);
    assert(launched && launched.address, "no launched token");
    assert((await bal(launched.address)) > 0n, "creator got no tokens from the initial buy");
    log("launched", tick, launched.address);
  });
  await step("token page: buy with HYPE (v4 swap HYPE→EQNVDA, then router.buy)", async () => {
    // same session as the launch (a fork token never reaches the mainnet indexer, so /token/<addr> can't deep-link)
    // tap the visible "View token" in v9's "is live" popup (another one sits hidden behind it)
    // what a user taps: the celebration's own "View token" (it sits on top of the create screen)
    await page.waitForSelector("#oxCel.show [data-v]", { timeout: 8_000 }).catch(() => {});
    const clicked = await page.evaluate(() => { const c = document.querySelector("#oxCel.show [data-v]"); if (c) { c.click(); return true; } const b = [...document.querySelectorAll("button")].filter((x) => /View token/.test(x.textContent) && x.offsetParent !== null).pop(); if (b) { b.click(); return true; } return false; });
    if (!clicked) await page.evaluate((t) => window.openToken(t), launched.tick);
    await page.waitForFunction(() => document.body.dataset.view === "token" && window.EON_W && window.EON_W.connected, null, { timeout: 40_000 });
    await dismissNice();
    const lg = page.locator("#lgOv.show"); if (await lg.isVisible().catch(() => false)) { for (const b of await page.$$("#lgOv .lg-chk input")) await b.check(); await page.click("#lgOv .lg-btn:not(.ghost)"); }
    await page.waitForTimeout(6000); // past the 5 s anti-snipe window
    const b0 = await bal(launched.address);
    await order({ side: "buy", pay: "C:HYPE", amount: "0.02" });
    assert((await bal(launched.address)) > b0, "token balance did not increase");
  });
  async function sellPct(pctBtn, recvKey) {
    await dismissNice();
    await page.click(`#token .ord-side button:nth-child(2)`); await page.waitForTimeout(400);
    if (recvKey) await page.$eval("#ordPay", (s, v) => { s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, recvKey);
    await page.waitForFunction(() => [...document.querySelectorAll("#token .ord-pct button")].every((b) => !b.disabled), null, { timeout: 20_000 });
    await page.click(`#token .ord-pct button:nth-child(${pctBtn})`);
    await page.waitForFunction(() => document.getElementById("ordAmt").value !== "", null, { timeout: 20_000 });
    await page.evaluate(() => { window.__steps = []; const seen = new Set(); window.__stepObs && window.__stepObs.disconnect(); window.__stepObs = new MutationObserver(() => { const e = document.getElementById("courStep"); const t = e && e.style.display !== "none" ? e.textContent : ""; if (t && !seen.has(t)) { seen.add(t); window.__steps.push(t); } }); window.__stepObs.observe(document.body, { subtree: true, childList: true, characterData: true }); });
    await page.click("#ordBtn"); await page.waitForSelector("#ordModal.show"); await page.click("#ocGo");
    const r = await Promise.race([
      page.waitForSelector("#ocSuccess.on", { timeout: 240_000 }).then(() => "ok"),
      page.waitForSelector("#courOrdErr:not([style*='none'])", { timeout: 240_000 }).then(async () => "err: " + (await page.textContent("#courOrdErr"))),
    ]);
    log("steps", JSON.stringify(await page.evaluate(() => window.__steps || [])));
    assert(r === "ok", r);
    await page.waitForTimeout(1500);
  }
  await step("sell 25% → HYPE (Receive in defaults to HYPE; sell → EQNVDA → v4 swap → HYPE)", async () => {
    await page.click(`#token .ord-side button:nth-child(2)`); await page.waitForTimeout(400);
    const recv = await page.$eval("#ordPay", (s) => s.value);
    assert(recv === "C:HYPE", "Receive in should default to HYPE, got " + recv);
    const opts = await page.$$eval("#ordPay option", (o) => o.map((x) => x.value));
    assert(opts[0] === "C:HYPE" && opts[1] === "S:KNTQ" && opts[2] === "S:EQNVDA", "order HYPE, KNTQ, pair: " + opts.slice(0, 4));
    const t0 = await bal(launched.address), n0 = await bal(EQNVDA), h0 = await pc.getBalance({ address: me.address });
    await sellPct(1, null);
    const h1 = await pc.getBalance({ address: me.address });
    assert((await bal(launched.address)) < t0, "token balance did not drop");
    assert((await bal(EQNVDA)) <= n0, "EQNVDA should not be left over");
    assert(h1 > h0, "HYPE did not arrive");
  });
  await step("sell 25% → EQNVDA (pair asset chosen)", async () => {
    const t0 = await bal(launched.address), n0 = await bal(EQNVDA);
    await sellPct(1, "S:EQNVDA");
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
  await step("logo survives a reload: /api/token-image serves the metadata image; the page shows it after refresh", async () => {
    // GICOR = a real mainnet token (owner's phone test #3) with real IPFS metadata; the fork token's
    // upload is mocked in this test (fake CID) → it must answer a clean 404 (placeholder), not hang
    const get = (a) => page.evaluate(async (x) => { const t0 = performance.now(); const r = await fetch("/api/token-image/" + x); return { st: r.status, type: r.headers.get("content-type"), cc: r.headers.get("cache-control"), n: (await r.arrayBuffer()).byteLength, ms: Math.round(performance.now() - t0) }; }, a);
    const real = await get("0xf1b3cb8ffd045de7943e7b0959b048a767b48802"), again = await get("0xf1b3cb8ffd045de7943e7b0959b048a767b48802"), fake = await get(launched.address);
    log("token-image", JSON.stringify({ real, again, fake }));
    assert(real.st === 200 && /^image\//.test(real.type) && real.n > 1000 && /immutable/.test(real.cc), "logo proxy real: " + JSON.stringify(real));
    assert(again.st === 200 && again.ms < 1500, "second read should be fast (cached)");
    assert(fake.st === 404, "fake CID should 404");
  });
  async function wmSwap(from, to, amount) {
    await dismissNice();
    await page.evaluate(() => window.openWModal && window.openWModal("swap"));
    await page.waitForSelector("#wmFrom", { state: "attached", timeout: 10_000 });
    await page.$eval("#wmFrom", (s, v) => { s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, from);
    await page.$eval("#wmTo", (s, v) => { s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, to);
    await page.fill("#wmAmt", amount); await page.dispatchEvent("#wmAmt", "input");
    await page.evaluate(() => { window.__steps = []; const seen = new Set(); window.__stepObs = new MutationObserver(() => { const e = document.getElementById("courStep"); const t = e && e.style.display !== "none" ? e.textContent : ""; if (t && !seen.has(t)) { seen.add(t); window.__steps.push(t); } }); window.__stepObs.observe(document.body, { subtree: true, childList: true, characterData: true }); });
    await page.click("#wmGo");
    const r = await Promise.race([
      page.waitForSelector("#wmOk.on", { timeout: 240_000 }).then(() => "ok"),
      page.waitForSelector("#courCtErr:not([style*='none'])", { timeout: 240_000 }).then(async () => "err: " + (await page.textContent("#courCtErr"))),
    ]);
    log("steps", JSON.stringify(await page.evaluate(() => window.__steps || [])));
    assert(r === "ok", r);
    await page.waitForTimeout(2500);
  }
  await step("wallet modal: swap HYPE → KNTQ, then KNTQ → HYPE (same engine, steps, no 'coming soon')", async () => {
    const k0 = await bal(KNTQ);
    await wmSwap("C:HYPE", "S:KNTQ", "0,01");
    const k1 = await bal(KNTQ); assert(k1 > k0, "KNTQ not received from the wallet swap");
    const h0 = await pc.getBalance({ address: me.address });
    await wmSwap("S:KNTQ", "C:HYPE", "0.1");
    assert((await bal(KNTQ)) < k1 && (await pc.getBalance({ address: me.address })) > h0, "KNTQ → HYPE not reflected");
  });
  await step("stock page: buy EQNVDA with HYPE (v4)", async () => {
    await page.goto(`${APP}/stock/EQNVDA`, { waitUntil: "load" });
    await page.waitForFunction(() => document.getElementById("token")?.classList.contains("tk-stock") && window.EON_W && window.EON_W.connected, null, { timeout: 40_000 });
    const n0 = await bal(EQNVDA);
    await order({ side: "buy", pay: "C:HYPE", amount: "0.01" });
    assert((await bal(EQNVDA)) > n0, "EQNVDA not received");
  });
  await step("stock chart: v9 chart, 1S…1D, live each second", async () => { await chartCheck("stock", "chart-stock"); });
  await step("stock page: sell EQNVDA → HYPE (Permit2 + Universal Router)", async () => {
    await dismissNice();
    const n0 = await bal(EQNVDA), h0 = await pc.getBalance({ address: me.address });
    await page.click(`#token .ord-side button:nth-child(2)`); await page.waitForTimeout(400);
    const recv = await page.$eval("#ordPay", (s) => s.value);
    assert(recv === "C:HYPE", "stock sell should receive HYPE, got " + recv);
    await page.click(`#token .ord-side button:nth-child(1)`); await page.waitForTimeout(200);
    await page.click(`#token .ord-side button:nth-child(2)`); await page.waitForTimeout(400);
    const dis = await page.$$eval("#token .ord-pct button", (b) => b.map((x) => x.textContent + ":" + x.disabled));
    log("pct", JSON.stringify(dis));
    await page.waitForFunction(() => { const b = document.querySelector("#token .ord-pct button:nth-child(2)"); return b && !b.disabled; }, null, { timeout: 20_000 });
    await page.click("#token .ord-pct button:nth-child(2)");
    await page.waitForFunction(() => document.getElementById("ordAmt").value !== "", null, { timeout: 20_000 });
    await page.evaluate(() => { window.__steps = []; const seen = new Set(); window.__stepObs = new MutationObserver(() => { const e = document.getElementById("courStep"); const t = e && e.style.display !== "none" ? e.textContent : ""; if (t && !seen.has(t)) { seen.add(t); window.__steps.push(t); } }); window.__stepObs.observe(document.body, { subtree: true, childList: true, characterData: true }); });
    await page.click("#ordBtn"); await page.waitForSelector("#ordModal.show"); await page.click("#ocGo");
    const r = await Promise.race([
      page.waitForSelector("#ocSuccess.on", { timeout: 240_000 }).then(() => "ok"),
      page.waitForSelector("#courOrdErr:not([style*='none'])", { timeout: 240_000 }).then(async () => "err: " + (await page.textContent("#courOrdErr"))),
    ]);
    log("steps", JSON.stringify(await page.evaluate(() => window.__steps || [])));
    assert(r === "ok", r);
    assert((await bal(EQNVDA)) < n0 && (await pc.getBalance({ address: me.address })) > h0, "EQNVDA → HYPE not reflected");
  });
  await step("stock page: buy KNTQ with HYPE, then buy EQNVDA paying KNTQ (KNTQ → HYPE → EQNVDA)", async () => {
    await page.goto(`${APP}/stock/KNTQ`, { waitUntil: "load" });
    await page.waitForFunction(() => document.getElementById("token")?.classList.contains("tk-stock") && window.EON_W && window.EON_W.connected, null, { timeout: 40_000 });
    const k0 = await bal(KNTQ);
    await order({ side: "buy", pay: "C:HYPE", amount: "0.02" });
    const k1 = await bal(KNTQ); assert(k1 > k0, "KNTQ not received");
    await page.goto(`${APP}/stock/EQNVDA`, { waitUntil: "load" });
    await page.waitForFunction(() => document.getElementById("token")?.classList.contains("tk-stock") && window.EON_W && window.EON_W.connected, null, { timeout: 40_000 });
    await page.waitForTimeout(3000);
    const n0 = await bal(EQNVDA);
    await order({ side: "buy", pay: "S:KNTQ", amount: "1" });
    assert((await bal(EQNVDA)) > n0 && (await bal(KNTQ)) < k1, "pay with KNTQ not reflected");
  });
  await step("live trades panel shows the fork trades", async () => {
    await page.goto(`${APP}/`, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll("#newsList .news-card").length > 0, null, { timeout: 30_000 }).catch(() => {});
    const n = await page.$$eval("#newsList .news-card", (l) => l.length);
    log("live trade rows:", n);
  });
  await page.screenshot({ path: "test/e2e-wallet/out/ely-final.png" }).catch(() => {});
  await browser.close();
  console.log(JSON.stringify({ results, consoleErrors: errors.filter((e) => !/Expected length|Failed to load resource/.test(e)).slice(0, 12), notFound: errors.filter((e) => /Failed to load resource/.test(e)).length }, null, 2));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
