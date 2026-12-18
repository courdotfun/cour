// Drives the REAL script/owner/admin.html buttons against an Elysium MAINNET FORK (never mainnet, no keys):
//   anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8549
//   FORK_RPC=http://127.0.0.1:8549 [LAUNCHER=0x…] node script/owner/test/admin-cour.fork.mjs
// A minimal DOM stub + a fake window.ethereum that forwards to the fork (accounts impersonated on the fork only).
// Go-live order through the page: Open (owner) → Approve 0.01 KNTQ (launcher) → type COUR → Simulate → Launch → Pause.
import { readFileSync } from "node:fs";

const RPC = process.env.FORK_RPC || "http://127.0.0.1:8549";
const OWNER = "0xbfd4f1e813a0287918517e2f8f2b57884bd7c488";
const LAUNCHER = (process.env.LAUNCHER || OWNER).toLowerCase();
const FACTORY = "0x23f305446f8bd8bff71d556f0d8c48237ef6c3fd";
const KNTQ = "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0";
let id = 0;
async function call(method, params = []) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
  const j = await r.json();
  if (j.error) { const e = new Error(j.error.message); e.data = j.error.data; throw e; }
  return j.result;
}

// ── DOM stub
const els = new Map();
function el(tag = "div") {
  const o = { tag, children: [], textContent: "", value: "", disabled: false, className: "", style: {}, dataset: {}, onclick: null, oninput: null, innerHTML: "",
    appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); }, setAttribute() {}, addEventListener() {}, querySelector() { return null; } };
  return o;
}
globalThis.document = { getElementById: (k) => { if (!els.has(k)) els.set(k, el()); return els.get(k); }, createElement: (t) => el(t), querySelector: () => null, addEventListener() {} };
let current = OWNER;
globalThis.window = globalThis;
window.ethereum = {
  request: async ({ method, params }) => {
    if (method === "eth_requestAccounts" || method === "eth_accounts") return [current];
    if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null;
    if (method === "eth_chainId") return "0x1863d";
    if (method === "eth_sendTransaction") { await call("anvil_impersonateAccount", [params[0].from]); return call("eth_sendTransaction", params); }
    return call(method, params);
  },
};
globalThis.alert = () => {}; globalThis.confirm = () => true;

const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
const script = /<script>([\s\S]*)<\/script>/.exec(html)[1];
new Function(script)();
const $ = (k) => document.getElementById(k);
const logText = (k) => $(k).children.map((c) => c.textContent).join("\n");
const until = async (f, ms = 60000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 300)); } };
let fails = 0;
const ok = (n, c, i) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i ? " — " + i : ""}`); };

if ((await call("eth_chainId")) !== "0x1863d") throw new Error("not an Elysium fork");
await call("anvil_setBalance", [OWNER, "0xDE0B6B3A7640000"]);
if (LAUNCHER !== OWNER) {
  await call("anvil_setBalance", [LAUNCHER, "0xB1A2BC2EC50000"]); // 0.05 HYPE gas (fork only)
  await call("anvil_impersonateAccount", [OWNER]);
  const data = "0xa9059cbb" + LAUNCHER.slice(2).padStart(64, "0") + (10n ** 16n).toString(16).padStart(64, "0");
  await call("eth_sendTransaction", [{ from: OWNER, to: KNTQ, data }]);
}

// 1. owner connects, opens launches via the page
current = OWNER;
await $("connect").onclick();
await until(async () => $("npaused").textContent.startsWith("true"));
ok("page reads launchesPaused = true", true);
current = LAUNCHER;
await $("cRefresh").onclick();
$("cConfirm").value = "COUR"; $("cConfirm").oninput();
ok("launch locked until approve (Simulate disabled with 0 approval)", $("cSim").disabled === true && $("cApprove").disabled === false, $("cKntq").textContent);
// simulate while paused must explain
current = OWNER; $("openConfirm").value = "OPEN"; $("openConfirm").oninput?.();
await $("openSim").onclick(); await $("openSend").onclick();
await until(async () => $("npaused").textContent.startsWith("false"));
ok("Open via page → launchesPaused = false", true);

// 2. launcher approves 0.01 KNTQ, simulates, launches
current = LAUNCHER;
await $("cRefresh").onclick();
await $("cApprove").onclick();
ok("Approve 0.01 KNTQ via page", /approved 0\.0100/.test($("cKntq").textContent), $("cKntq").textContent);
$("cConfirm").value = "COUR"; $("cConfirm").oninput();
await $("cSim").onclick();
const predicted = $("cAddr").textContent;
ok("Simulate shows the token address", /^0x[0-9a-fA-F]{40}$/.test(predicted), predicted);
await $("cSend").onclick();
const code = await call("eth_getCode", [predicted, "latest"]);
ok("Launch via page → $COUR deployed at the simulated address", code && code !== "0x", logText("clog").split("\n").filter((l) => /Confirmed|FAILED|Next/.test(l)).join(" | "));
const td = await call("eth_call", [{ to: "0x9f4ad4f0bcfdd17f8015366f3c869a0944c1dcee", data: "0x27e45c2c" + predicted.slice(2).toLowerCase().padStart(64, "0") }, "latest"]).catch(() => null);
ok("FeeVault.tokenData: fee recipient = treasury, mode CREATOR", !!td && td.slice(2 + 64 * 2 + 24, 2 + 64 * 3).toLowerCase() === OWNER.slice(2) && BigInt("0x" + td.slice(2 + 64 * 4, 2 + 64 * 5)) === 0n);
// second simulate → "already launched"
$("cConfirm").value = "COUR"; $("cConfirm").oninput();
await call("anvil_impersonateAccount", [LAUNCHER]);
await $("cRefresh").onclick();

// 3. owner pauses again via the page
current = OWNER;
await $("nRefresh").onclick();
await $("pauseSim").onclick(); await $("pauseSend").onclick();
await until(async () => $("npaused").textContent.startsWith("true"));
ok("Pause via page → launchesPaused = true", true);
console.log("\nclog:\n" + logText("clog"));
console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
