// Wallet E2E on an anvil fork of Robinhood Chain (4663), driving the REAL app UI.
//
// Prereqs (see docs/E2E_WALLET.md):
//   anvil --fork-url $RH_RPC --chain-id 4663 --port 8545
//   node test/e2e-wallet/setup-fork.mjs
//   NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545 RPC_URL=http://127.0.0.1:8545 SESSION_SECRET=… next build && next start -p 3101
//   APP_URL=http://127.0.0.1:3101 node test/e2e-wallet/wallet-flow.mjs
//
// Injected wallet: EIP-1193 provider + EIP-6963 announce in the page; every request is
// answered in Node — signing (SIWE personal_sign, eth_sendTransaction) with anvil dev key #0,
// everything else forwarded to the fork RPC. /api/upload is intercepted (no real IPFS pins).
//
// Flow: connect → network signature (SIWE chainId 4663) → buyWithETH → buy (pair asset) →
// sell → launch (CREATOR) → claim → launch (HOLDERS) → claimHolder → launch (BUYBACK) →
// executeBuyback → graduate (CREATOR token) → buy/sell on the v4 pool.
import { createRequire } from "node:module";
import { createPublicClient, createWalletClient, http, parseAbi, formatUnits, parseEther, hexToString, isHex } from "viem";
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
const curveAbi = parseAbi(["function graduated() view returns (bool)"]);
const factoryAbi = parseAbi(["function curveOf(address) view returns (address)"]);
const vaultAbi = parseAbi([
  "function creatorOwed(address) view returns (uint256)",
  "function buybackOwed(address) view returns (uint256)",
  "function pendingHolder(address,address) view returns (uint256)",
]);

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const results = [];
const signed = [];
let page;
const consoleErrors = [];

async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, s: ((Date.now() - t0) / 1000).toFixed(1) });
    log("PASS", name);
  } catch (e) {
    results.push({ name, ok: false, err: String(e?.message ?? e).slice(0, 300) });
    log("FAIL", name, String(e?.message ?? e).slice(0, 300));
    await page.screenshot({ path: `test/e2e-wallet/out/fail-${results.length}.png`, fullPage: true }).catch(() => {});
    throw e;
  }
}
const bal = (token) => pc.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [me.address] });
const assert = (c, m) => {
  if (!c) throw new Error("assert: " + m);
};

// ---- injected wallet ---------------------------------------------------------------
async function walletRpc(method, params) {
  switch (method) {
    case "eth_requestAccounts":
    case "eth_accounts":
      return [me.address];
    case "eth_chainId":
      return "0x" + (4663).toString(16);
    case "net_version":
      return "4663";
    case "wallet_switchEthereumChain":
      return Number(params?.[0]?.chainId) === 4663 ? null : { __err: true, code: 4902, message: "Unrecognized chain" };
    case "wallet_addEthereumChain":
      return null;
    case "personal_sign": {
      const [msg] = params;
      const text = isHex(msg) ? hexToString(msg) : msg;
      signed.push(text);
      return me.signMessage({ message: text });
    }
    case "eth_sendTransaction": {
      const tx = params[0];
      return wc.sendTransaction({
        to: tx.to,
        data: tx.data,
        value: tx.value ? BigInt(tx.value) : undefined,
        gas: tx.gas ? BigInt(tx.gas) : undefined,
      });
    }
    default:
      return pc.request({ method, params });
  }
}

const INJECT = () => {
  const listeners = {};
  const provider = {
    isMetaMask: true,
    isCourTestWallet: true,
    request: async ({ method, params }) => {
      const r = await window.__courWallet(method, params ?? []);
      if (r && r.__err) {
        const e = new Error(r.message);
        e.code = r.code;
        throw e;
      }
      return r;
    },
    on: (ev, cb) => {
      (listeners[ev] ||= []).push(cb);
    },
    removeListener: (ev, cb) => {
      listeners[ev] = (listeners[ev] || []).filter((x) => x !== cb);
    },
  };
  window.ethereum = provider;
  const announce = () =>
    window.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", {
        detail: Object.freeze({
          info: { uuid: "cour-test-wallet", name: "COUR Test Wallet", icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E", rdns: "fun.cour.testwallet" },
          provider,
        }),
      }),
    );
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
  try {
    localStorage.setItem("cour-risk-ok-v1", "1");
  } catch {}
};

