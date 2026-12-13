// Two devices on an anvil fork of Elysium: device A (desktop Chrome, wallet) launches a token through the
// real Create UI (pair HYPE + initial buy); device B (WebKit iPhone, no wallet, Home open since before the
// launch, NO reload) must show it. Measured from the moment A's launch tx is mined (anvil automine) to:
//  - B: the card in Home "New" · the "Launched $TICK" row in Live trades · the initial-buy row in Live trades
// The app reads the PRODUCTION indexer, which never sees fork launches: everything on B comes from the
// chain feed. Target < 5 s.
//   APP_URL=http://127.0.0.1:3102 FORK_RPC=http://127.0.0.1:8546 node test/e2e-wallet/two-device-launch.mjs
import { createRequire } from "node:module";
import { createPublicClient, createWalletClient, http, hexToString, isHex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
const { chromium, webkit, devices } = createRequire(import.meta.url)("@playwright/test");
const APP = process.env.APP_URL ?? "http://127.0.0.1:3102";
const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8546";
const chain = { id: 99901, name: "ely-fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const me = privateKeyToAccount(generatePrivateKey());
await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "anvil_setBalance", params: [me.address, "0x" + (100n * 10n ** 18n).toString(16)] }) });
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });
const T_LAUNCH = "0x89a2c4d00534627bf29d07eb9b7d4b07df796fee92155e24140f3af3b0a89462";
let launchMinedAt = 0, launchHash = null, fails = 0;
const ok = (n, c, i) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i !== undefined ? " — " + JSON.stringify(i) : ""}`); };
async function walletRpc(method, params) {
  switch (method) {
    case "eth_requestAccounts": case "eth_accounts": return [me.address.toLowerCase()];
    case "eth_chainId": return "0x1863d";
    case "net_version": return "99901";
    case "wallet_switchEthereumChain": case "wallet_addEthereumChain": return null;
    case "personal_sign": { const [m] = params; return me.signMessage({ message: isHex(m) ? hexToString(m) : m }); }
    case "eth_sendTransaction": {
      const tx = params[0];
      const h = await wc.sendTransaction({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : undefined, gas: tx.gas ? BigInt(tx.gas) : 5_000_000n });
      const rc = await pc.waitForTransactionReceipt({ hash: h, pollingInterval: 100, timeout: 30000 }).catch(() => null); // anvil automine: mined now
      if (rc && rc.logs.some((l) => l.topics[0] === T_LAUNCH)) { launchMinedAt = Date.now(); launchHash = h; }
      return h;
    }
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
const gate = async (p) => { for (const c of await p.$$("#lgOv .lg-chk input")) await c.check().catch(() => {}); await p.click("#lgOv .lg-btn:not(.ghost)", { timeout: 1500 }).catch(() => {}); };
const dismiss = async (p) => { for (let i = 0; i < 3; i++) { const c = await p.evaluate(() => { const b = [...document.querySelectorAll("button")].filter((x) => /^(Close|Nice!)$/.test(x.textContent.trim()) && x.offsetParent !== null); if (b[0]) { b[0].click(); return true; } return false; }); if (!c) break; await p.waitForTimeout(250); } };
const tick = "TWO" + Math.floor(Math.random() * 900 + 100);

// ---- device B: iPhone, Home, no wallet — opened BEFORE the launch and never reloaded
const wb = await webkit.launch();
const ctxB = await wb.newContext({ ...devices["iPhone 13"], locale: "id-ID" });
await ctxB.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
const B = await ctxB.newPage(); const errB = [];
B.on("pageerror", (e) => errB.push(e.message.slice(0, 160))); B.on("console", (m) => { if (m.text().startsWith("[toast-cover]")) console.log("B " + m.text()); if (m.type() === "error") errB.push(m.text().slice(0, 160)); });
// the launch's logo CID is a test stub (upload mocked) → its /api/token-image 404 is expected; any other failed request counts
const bad404 = []; B.on("response", (r) => { if (r.status() >= 400) bad404.push(r.url()); });
await B.exposeFunction("__mark", (what, at) => { marks[what] ??= at; });
const marks = {};
await B.goto(`${APP}/`, { waitUntil: "load", timeout: 90000 }); await B.waitForTimeout(6000); await gate(B);
await B.evaluate((tk) => {
  const check = () => {
    const at = Date.now(), cards = document.getElementById("sections");
    if (cards && cards.innerText.includes(tk)) window.__mark("card", at);
    document.querySelectorAll(".news-card .news-title").forEach((e) => {
      const t = e.textContent || "";
      if (t === "Launched $" + tk) window.__mark("launchRow", at);
      if (t.startsWith("Bought ") && t.includes("$" + tk)) window.__mark("buyRow", at);
    });
    document.querySelectorAll("#toaster .toast").forEach((e) => {
      if ((e.textContent || "").includes("$" + tk)) {
        e.style.pointerEvents = "auto"; // .toaster is pointer-events:none → elementFromPoint would skip it
        const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
        window.__mark("toast", at); if (top && e.contains(top)) window.__mark("toastVisible", at);
        else if (!window.__coverLogged) { window.__coverLogged = 1; const cs = getComputedStyle(e.parentNode); console.log("[toast-cover] " + JSON.stringify({ rect: [r.left, r.top, r.width, r.height], top: top ? top.tagName + "#" + top.id + "." + String(top.className).slice(0, 60) : null, host: { display: cs.display, z: cs.zIndex, top: cs.top, vis: cs.visibility, op: cs.opacity } })); }
      }
    });
  };
  new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true });
}, tick);
console.log("device B (iPhone) on Home, waiting…");

// ---- device A: desktop, wallet, Create
const cb = await chromium.launch({ channel: "chrome" });
const ctxA = await cb.newContext({ viewport: { width: 1440, height: 1000 } });
await ctxA.exposeFunction("__courWallet", async (m, p) => { try { return await walletRpc(m, p); } catch (e) { return { __err: true, code: e?.code ?? -32603, message: String(e?.shortMessage ?? e?.message ?? e) }; } });
await ctxA.addInitScript(INJECT);
await ctxA.addInitScript(() => { try { localStorage.setItem("cour_legal_ok", "1"); sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} });
let cid = 0; await ctxA.route("**/api/upload", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cid: `bafytwodev${++cid}` }) }));
const A = await ctxA.newPage();
await A.goto(`${APP}/`, { waitUntil: "load" }); await A.waitForTimeout(5000); await gate(A); await dismiss(A);
await A.click("header .btn-connect"); await A.click('#cwList .cw-opt[data-w="MetaMask"]'); await A.waitForSelector("header .w-chip", { timeout: 30000 });
await A.goto(`${APP}/create`, { waitUntil: "load" });
await A.waitForFunction(() => document.body.dataset.view === "create" && window.EON_W && window.EON_W.connected, null, { timeout: 30000 });
await A.fill("#ctName", "Two Device"); await A.fill("#ctTick", tick); await A.fill("#ctDesc", "two-device test");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
await A.setInputFiles("#ctFile", { name: "logo.png", mimeType: "image/png", buffer: png }); await A.waitForSelector("#ctDrop.has", { timeout: 10000 });
await dismiss(A); await A.click("#ctNext"); await A.fill("#ctBuy", "0,01"); await dismiss(A); await A.click("#ctLaunch");
await A.check("#lgOv .lg-chk input"); await A.click('#lgOv .lg-btn:not(.ghost):has-text("Launch token")');
await Promise.race([A.waitForSelector("#ctDone.on", { timeout: 180000 }), A.waitForSelector("#courCtErr:not([style*='none'])", { timeout: 180000 }).then(async () => { throw new Error(await A.textContent("#courCtErr")); })]);
console.log("A launched", tick, launchHash);

// ---- wait on B (up to 30 s after the launch was mined)
const t0 = Date.now(); while (Date.now() - t0 < 30000 && !(marks.card && marks.launchRow && marks.buyRow && marks.toastVisible)) await B.waitForTimeout(250);
const s = (k) => (marks[k] ? +((marks[k] - launchMinedAt) / 1000).toFixed(2) : null);
console.log("seconds from launch mined → device B:", JSON.stringify({ homeCard: s("card"), liveLaunchRow: s("launchRow"), liveInitialBuy: s("buyRow"), toast: s("toast"), toastVisible: s("toastVisible") }));
ok("B: 'New launch $TICK' toast shown on top (not covered), < 5 s", s("toastVisible") != null && s("toastVisible") < 5, { toast: s("toast"), visible: s("toastVisible") });
ok("B: new token card on Home without reload, < 5 s", s("card") != null && s("card") < 5, s("card"));
ok("B: 'Launched $TICK' in Live trades, < 5 s", s("launchRow") != null && s("launchRow") < 5, s("launchRow"));
ok("B: initial buy in Live trades, < 5 s", s("buyRow") != null && s("buyRow") < 5, s("buyRow"));
const cardB = await B.evaluate((tk) => { const t = (window.__courTokens || []).find((x) => x.tick === tk); return t ? { name: t.name, tick: t.tick, pair: t.pair, mc: t.mc, logo: t.logo, cards: [...document.querySelectorAll("#sections *")].filter((e) => e.children.length === 0 && e.textContent.includes(tk)).length } : null; }, tick);
ok("B: metadata read from the chain (name, ticker, pair, market cap, logo url)", !!cardB && cardB.name === "Two Device" && cardB.pair === "WHYPE" && cardB.mc !== "0" && /\/api\/token-image\/0x/.test(cardB.logo), cardB);
// launcher's own card: market cap at once (not "0" until the indexer), and B's matches it
const mcA = await A.evaluate((tk) => { const t = (window.__courTokens || []).find((x) => x.tick === tk); return t ? { mc: t.mc, live: !!t.live } : null; }, tick);
ok("A: launcher's own Home card has a market cap right after launch (not 0)", !!mcA && mcA.mc !== "0" && mcA.live, { A: mcA, B: cardB && cardB.mc });
const dupA = await A.evaluate((tk) => (window.__courTokens || []).filter((x) => x.tick === tk).length, tick);
ok("A: launcher has the token exactly once (feed + own insert deduped)", dupA === 1, dupA);
const expected = bad404.filter((u) => u.includes("/api/token-image/0x")), other = bad404.filter((u) => !u.includes("/api/token-image/0x"));
const errs = errB.filter((e) => !(/status of 404/.test(e) && expected.length && errB.filter((x) => /status of 404/.test(x)).length <= expected.length));
ok("B: no console errors (besides the stub logo 404)", errs.length === 0 && other.length === 0, { errs: errs.slice(0, 3), other: other.slice(0, 3), stubLogo404: expected.length });
await cb.close(); await wb.close();
console.log(fails ? `RESULT: ${fails} FAIL` : "RESULT: ALL PASS"); process.exit(fails ? 1 : 0);
