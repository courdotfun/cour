/* COUR v8 data bridge (docs/V8_PORT_MAP.md).
 * Loaded in <head> before any v8 script. v8's render code is untouched; the seams in
 * scripts/extract-v8-doc.mjs point v8's fake data at these functions instead.
 * Data comes from window.__V8DATA__ (server-injected, real: indexer + chain) and is kept
 * fresh by polling our own API (same origin only). Never invents a number. */
(function () {
  var D = window.__V8DATA__ || { tokens: [], stocks: [], topUsers: [], nativeUsd: null };

  // stock maps are created ONCE and mutated in place, so v8's STOCK_PX / STOCK_CHG / STOCK_NAME
  // (which hold these same objects) see every refresh.
  var PX = {}, CHG = {}, NAMES = {}, HIST = {}, SYMS = [];
  function loadStocks(list) {
    (list || []).forEach(function (s) {
      if (s.priceUsd == null) return;
      if (SYMS.indexOf(s.sym) < 0) SYMS.push(s.sym);
      PX[s.sym] = s.priceUsd;
      CHG[s.sym] = s.chg24h; // null → v8 chg() falls back to the real snapshot history
      NAMES[s.sym] = s.name;
      if (s.hist && s.hist.length) HIST[s.sym] = s.hist.slice();
    });
  }
  loadStocks(D.stocks);

  function short(a) { return a.slice(0, 6) + "…" + a.slice(-4); }

  window.__V8BRIDGE__ = {
    data: D,
    /** v8 `const tokens` — real COUR tokens in v8's token shape (lib/live/map.ts UiToken). */
    tokens: function () { return (D.tokens || []).slice(); },
    stockSyms: function () { return SYMS; },
    stockPx: function () { return PX; },
    stockChg: function () { return CHG; },
    stockNames: function () { return NAMES; },
    /** v8 EX.hist[s]: real hourly closes; with no history yet, the real current price (flat). */
    stockHist: function (s) {
      var h = HIST[s];
      if (h && h.length >= 2) { h = h.slice(); h[h.length - 1] = PX[s]; return h; }
      return [PX[s], PX[s]];
    },
    nativeUsd: function () { return D.nativeUsd || 0; },
    /** v8 news items {cat,title,src}: no real feed configured yet → empty. */
    news: function () { return []; },
    /** v8 top movers {t,p,c}: stocks with a real price AND a real 24h change, biggest movers first. */
    movers: function () {
      return SYMS.filter(function (s) { return CHG[s] != null && PX[s] != null; })
        .sort(function (a, b) { return Math.abs(CHG[b]) - Math.abs(CHG[a]); })
        .slice(0, 6).map(function (s) { return { t: s, p: PX[s], c: CHG[s] }; });
    },
    /** v8 top-users rows {full,a,v,t,port,joined,pnl,n}; real 24h volume + trades. Fields the
     *  indexer doesn't have yet (portfolio, joined, pnl) are left empty, not invented. */
    topUsers: function () {
      return (D.topUsers || []).map(function (u) {
        return { full: u.address, a: short(u.address), v: Math.round(u.volumeUsd), t: u.tradeCount, port: 0, joined: "", pnl: null, n: u.name || short(u.address) };
      });
    },
  };

  // ---- live toasts: real indexer events only (launches, graduations, buys ≥ $1K) ----
  // v8's own show() renders them; this only replaces its random POOL generator.
  var liveSubs = [], seen = {}, queue = [], since = Math.floor(Date.now() / 1000);
  function hueOf(a) { var h = 0; for (var i = 2; i < a.length; i++) h = (h * 31 + a.charCodeAt(i)) % 360; return h; }
  function safe(s) { return String(s || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 16).toUpperCase(); }
  function usdShort(n) { return n >= 1e6 ? "$" + (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? "$" + (n / 1e3).toFixed(1) + "K" : "$" + Math.round(n); }
  function ix(p) { return fetch("/api/ix" + p).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  function add(id, e) { if (seen[id]) return; seen[id] = 1; queue.push(e); }
  function pollEvents() {
    if (document.hidden) return;
    Promise.all([ix("/tokens?filter=new&limit=10"), ix("/tokens?filter=graduated&limit=10"), ix("/trades?limit=30")]).then(function (r) {
      var fresh = (r[0] && r[0].tokens) || [], grad = (r[1] && r[1].tokens) || [], trades = (r[2] && r[2].trades) || [], sym = {};
      fresh.concat(grad).forEach(function (t) { sym[String(t.address).toLowerCase()] = safe(t.symbol); });
      fresh.forEach(function (t) { if (t.launchedAt > since) { var k = safe(t.symbol) || "TOKEN"; add("l:" + t.address, { cat: "newtoken", tick: k, hue: hueOf(t.address), msg: "New launch: <b>$" + k + "</b>" }); } });
      grad.forEach(function (t) { if (t.graduatedAt && t.graduatedAt > since) { var k = safe(t.symbol) || "TOKEN"; add("g:" + t.address, { cat: "grad", tick: k, hue: hueOf(t.address), msg: "<b>$" + k + "</b> just graduated" }); } });
      trades.forEach(function (tr) {
        if (tr.ts <= since || tr.side !== "buy" || tr.priceUsd == null) return;
        var usd = (Number(tr.tokenAmount) / 1e18) * tr.priceUsd; if (usd < 1000) return;
        var k = sym[String(tr.token).toLowerCase()];
        add("w:" + tr.id, { cat: "whale", msg: "Whale bought <b>" + usdShort(usd) + (k ? " $" + k : "") + "</b>" });
      });
    });
  }
  setTimeout(pollEvents, 1500); setInterval(pollEvents, 15000);
  setInterval(function () { var e = queue.shift(); if (e) liveSubs.forEach(function (f) { try { f(e); } catch (x) {} }); }, 1500);
  window.__V8BRIDGE__.onLiveEvent = function (f) { liveSubs.push(f); };

  // =====================================================================
  // WALLET — real implementation of v8's own adapter (EON_WALLET connect/disconnect/send/swap)
  // One click, no signature (decision K4). EIP-6963 discovery + injected window.ethereum
  // (wallet in-app browsers). Phones without an injected wallet get a deep link into the app.
  // =====================================================================
  var PROVS = [], cur = null, CHAIN = 4663;
  window.addEventListener("eip6963:announceProvider", function (e) { if (e && e.detail && e.detail.provider) PROVS.push(e.detail); });
  try { window.dispatchEvent(new Event("eip6963:requestProvider")); } catch (x) {}
  function isMobile() { return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent); }
  function pick(via) {
    var v = String(via || "").toLowerCase().split(" ")[0];
    for (var i = 0; i < PROVS.length; i++) if (String(PROVS[i].info && PROVS[i].info.name).toLowerCase().indexOf(v) >= 0) return PROVS[i].provider;
    if (window.ethereum) return window.ethereum; // MetaMask / Bitget / Trust / OKX / Rabby in-app or extension
    return PROVS.length ? PROVS[0].provider : null;
  }
  function err(msg) { var e = new Error(msg); e.friendly = true; return e; }
  function deepLink(via) {
    var url = location.host + location.pathname + location.hash;
    if (/coinbase/i.test(via)) return "https://go.cb-w.com/dapp?cb_url=" + encodeURIComponent(location.href);
    return "https://metamask.app.link/dapp/" + url;
  }
  function friendly(e, what) {
    if (e && e.friendly) return e.message;
    var m = String((e && (e.shortMessage || e.message)) || e || "");
    try { console.error("[cour] " + what, e); } catch (x) {}
    if ((e && e.code === 4001) || /reject|denied|cancel/i.test(m)) return "You cancelled it in your wallet.";
    if (/insufficient funds/i.test(m)) return "Not enough ETH for this transaction and gas.";
    return what + " didn't go through. Please try again.";
  }
  window.__V8BRIDGE__.friendly = friendly;

  async function ensureChain(p) {
    var hex = "0x" + CHAIN.toString(16);
    var now = await p.request({ method: "eth_chainId" });
    if (parseInt(now, 16) === CHAIN) return;
    try { await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
    catch (e) {
      if (e && (e.code === 4902 || /unrecognized|not added|unknown chain/i.test(String(e.message)))) {
        await p.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex, chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robin.etherscan.io"] }] });
      } else throw e;
    }
  }
  window.__V8BRIDGE__.ensureChain = function () { if (!cur) return Promise.reject(err("Connect your wallet first.")); return ensureChain(cur); };
  window.__V8BRIDGE__.provider = function () { return cur; };

  function W() { return window.EON_W; }
  async function loadBalances() {
    var w = W(); if (!w || !w.connected || !w.addr) return;
    var a = w.addr.toLowerCase();
    var r = await Promise.all([
      fetch("/api/balances?address=" + a + "&chain=" + CHAIN, { cache: "no-store" }).then(function (x) { return x.ok ? x.json() : null; }).catch(function () { return null; }),
      fetch("/api/ix/portfolio/" + a, { cache: "no-store" }).then(function (x) { return x.ok ? x.json() : null; }).catch(function () { return null; }),
    ]);
    var b = r[0], pf = r[1];
    if (b && b.native) w.cash.ETH = b.native.balance || 0;
    if (b && b.pairAssets) b.pairAssets.forEach(function (s) { w.stocks[s.symbol] = s.balance || 0; });
    var H = window._holdings;
    if (H && pf && pf.positions) {
      Object.keys(H).forEach(function (k) { delete H[k]; });
      var toks = D.tokens || [];
      pf.positions.forEach(function (p) {
        var t = null; for (var i = 0; i < toks.length; i++) if (String(toks[i].address).toLowerCase() === String(p.token).toLowerCase()) t = toks[i];
        if (t && p.balanceWhole > 0) H[t.tick] = { tok: t, qty: p.balanceWhole, eth: D.nativeUsd ? (p.valueUsd || 0) / D.nativeUsd : 0 };
      });
    }
    if (window.pfRefresh) window.pfRefresh();
    if (window.render && document.getElementById("home") && document.getElementById("home").classList.contains("active")) window.render();
  }
  window.__V8BRIDGE__.refreshBalances = loadBalances;

  function attach(p) {
    if (cur === p || !p || !p.on) { cur = p; return; }
    cur = p;
    p.on("accountsChanged", function (acc) {
      var w = W(); if (!w) return;
      if (!acc || !acc.length) { w.connected = false; w.addr = ""; if (window.pfRefresh) window.pfRefresh(); return; }
      w.addr = acc[0]; loadBalances();
    });
    p.on("chainChanged", function () { loadBalances(); });
  }

  window.__V8BRIDGE__.wallet = {
    connect: async function (via) {
      if (/smart wallet/i.test(via)) throw err("Email & Google sign-in is coming soon. Use a wallet app for now.");
      if (/walletconnect/i.test(via) && !window.ethereum) throw err("WalletConnect is coming soon. Open cour.fun in your wallet app's browser for now.");
      var p = pick(via);
      if (!p) {
        if (isMobile()) { location.href = deepLink(via); throw err("Opening " + via + "…"); }
        throw err("No wallet found. Install MetaMask or open cour.fun in your wallet app.");
      }
      var acc = await p.request({ method: "eth_requestAccounts" });
      if (!acc || !acc.length) throw err("No account was shared.");
      attach(p);
      try { localStorage.setItem("cour-wallet-via", via); } catch (x) {}
      setTimeout(loadBalances, 50);
      return { addr: acc[0], via: via };
    },
    disconnect: function () { try { localStorage.removeItem("cour-wallet-via"); } catch (x) {} return Promise.resolve(); },
    send: function () { return Promise.reject(err("Sending from COUR is coming in the next update.")); },
    swap: function () { return Promise.reject(err("Swaps from the wallet modal are coming in the next update.")); },
  };

  // silent reconnect (no prompt): a wallet that already shared an account with cour.fun
  window.addEventListener("load", function () {
    setTimeout(function () {
      var via = null; try { via = localStorage.getItem("cour-wallet-via"); } catch (x) {}
      var p = pick(via || "");
      if (!p || !via) return;
      p.request({ method: "eth_accounts" }).then(function (acc) {
        var w = W(); if (!acc || !acc.length || !w) return;
        attach(p); w.connected = true; w.via = via; w.addr = acc[0];
        loadBalances();
      }).catch(function () {});
    }, 300);
  });
  window.addEventListener("cour:tx-done", function () { loadBalances(); });
  setInterval(function () { if (!document.hidden) loadBalances(); }, 30000);

  // keep stock prices live: /api/stocks is the same 60 s-cached on-chain read the server used
  setInterval(function () {
    if (document.hidden) return;
    fetch("/api/stocks", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.stocks) loadStocks(j.stocks); })
      .catch(function () {});
  }, 30000);
})();