// ---- UI helpers ----------------------------------------------------------------------
async function openToken(addr) {
  await page.goto(`${APP}/token/${addr}`, { waitUntil: "load" });
  await page.waitForSelector("[data-order-panel]", { timeout: 30_000 });
}

async function trade({ side, pay, amount, pct }) {
  await page.click(`.ord-side button[data-s="${side}"]`);
  if (side === "buy" && pay) {
    const cur = await page.getAttribute(".ap-btn", "data-pay");
    if (cur !== pay) await page.click(".ap-btn");
  }
  if (pct) await page.click(`.ord-pct button:has-text("${pct}")`);
  else await page.fill("#ordAmt", String(amount));
  await page.waitForSelector("[data-quote]", { timeout: 30_000 });
  const label = await page.textContent("#ordBtn");
  assert(/^(Buy|Sell) \$/.test(label ?? ""), `submit not ready: "${label}"`);
  await page.click("#ordBtn");
  const st = await page.waitForSelector('#ordStatus[data-phase="done"], #ordStatus[data-phase="error"]', { timeout: 180_000 });
  const phase = await st.getAttribute("data-phase");
  const text = await st.textContent();
  assert(phase === "done", `trade failed: ${text}`);
  assert(await page.$("#ordStatus a[data-tx-link]"), "explorer link missing");
  return text;
}

