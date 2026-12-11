
var CHAIN = 99901, HEX = "0x" + CHAIN.toString(16), EXP = "https://elysium.kinetiq.xyz/explorer";
var C = [ // deployments/99901.json (final set)
  ["COURFactory", "0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10"],
  ["COURPriceReaderV4", "0xB95A3c6296ffb228EC4ce825F29F4CC3D4ACD006"],
  ["COURFeeVault", "0x4f07776ccca39C37263f903F817b6F207538BB7D"],
  ["COURRouter", "0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6"]];
var eth = window.ethereum, me = null;
function $(i) { return document.getElementById(i); }
function addr(h) { return "0x" + String(h || "").slice(-40); }
function say(t, bad) { $("msg").textContent = t; $("msg").className = bad ? "bad" : "m"; }
async function call(to, sel) { return addr(await eth.request({ method: "eth_call", params: [{ to: to, data: sel }, "latest"] })); }
async function ensureChain() {
  var id = parseInt(await eth.request({ method: "eth_chainId" }), 16);
  if (id === CHAIN) return;
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HEX }] }); }
  catch (e) {
    if (e && (e.code === 4902 || /unrecognized|not added|unknown/i.test(e.message)))
      await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: HEX, chainName: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: ["https://rpc.elysium.kinetiq.xyz"], blockExplorerUrls: [EXP] }] });
    else throw e;
  }
}
async function render() {
  var h = "";
  for (var i = 0; i < C.length; i++) {
    var o = await call(C[i][1], "0x8da5cb5b"), p = await call(C[i][1], "0xe30c3978");
    var mine = me && o.toLowerCase() === me, pend = me && p.toLowerCase() === me;
    h += '<div class="card"><div class="row"><div><b>' + C[i][0] + '</b> <a target="_blank" rel="noopener" href="' + EXP + "/address/" + C[i][1] + '">' + C[i][1].slice(0, 10) + "…</a><br>"
      + '<small>owner <code>' + o + '</code><br>pending <code>' + p + "</code></small></div>"
      + (mine ? '<span class="ok">✓ you own it</span>' : '<button data-i="' + i + '"' + (pend ? "" : " disabled title=\"your address is not the pending owner\"") + ">Accept</button>") + "</div></div>";
  }
  $("list").innerHTML = h;
  [].forEach.call(document.querySelectorAll("[data-i]"), function (b) { b.onclick = function () { accept(+b.getAttribute("data-i"), b); }; });
}
async function accept(i, b) {
  b.disabled = true; b.textContent = "Confirm in MetaMask…";
  try {
    await ensureChain();
    var tx = await eth.request({ method: "eth_sendTransaction", params: [{ from: me, to: C[i][1], data: "0x79ba5097" }] });
    b.textContent = "Pending…"; say("Sent " + C[i][0] + ": " + tx);
    for (var k = 0; k < 60; k++) { var r = await eth.request({ method: "eth_getTransactionReceipt", params: [tx] }); if (r) { if (r.status !== "0x1") throw new Error("reverted"); break; } await new Promise(function (s) { setTimeout(s, 1500); }); }
    say(C[i][0] + " accepted. Tx: " + tx); await render();
  } catch (e) { b.disabled = false; b.textContent = "Accept"; say((e && e.code === 4001) ? "You cancelled it." : "Failed: " + (e && e.message || e), true); }
}
$("cn").onclick = async function () {
  if (!eth) { say("No wallet found. Open this file in a browser with MetaMask.", true); return; }
  try {
    me = String((await eth.request({ method: "eth_requestAccounts" }))[0]).toLowerCase();
    await ensureChain();
    $("me").textContent = me; $("net").textContent = "Elysium (" + CHAIN + ")"; $("cn").textContent = "Refresh";
    await render();
  } catch (e) { say("Couldn't connect: " + (e && e.message || e), true); }
};
