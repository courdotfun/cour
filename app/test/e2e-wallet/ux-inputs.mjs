// Phone UX fixes (public/v8/ux.js) on WebKit "iPhone 14", locale id-ID, against an anvil fork.
//   1 decimal comma/point  2 25/50/75/100% from the real balance (bigint)  3 copy  4 explorer links
// Same injected-wallet harness as v8-trade.mjs (docs/E2E_WALLET.md).
//   MODE=bitget → provider looks like Bitget's in-app browser (isBitKeep, BitKeep UA, no
//   EIP-6963 "MetaMask" announce) so the WebView copy fallback path runs.
//   APP_URL=http://127.0.0.1:3101 [MODE=bitget] node test/e2e-wallet/ux-inputs.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi, hexToString, isHex, formatUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import deployment from "../../lib/chain/deployment.json" with { type: "json" };
import { TEST_KEY } from "./testKey.mjs";

const require = createRequire(import.meta.url);
const { webkit, devices } = require("@playwright/test");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3101";
const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const BITGET = process.env.MODE === "bitget";
const CSMOKE = "0x9662f473d5810aa832ed4282bcb0b0f3348fa7bc";
const chain = { id: 4663, name: "rh-fork", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const me = privateKeyToAccount(TEST_KEY);
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const bal = (t) => pc.readContract({ address: t, abi: erc20, functionName: "balanceOf", args: [me.address] });
const results = [], errors = [];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const assert = (c, m) => { if (!c) throw new Error("assert: " + m); };
const trunc = (raw, dec, keep) => { const s = formatUnits(raw, dec); const [i, f = ""] = s.split("."); const ff = f.slice(0, keep).replace(/0+$/, ""); return ff ? `${i}.${ff}` : i; };
let page;

async function walletRpc(method, params) {
  switch (method) {
    case "eth_requestAccounts": case "eth_accounts": return [me.address.toLowerCase()];
    case "eth_chainId": return "0x1237";
    case "net_version": return "4663";
    case "wallet_switchEthereumChain": case "wallet_addEthereumChain": return null;
    case "personal_sign": { const [m] = params; if (!isHex(m)) throw new Error("hex message expected"); return me.signMessage({ message: hexToString(m) }); }
    case "eth_sendTransaction": { const tx = params[0]; return wc.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : undefined, gas: tx.gas ? BigInt(tx.gas) : undefined }); }
    default: return pc.request({ method, params });
  }
}
const INJECT = (bitget) => {
  const l = {};
  const provider = { isMetaMask: true, request: async ({ method, params }) => { const r = await window.__courWallet(method, params ?? []); if (r && r.__err) { const e = new Error(r.message); e.code = r.code; throw e; } return r; },
    on: (e, f) => (l[e] ||= []).push(f), removeListener: (e, f) => { l[e] = (l[e] || []).filter((x) => x !== f); } };
  if (bitget) { provider.isBitKeep = true; provider.isBitEthereum = true; window.bitkeep = { ethereum: provider }; }
  window.ethereum = provider;
  if (!bitget) {
    const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info: { uuid: "t", name: "MetaMask", icon: "data:,", rdns: "io.metamask" }, provider }) }));
    window.addEventListener("eip6963:requestProvider", announce); announce();
  }
  // record what reaches the clipboard: async API calls + synchronous execCommand("copy")
  window.__copies = [];
  if (navigator.clipboard && navigator.clipboard.writeText) {
    const w = navigator.clipboard.writeText.bind(navigator.clipboard);
    Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: (t) => { window.__copies.push({ via: "clipboard", t }); return w(t).catch(() => { throw new Error("denied"); }); } });
  }
  document.addEventListener("copy", () => { const a = document.activeElement; const t = (a && a.value) || String(document.getSelection()); window.__copies.push({ via: "execCommand", t }); });
};

