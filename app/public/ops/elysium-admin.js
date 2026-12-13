
var CFG = /*CFG*/{"chainId":99901,"explorer":"https://elysium.kinetiq.xyz/explorer","factory":"0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10","priceReader":"0xB95A3c6296ffb228EC4ce825F29F4CC3D4ACD006","pairs":[{"symbol":"WHYPE","asset":"0xba876237b0f021a6c6d852d6c26e107997cc5e81"},{"symbol":"KNTQ","asset":"0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0"},{"symbol":"wNVDAx","asset":"0x11265018bf2d5a99fb71efae73ad670203c1df44"},{"symbol":"wSPYx","asset":"0x437c847644ff22cbcf0ea56896aa25504aad93b4"},{"symbol":"wQQQx","asset":"0x9039ebd84ee2a0e198eb265e692390762995872c"},{"symbol":"EQQQQ","asset":"0x6c4a8a4712c8deb7d14b97a35c6e96d2e83ae1b7"},{"symbol":"EQSPY","asset":"0xacc8303c19a7d686339304405e0519fc14f90b87"},{"symbol":"EQNVDA","asset":"0x5ceff5c7316067b81b537a9ae011d6882f0a558a"},{"symbol":"EQTSLA","asset":"0x7559191f12413d122493fe43de6d0b4544c6579f"},{"symbol":"EQAAPL","asset":"0x60f8bf68d4b85cb9079fe68742edad328d35f004"},{"symbol":"EQGOOG","asset":"0x3adb8e7a4eda0a1581b59aa168aa5dbcb2880f51"},{"symbol":"EQMETA","asset":"0x6a62e27ea23a933990e3b444cc23809314e9991b"},{"symbol":"EQMSFT","asset":"0x05a297057bc92cea0259d87901a65284e2e32026"},{"symbol":"EQAMZN","asset":"0xa98485140bc6d87c74b5fd59d11f086221cef0bc"},{"symbol":"EQMU","asset":"0x85854e22a602fff395240d0739d42e51f542018a"},{"symbol":"EQSPCX","asset":"0x8264c91cedfe6cc078116083d5a3e198c16b1898"},{"symbol":"EQANT","asset":"0x529f5b123d6782f0a09f59587bc87d86adc65652"}]}/*END*/;
var HEX = "0x" + CFG.chainId.toString(16), eth = window.ethereum, me = null;
function $(i) { return document.getElementById(i); }
function say(t, bad) { $("msg").textContent = t; $("msg").className = bad ? "bad" : "m"; }
function w(x) { return String(x).replace(/^0x/, "").toLowerCase().padStart(64, "0"); }
// selectors (cast sig)
var SEL = { setStock: "0xcc56c02e", stockAllowed: "0xc4c8d1ee", stockUsd: "0x48e18159", refLiquidityUsd: "0x640d600d", setFrozen: "0xac869cd8", routeOf: "0x988c8dcb", setCrossCheck: "0xf92612d5", setLaunchesPaused: "0x618701e5", launchesPaused: "0x3bc340c2", claimPlatform: "0x8c28ea4d", platformOwed: "0x240b9586" };
var FEE_VAULT = CFG.feeVault || "0x4f07776ccca39C37263f903F817b6F207538BB7D"; // cast sig
function setStockData(a, on) { return SEL.setStock + w(a) + w(on ? 1 : 0) + w(0) + w(0); }
async function call(to, data, from) { return eth.request({ method: "eth_call", params: [{ from: from || undefined, to: to, data: data }, "latest"] }); }
async function ensureChain() {
  if (parseInt(await eth.request({ method: "eth_chainId" }), 16) === CFG.chainId) return;
  try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HEX }] }); }
  catch (e) { if (e && (e.code === 4902 || /unrecognized|not added|unknown/i.test(e.message))) await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: HEX, chainName: "Elysium", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: ["https://rpc.elysium.kinetiq.xyz"], blockExplorerUrls: [CFG.explorer] }] }); else throw e; }
}
function action(host, label, to, data, after) {
  var d = document.createElement("div"); d.className = "row";
  d.innerHTML = '<span></span><span><button class="g">Simulate</button> <button disabled>Send</button></span>';
  d.firstChild.textContent = label; host.appendChild(d);
  var det = document.createElement("details"); det.innerHTML = "<summary><small>calldata</small></summary><code></code>"; det.lastChild.textContent = "to " + to + "\n" + data; host.appendChild(det);
  var sim = d.querySelector(".g"), send = d.querySelector("button:not(.g)");
  sim.onclick = async function () {
    if (!me) return say("Connect first.", true);
    try { await ensureChain(); await call(to, data, me); send.disabled = false; say("Simulation OK: " + label); }
    catch (e) { send.disabled = true; say("Simulation reverted: " + (e && (e.data && e.data.message || e.message) || e), true); }
  };
  send.onclick = async function () {
    send.disabled = true; send.textContent = "Confirm…";
    try {
      var tx = await eth.request({ method: "eth_sendTransaction", params: [{ from: me, to: to, data: data }] });
      say("Sent " + label + ": " + tx); send.textContent = "Pending…";
      for (var k = 0; k < 60; k++) { var r = await eth.request({ method: "eth_getTransactionReceipt", params: [tx] }); if (r) { say((r.status === "0x1" ? "Done " : "REVERTED ") + label + " — " + CFG.explorer + "/tx/" + tx, r.status !== "0x1"); break; } await new Promise(function (s) { setTimeout(s, 1500); }); }
      send.textContent = "Send"; if (after) after();
    } catch (e) { send.disabled = false; send.textContent = "Send"; say(e && e.code === 4001 ? "You cancelled it." : "Failed: " + (e && e.message || e), true); }
  };
}
// emergency, all launches: Factory.setLaunchesPaused (trading on existing curves/pools never stops)
async function renderOther() {
  var o = $("other"); if (!o) return; o.innerHTML = "";
  var paused = false; try { paused = BigInt(await call(CFG.factory, SEL.launchesPaused)) === 1n; } catch (e) {}
  var c = document.createElement("div"); c.className = "card"; o.appendChild(c);
  var h = document.createElement("div"); h.innerHTML = "<b>New launches</b><br><small></small>"; h.children[2].textContent = paused ? "PAUSED — nobody can launch a token" : "open"; c.appendChild(h);
  action(c, (paused ? "Resume" : "Pause") + " all new launches (emergency)", CFG.factory, SEL.setLaunchesPaused + w(paused ? 0 : 1), renderOther);
  // protocol fees: 20 % of every fee accrues per pair asset in FeeVault.platformOwed; claimPlatform
  // sends it to the treasury (= owner). Anyone may call it; the money always goes to the treasury.
  var c2 = document.createElement("div"); c2.className = "card"; o.appendChild(c2);
  var h2 = document.createElement("div"); h2.innerHTML = "<b>Protocol fees (FeeVault → treasury)</b>"; c2.appendChild(h2);
  for (var i = 0; i < CFG.pairs.length; i++) {
    var p = CFG.pairs[i], owed = 0n;
    try { owed = BigInt(await call(FEE_VAULT, SEL.platformOwed + w(p.asset))); } catch (e) {}
    if (owed === 0n) continue;
    var dec = p.decimals || (/^EQ/.test(p.symbol) ? 8 : 18), amt = (Number(owed) / Math.pow(10, dec)).toPrecision(6);
    action(c2, "Claim " + amt + " " + p.symbol + " to treasury", FEE_VAULT, SEL.claimPlatform + w(p.asset), renderOther);
  }
  if (c2.children.length === 1) { var n = document.createElement("small"); n.textContent = "Nothing to claim yet."; c2.appendChild(n); }
}
async function render() {
  renderOther();
  var host = $("pairs"); host.innerHTML = "";
  for (var i = 0; i < CFG.pairs.length; i++) {
    var p = CFG.pairs[i], c = document.createElement("div"); c.className = "card"; host.appendChild(c);
    var on = false, px = "—", dep = "—", frozen = false, cross = false, has2 = false;
    try { var ro = await call(CFG.priceReader, SEL.routeOf + w(p.asset)); frozen = BigInt("0x" + ro.slice(66, 130)) === 1n; cross = BigInt("0x" + ro.slice(130, 194)) === 1n; has2 = !/^0+$/.test(ro.slice(2 + 64 * 8, 2 + 64 * 9)); } catch (e) {}
    try { on = BigInt(await call(CFG.factory, SEL.stockAllowed + w(p.asset))) === 1n; } catch (e) {}
    try { var r = await call(CFG.priceReader, SEL.stockUsd + w(p.asset)); px = "$" + (Number(BigInt("0x" + r.slice(2, 66))) / 1e18).toFixed(4); } catch (e) { px = "not ready (keeper / guard)"; }
    try { dep = "$" + Number(BigInt(await call(CFG.priceReader, SEL.refLiquidityUsd + w(p.asset)))).toLocaleString("en-US"); } catch (e) {}
    var h = document.createElement("div"); h.innerHTML = "<b></b> <small></small><br><small></small>";
    h.children[0].textContent = p.symbol; h.children[1].textContent = p.asset;
    h.children[3].textContent = "status: " + (on ? "ACTIVE" : "off") + (frozen ? " · FROZEN (price)" : "") + (has2 ? (cross ? " · cross-check ON" : " · cross-check OFF") : "") + " · price " + px + " · depth " + dep;
    c.appendChild(h);
    action(c, (on ? "Disable " : "Activate ") + p.symbol, CFG.factory, setStockData(p.asset, !on), render);
    action(c, (frozen ? "Unfreeze " : "Freeze ") + p.symbol + " price", CFG.priceReader, SEL.setFrozen + w(p.asset) + w(frozen ? 0 : 1), render);
    if (has2) action(c, "Cross-check " + (cross ? "OFF" : "ON") + " for " + p.symbol, CFG.priceReader, SEL.setCrossCheck + w(p.asset) + w(cross ? 0 : 1), render);
  }
}
$("cn").onclick = async function () {
  if (!eth) return say("No wallet found. Open this file in a browser with MetaMask.", true);
  try {
    me = String((await eth.request({ method: "eth_requestAccounts" }))[0]).toLowerCase();
    await ensureChain(); $("me").textContent = me; $("st").textContent = "Elysium (" + CFG.chainId + ") · factory " + CFG.factory; $("cn").textContent = "Refresh";
    await render();
  } catch (e) { say("Couldn't connect: " + (e && e.message || e), true); }
};