async function launch({ name, tick, mode, fee }) {
  await page.goto(`${APP}/create`, { waitUntil: "load" });
  await page.fill('input[placeholder="e.g. Nova Protocol"]', name);
  await page.fill('input[placeholder="$NOVA"]', tick);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles('input[type="file"]', { name: "logo.png", mimeType: "image/png", buffer: png });
  await page.click('button:has-text("Continue")');
  await page.waitForSelector('.ct-stepwrap[data-step="2"]');
  const selects = await page.$$(".ct-stepwrap[data-step='2'] select.ct-select");
  await selects[1].selectOption(String(mode));
  await page.$eval(".ct-range", (el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, fee);
  await page.click('button:has-text("Launch token")');
  await page.waitForSelector("#ctDone, .ct-err", { timeout: 180_000 });
  const err = await page.$(".ct-err");
  if (err) throw new Error("launch error: " + (await err.textContent()));
  await page.click('#ctDone button:has-text("View token")');
  await page.waitForURL(/\/token\/0x[0-9a-f]{40}/i, { timeout: 30_000 });
  const addr = page.url().split("/token/")[1].toLowerCase();
  await page.waitForSelector("[data-order-panel]", { timeout: 30_000 });
  log("launched", tick, addr);
  return addr;
}

async function feeAction(expectSel) {
  await page.waitForSelector(`[data-fee-card="token"][data-mode="${expectSel}"] [data-fee-action]:not([disabled])`, { timeout: 60_000 });
  await page.click(`[data-fee-card="token"] [data-fee-action]`);
  const st = await page.waitForSelector('[data-fee-status="done"], [data-fee-status="error"]', { timeout: 180_000 });
  const phase = await st.getAttribute("data-fee-status");
  assert(phase === "done", "fee action failed: " + (await st.textContent()));
}

const curveOf = (t) => pc.readContract({ address: deployment.factory, abi: factoryAbi, functionName: "curveOf", args: [t] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// anvil only mines on transactions; mainnet produces ~10 blocks/s. Mine one so block.timestamp
// reflects wall-clock time (e.g. after waiting out the 5 s anti-snipe window).
const mine = () => pc.request({ method: "evm_mine", params: [] });

// ---- run ------------------------------------------------------------------------------
(async () => {
  const { mkdirSync } = await import("node:fs");
  mkdirSync("test/e2e-wallet/out", { recursive: true });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.exposeFunction("__courWallet", async (m, p) => {
    try {
      return await walletRpc(m, p);
    } catch (e) {
      return { __err: true, code: e?.code ?? -32603, message: String(e?.shortMessage ?? e?.message ?? e) };
    }
  });
  await ctx.addInitScript(INJECT);
  let n = 0;
  await ctx.route("**/api/upload", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cid: `bafytestcid${++n}` }) }));
  page = await ctx.newPage();
  page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().slice(0, 200)));

  let creatorTok, holdersTok, buybackTok;
  try {
    await step("connect wallet", async () => {
      await openToken(CSMOKE);
      assert((await page.textContent("#ordBtn")) === "Connect wallet", "expected Connect wallet");
      await page.click("#ordBtn");
      await page.waitForFunction(() => document.querySelector("#ordBtn")?.textContent !== "Connect wallet", null, { timeout: 15_000 });
    });

    await step("network signature (SIWE on 4663 via network menu)", async () => {
      await page.click("#netChip");
      await page.click('.net-menu .net-o[data-k="robinhood"]');
      let me4663 = null;
      for (let i = 0; i < 60 && !(me4663 && me4663.chainId === 4663); i++) {
        await sleep(500);
        me4663 = await page.evaluate(() => fetch("/api/auth/me").then((r) => r.json()));
      }
      assert(me4663?.chainId === 4663 && me4663.address === me.address.toLowerCase(), "no session for (wallet, 4663): " + JSON.stringify(me4663));
      assert(signed.some((m) => /Chain ID: 4663/.test(m)), "SIWE message without chainId 4663");
      await page.click("#netChip"); // reopen to inspect the menu
      const elysium = await page.$('.net-menu .net-o[data-k="elysium"][aria-disabled="true"]');
      assert(elysium, "Elysium must be listed but disabled");
    });

    await step("buyWithETH (curve)", async () => {
      await page.keyboard.press("Escape");
      const b0 = await bal(CSMOKE);
      await trade({ side: "buy", pay: "native", amount: "0.02" });
      assert((await bal(CSMOKE)) > b0, "token balance did not increase");
    });

    await step("buy with pair asset NVDA (approve + buy)", async () => {
      const b0 = await bal(CSMOKE);
      const n0 = await bal(deployment.nvda);
      await trade({ side: "buy", pay: "pair", amount: "0.05" });
      assert((await bal(CSMOKE)) > b0, "token balance did not increase");
      assert((await bal(deployment.nvda)) < n0, "NVDA not spent");
    });

    await step("sell 50% (proceeds in NVDA)", async () => {
      const n0 = await bal(deployment.nvda);
      const t0 = await bal(CSMOKE);
      await trade({ side: "sell", pct: "50%" });
      assert((await bal(deployment.nvda)) > n0, "NVDA did not increase");
      assert((await bal(CSMOKE)) < t0, "tokens not sold");
    });

    await step("launch token (CREATOR mode, 2% fee)", async () => {
      creatorTok = await launch({ name: "E2E Creator", tick: "E2EC", mode: 0, fee: 2 });
      assert((await curveOf(creatorTok)) !== "0x0000000000000000000000000000000000000000", "no curve");
    });

    await step("claim creator fees", async () => {
      await sleep(6000);
      await mine(); // past the 5s anti-snipe window
      await openToken(creatorTok);
      await trade({ side: "buy", pay: "native", amount: "0.1" });
      const owed0 = await pc.readContract({ address: deployment.feeVault, abi: vaultAbi, functionName: "creatorOwed", args: [creatorTok] });
      assert(owed0 > 0n, "no creator fees accrued");
      const n0 = await bal(deployment.nvda);
      await feeAction(0);
      assert((await bal(deployment.nvda)) > n0, "claim paid nothing");
      const owed1 = await pc.readContract({ address: deployment.feeVault, abi: vaultAbi, functionName: "creatorOwed", args: [creatorTok] });
      assert(owed1 === 0n, "creatorOwed not cleared");
    });

    await step("launch HOLDERS token + claimHolder", async () => {
      holdersTok = await launch({ name: "E2E Holders", tick: "E2EH", mode: 1, fee: 5 });
      await sleep(6000);
      await mine();
      await openToken(holdersTok);
      await trade({ side: "buy", pay: "native", amount: "0.05" });
      await openToken(holdersTok);
      await trade({ side: "buy", pay: "native", amount: "0.05" });
      const p = await pc.readContract({ address: deployment.feeVault, abi: vaultAbi, functionName: "pendingHolder", args: [holdersTok, me.address] });
      assert(p > 0n, "no holder rewards pending");
      await openToken(holdersTok);
      const n0 = await bal(deployment.nvda);
      await feeAction(1);
      assert((await bal(deployment.nvda)) > n0, "claimHolder paid nothing");
    });

    await step("launch BUYBACK token + executeBuyback", async () => {
      buybackTok = await launch({ name: "E2E Buyback", tick: "E2EB", mode: 2, fee: 10 });
      await sleep(6000);
      await mine();
      await openToken(buybackTok);
      await trade({ side: "buy", pay: "native", amount: "4" }); // 2% cap of curve liquidity must exceed the $50 minimum
      const o0 = await pc.readContract({ address: deployment.feeVault, abi: vaultAbi, functionName: "buybackOwed", args: [buybackTok] });
      assert(o0 > 0n, "no buyback balance");
      await openToken(buybackTok);
      const t0 = await bal(buybackTok);
      await feeAction(2);
      const o1 = await pc.readContract({ address: deployment.feeVault, abi: vaultAbi, functionName: "buybackOwed", args: [buybackTok] });
      assert(o1 < o0, "buybackOwed did not decrease");
      assert((await bal(buybackTok)) > t0, "BUYBACK mode should send bought tokens to the fee recipient");
    });

    await step("graduate CREATOR token (buy through the curve end)", async () => {
      await openToken(creatorTok);
      await trade({ side: "buy", pay: "native", amount: "12" });
      const curve = await curveOf(creatorTok);
      assert(await pc.readContract({ address: curve, abi: curveAbi, functionName: "graduated" }), "not graduated");
    });

    await step("buy + sell on the v4 pool (graduated)", async () => {
      await openToken(creatorTok);
      await page.waitForFunction(() => /Uniswap v4 pool/.test(document.querySelector(".rt-meta")?.textContent ?? ""), null, { timeout: 30_000 });
      const t0 = await bal(creatorTok);
      await trade({ side: "buy", pay: "native", amount: "0.05" });
      assert((await bal(creatorTok)) > t0, "pool buy failed");
      const n0 = await bal(deployment.nvda);
      await trade({ side: "sell", pct: "25%" });
      assert((await bal(deployment.nvda)) > n0, "pool sell paid nothing");
    });
  } catch {
    /* reported below */
  } finally {
    await browser.close();
    const jsErr = consoleErrors.filter((e) => !/Failed to load resource|status of 4\d\d|favicon/.test(e));
    console.log("\n=== RESULTS ===");
    for (const r of results) console.log(r.ok ? "PASS" : "FAIL", r.name, r.ok ? `(${r.s}s)` : r.err);
    console.log("SIWE signatures:", signed.length, "| JS console errors:", jsErr.length);
    for (const e of jsErr.slice(0, 10)) console.log("  ", e);
    const all = results.length === 11 && results.every((r) => r.ok);
    console.log(all ? "\nALL PASS" : "\nFAILED");
    process.exit(all ? 0 : 1);
  }
})();