async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, s: ((Date.now() - t0) / 1000).toFixed(1) }); log("PASS", name); }
  catch (e) { results.push({ name, ok: false, err: String(e?.message ?? e).slice(0, 400) }); log("FAIL", name, String(e?.message ?? e).slice(0, 400)); await page.screenshot({ path: `test/e2e-wallet/out/ux-${BITGET ? "bitget" : "webkit"}-fail-${results.length}.png` }).catch(() => {}); }
}
async function side(s) { await page.click(`#token .ord-side button:nth-child(${s === "buy" ? 1 : 2})`); await page.waitForTimeout(250); }
async function pay(v) { await page.$eval("#ordPay", (s, v) => { s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, v); await page.waitForTimeout(200); }
async function pctReady() { await page.waitForFunction(() => [...document.querySelectorAll("#token .ord-pct button")].every((b) => !b.disabled), null, { timeout: 20_000 }); }
async function clickPct(i) { await pctReady(); await page.click(`#token .ord-pct button:nth-child(${i})`); await pctReady(); await page.waitForTimeout(200); return page.inputValue("#ordAmt"); }

(async () => {
  mkdirSync("test/e2e-wallet/out", { recursive: true });
  const browser = await webkit.launch();
  const dev = devices["iPhone 14"];
  const ctx = await browser.newContext({ ...dev, locale: "id-ID", timezoneId: "Asia/Jakarta",
    userAgent: BITGET ? dev.userAgent + " BitKeep/8.20.0" : dev.userAgent });
  await ctx.exposeFunction("__courWallet", async (m, p) => { try { return await walletRpc(m, p); } catch (e) { return { __err: true, code: e?.code ?? -32603, message: String(e?.shortMessage ?? e?.message ?? e) }; } });
  await ctx.addInitScript(INJECT, BITGET);
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));

  await step("open token page + risk popup + connect (signature)", async () => {
    await page.goto(`${APP}/token/${CSMOKE}`, { waitUntil: "load" });
    await page.waitForFunction(() => document.body.dataset.view === "token" && window.COURChain && window.__V8BRIDGE__.copyText, null, { timeout: 40_000 });
    await page.waitForSelector("#lgOv.show", { timeout: 10_000 });
    for (const b of await page.$$("#lgOv .lg-chk input")) await b.check();
    await page.click("#lgOv .lg-btn:not(.ghost)");
    await page.waitForTimeout(400);
    await page.click("header .btn-connect");
    await page.click('#cwList .cw-opt[data-w="MetaMask"]');
    await page.waitForSelector("header .w-chip", { timeout: 20_000 });
    await page.waitForFunction(() => window.EON_W && window.EON_W.connected, null, { timeout: 20_000 });
  });

  // ---------------------------------------------------------------- 1. decimals
  await step("1a input is type=text inputmode=decimal (ordAmt, ctBuy later, wmAmt later)", async () => {
    const a = await page.$eval("#ordAmt", (e) => [e.type, e.getAttribute("inputmode")]);
    assert(a[0] === "text" && a[1] === "decimal", JSON.stringify(a));
  });
  await step("1b typing '0,0005' (id-ID keyboard) → '0.0005' and v9 computes a non-zero estimate", async () => {
    await side("buy"); await pay("C:ETH");
    await page.click("#ordAmt"); await page.fill("#ordAmt", "");
    await page.keyboard.type("0,0005");
    assert((await page.inputValue("#ordAmt")) === "0.0005", "value " + (await page.inputValue("#ordAmt")));
    const cost = await page.textContent("#ordCost");
    assert(/≈\s*[1-9]/.test(cost) || /≈\s*0\.\d*[1-9]/.test(cost), "estimate stayed 0: " + cost);
  });
  await step("1c second separator rejected ('1,2,3' → '1.23'? no: '1.2' then '3' → '1.23')", async () => {
    await page.fill("#ordAmt", ""); await page.click("#ordAmt");
    await page.keyboard.type("1,2,3");
    assert((await page.inputValue("#ordAmt")) === "1.23", "value " + (await page.inputValue("#ordAmt")));
    await page.fill("#ordAmt", ""); await page.keyboard.type("1.5.");
    assert((await page.inputValue("#ordAmt")) === "1.5", "value " + (await page.inputValue("#ordAmt")));
  });
  await step("1d paste '0,0001' and '0.0001' both valid; '1.234,56' and '1e5' rejected", async () => {
    const pasteVal = async (v) => { await page.fill("#ordAmt", ""); await page.$eval("#ordAmt", (e, v) => { e.focus(); e.value = v; e.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: v })); }, v); return page.inputValue("#ordAmt"); };
    assert((await pasteVal("0,0001")) === "0.0001", "comma paste");
    assert((await pasteVal("0.0001")) === "0.0001", "point paste");
    assert((await pasteVal("1.234,56")) === "", "grouped number must be rejected");
    assert((await pasteVal("1e5")) === "", "exponent must be rejected");
    assert((await pasteVal(" 2,5 ")) === "2.5", "spaces trimmed");
  });
  await step("1e fraction capped at the asset's decimals (ETH 18)", async () => {
    await page.fill("#ordAmt", ""); await page.click("#ordAmt");
    await page.keyboard.type("0,12345678901234567890");
    assert((await page.inputValue("#ordAmt")) === "0.123456789012345678", "value " + (await page.inputValue("#ordAmt")));
  });

  // ---------------------------------------------------------------- 2. % buttons
  await step("2a buy ETH 25/50/75% = real balance × p (bigint, ≤ 8 decimals, rounded down)", async () => {
    await side("buy"); await pay("C:ETH");
    const ethBal = await pc.getBalance({ address: me.address });
    for (const [i, p] of [[1, 25n], [2, 50n], [3, 75n]]) {
      const v = await clickPct(i), want = trunc((ethBal * p) / 100n, 18, 8);
      assert(v === want, `${p}%: got ${v} want ${want}`);
    }
  });
  await step("2b buy ETH 100% keeps a gas reserve (> 0, below balance)", async () => {
    const ethBal = await pc.getBalance({ address: me.address });
    const v = await clickPct(4), n = BigInt(Math.round(Number(v) * 1e8)) * 10n ** 10n;
    assert(n > 0n && n < ethBal && ethBal - n >= 20_000_000_000_000n, `100%: ${v} vs balance ${formatUnits(ethBal, 18)}`);
    const exact = await page.evaluate(() => { const e = document.getElementById("ordAmt").__courExact; return e && e.raw.toString(); });
    assert(exact && BigInt(exact) < ethBal, "no exact bigint kept for the trade");
  });
  await step("2c buy with NVDA 50% reads the NVDA balance", async () => {
    await pay("S:NVDA");
    const nb = await bal(deployment.nvda), v = await clickPct(2);
    assert(v === trunc((nb * 50n) / 100n, 18, 8), `got ${v} want ${trunc((nb * 50n) / 100n, 18, 8)}`);
  });
  await step("2d buy 0.0005 ETH (typed with comma) — real tx", async () => {
    await pay("C:ETH"); await page.fill("#ordAmt", ""); await page.click("#ordAmt"); await page.keyboard.type("0,0005");
    const b0 = await bal(CSMOKE);
    await page.click("#ordBtn"); await page.waitForSelector("#ordModal.show", { timeout: 10_000 }); await page.click("#ocGo");
    await page.waitForSelector("#ocSuccess.on", { timeout: 120_000 });
    assert((await bal(CSMOKE)) > b0, "no tokens received");
  });
  await step("4a success shows a real 'View transaction ↗' link + copy tx hash", async () => {
    const a = await page.$eval("#ocSuccess .cour-txl a", (e) => [e.href, e.target, e.rel]);
    assert(/^https:\/\/robin\.etherscan\.io\/tx\/0x[0-9a-f]{64}$/.test(a[0]) && a[1] === "_blank" && /noopener/.test(a[2]), JSON.stringify(a));
    await page.evaluate(() => { window.__copies.length = 0; });
    await page.click("#ocSuccess .cour-txl [data-copy]");
    await page.waitForTimeout(300);
    const c = await page.evaluate(() => window.__copies);
    assert(c.some((x) => /^0x[0-9a-f]{64}$/.test(x.t)), "tx hash not copied: " + JSON.stringify(c));
    await page.waitForSelector("#ordModal.show", { state: "hidden", timeout: 15_000 }).catch(() => {});
  });
  await step("2e sell 100% sells EXACTLY the whole token balance (then balance = 0)", async () => {
    await page.evaluate(() => window.closeOrdModal && window.closeOrdModal());
    await side("sell"); await pay("S:NVDA");
    const tb = await bal(CSMOKE); assert(tb > 0n, "nothing to sell");
    await clickPct(4);
    const exact = await page.evaluate(() => { const e = document.getElementById("ordAmt").__courExact; return e && e.side === "sell" ? e.raw.toString() : null; });
    assert(exact === tb.toString(), `exact ${exact} vs balance ${tb}`);
    const btn = await page.textContent("#ordBtn"); assert(!/^Not enough/.test(btn), "v9 says " + btn);
    await page.click("#ordBtn"); await page.waitForSelector("#ordModal.show", { timeout: 10_000 }); await page.click("#ocGo");
    await page.waitForSelector("#ocSuccess.on", { timeout: 120_000 });
    assert((await bal(CSMOKE)) === 0n, "dust left: " + (await bal(CSMOKE)));
  });

  // ---------------------------------------------------------------- 3/4 copy + explorer on the token page
  await step("3a CA chip copies the full contract address + v9-style toast", async () => {
    await page.evaluate(() => window.closeOrdModal && window.closeOrdModal());
    await page.evaluate(() => { window.__copies.length = 0; });
    await page.click("#tkAddr");
    await page.waitForSelector("#courToaster .toast-msg:has-text('Contract address copied')", { timeout: 5000 });
    const c = await page.evaluate(() => window.__copies);
    assert(c.some((x) => x.t.toLowerCase() === CSMOKE), "copied: " + JSON.stringify(c));
    if (BITGET) assert(c.some((x) => x.via === "execCommand"), "WebView fallback (execCommand) not used: " + JSON.stringify(c));
  });
  await step("4b Explorer chip is a real link (token page, 4663 → robin.etherscan.io)", async () => {
    const a = await page.$eval("#token .tk-contract a.tk-chip", (e) => [e.href, e.target, e.rel, e.textContent]);
    assert(a[0] === `https://robin.etherscan.io/token/${CSMOKE}` && a[1] === "_blank" && /noopener/.test(a[2]), JSON.stringify(a));
    const [pop] = await Promise.all([page.waitForEvent("popup", { timeout: 10_000 }), page.click("#token .tk-contract a.tk-chip")]);
    assert(pop.url().startsWith("https://robin.etherscan.io/token/"), "popup url " + pop.url());
    await pop.close();
  });
  await step("4c trade rows link trader + tx; About Creator/Contract copy + link", async () => {
    await page.waitForSelector("#tkTradeList a.cour-xl", { timeout: 30_000 });
    const hrefs = await page.$$eval("#tkTradeList a.cour-xl", (l) => l.map((a) => a.href));
    assert(hrefs.some((h) => /robin\.etherscan\.io\/tx\/0x/.test(h)) && hrefs.some((h) => /robin\.etherscan\.io\/address\/0x/.test(h)), JSON.stringify(hrefs.slice(0, 4)));
    const ab = await page.$$eval("#tkAbout [data-copy]", (l) => l.map((e) => e.getAttribute("data-copy")));
    assert(ab.length === 2 && ab.every((x) => /^0x[0-9a-fA-F]{40}$/.test(x)), "about copy targets " + JSON.stringify(ab));
  });
  await step("3b profile 'Copy' (wallet address) works through the fallback", async () => {
    await page.evaluate(() => { window.__copies.length = 0; const b = document.createElement("button"); b.id = "tcp"; b.textContent = "Copy"; b.onclick = function () { window.wCopyAddr(b); }; document.body.appendChild(b); });
    await page.click("#tcp");
    await page.waitForTimeout(300);
    const c = await page.evaluate(() => window.__copies);
    assert(c.some((x) => x.t.toLowerCase() === me.address.toLowerCase()), "copied " + JSON.stringify(c));
  });
  await step("2f wallet modal Send: Max = real ETH balance − gas reserve; '0,001' accepted", async () => {
    await page.evaluate(() => window.openWModal("send", "C:ETH"));
    await page.waitForSelector("#wModal.show #wmMax", { timeout: 5000 });
    assert((await page.$eval("#wmAmt", (e) => e.type)) === "text", "wmAmt type");
    await page.click("#wmMax");
    await page.waitForFunction(() => document.getElementById("wmAmt").value !== "", null, { timeout: 10_000 });
    const v = await page.inputValue("#wmAmt"), eb = await pc.getBalance({ address: me.address });
    const n = BigInt(Math.round(Number(v) * 1e8)) * 10n ** 10n;
    assert(n > 0n && n < eb, `Max ${v} vs ${formatUnits(eb, 18)}`);
    await page.fill("#wmAmt", ""); await page.click("#wmAmt"); await page.keyboard.type("0,001");
    assert((await page.inputValue("#wmAmt")) === "0.001", "wmAmt " + (await page.inputValue("#wmAmt")));
    await page.evaluate(() => window.closeWModal && window.closeWModal());
  });
  await step("1f create: initial buy '0,001' → '0.001'", async () => {
    await page.goto(`${APP}/create`, { waitUntil: "load" });
    await page.waitForFunction(() => document.body.dataset.view === "create" && window.__V8BRIDGE__.copyText, null, { timeout: 30_000 });
    await page.$eval("#ctBuy", (e) => { e.closest("[style*='display:none']"); });
    const vis = await page.isVisible("#ctBuy");
    if (!vis) { await page.fill("#ctName", "UX Test"); await page.fill("#ctTick", "UXT");
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
      await page.setInputFiles("#ctFile", { name: "logo.png", mimeType: "image/png", buffer: png }); await page.waitForSelector("#ctDrop.has", { timeout: 10_000 }); await page.click("#ctNext"); }
    await page.click("#ctBuy"); await page.keyboard.type("0,001");
    assert((await page.inputValue("#ctBuy")) === "0.001", "ctBuy " + (await page.inputValue("#ctBuy")));
  });

  await page.screenshot({ path: `test/e2e-wallet/out/ux-${BITGET ? "bitget" : "webkit"}-final.png` }).catch(() => {});
  await browser.close();
  console.log(JSON.stringify({ mode: BITGET ? "bitget" : "webkit-iphone", results, consoleErrors: errors.filter((e) => !/Expected length/.test(e)).slice(0, 12) }, null, 2));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
