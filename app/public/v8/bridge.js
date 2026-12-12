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
    /** logos sit on black plates: an SVG drawn in black (Apple, Amazon) is redrawn in white */
    onDark: function (uri) {
      var P = "data:image/svg+xml;base64,";
      if (typeof uri !== "string" || uri.indexOf(P) !== 0) return uri;
      try {
        var svg = atob(uri.slice(P.length));
        svg = svg.replace(/fill="#(000|000000|050606|111|111111|1e1f24)"/gi, 'fill="#fff"');
        if (!/<svg[^>]*\sfill=/.test(svg)) svg = svg.replace(/<svg/, '<svg fill="#fff"');
        return P + btoa(svg);
      } catch (e) { return uri; }
    },
    /** pair assets that are crypto, not equity exposure (labels/copy only) */
    isCrypto: function (s) { return s === "WHYPE" || s === "HYPE" || s === "KNTQ"; },
    /** logo per pair asset: "/assets/logos/…" or "@KEY" = reuse v9's own LOGOS[KEY] (company logos) */
    logoMap: function () {
      var L = "/assets/logos/";
      return { WHYPE: L + "hype.svg", HYPE: L + "hype.svg", KNTQ: L + "kntq.svg",
        wNVDAx: L + "nvdax.png", wSPYx: L + "spyx.png", wQQQx: L + "qqqx.png",
        EQNVDA: "@NVDA", EQTSLA: "@TSLA", EQAAPL: "@AAPL", EQGOOG: "@GOOGL", EQMETA: "@META", EQMSFT: "@MSFT", EQAMZN: "@AMZN",
        EQMU: L + "mu.svg", EQSPCX: L + "spcx.svg", EQANT: L + "ant.svg", EQSPY: L + "spyx.png", EQQQQ: L + "qqqx.png" };
    },
    /** v8 EX.hist[s]: real hourly closes; with no history yet, the real current price (flat). */
    stockHist: function (s) {
      var h = HIST[s];
      if (h && h.length >= 2) { h = h.slice(); h[h.length - 1] = PX[s]; return h; }
      return [PX[s], PX[s]];
    },
    nativeUsd: function () { return D.nativeUsd || 0; },
    /** HYPE/USD spot from Elysium's WHYPE/USDC v3 pool (server read); 0 if unreadable. */
    hypeUsd: function () { return (D.nets && D.nets.elysium && D.nets.elysium.nativeUsd) || 0; },
    /** v9 network switcher: Robinhood until COUR is live on Elysium; then the user's choice. */
    /** v9 network switcher: the server's default network (Elysium in Elysium mode, E1/E2) */
    defaultNet: function () { return D.defaultNet || "robinhood"; },
    netSelectable: function (k) { return !!(D.nets && D.nets[k] && D.nets[k].live && D.nets[k].visible !== false); },
    /** hidden networks are not listed at all (Robinhood while NEXT_PUBLIC_ENABLE_ROBINHOOD is off) */
    netVisible: function (k) { return !D.nets || !D.nets[k] || D.nets[k].visible !== false; },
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
  // Connect = pick wallet → accounts → switch to the selected network → ONE free signature
  // (EIP-4361: domain, address, chain, nonce, time) approving cour.fun. The session is an
  // httpOnly cookie for 7 days, per network, so reloads don't ask again (replaces K4).
  // EIP-6963 discovery + injected window.ethereum (wallet in-app browsers).
  // =====================================================================
  var PROVS = [], cur = null, CHAIN = D.defaultChainId || 4663;
  var NETKEY = "cour-net-v1";
  /** network the user picked in v9's switcher (same rule as the switcher's default) */
  function netKey() { var v = null; try { v = localStorage.getItem(NETKEY); } catch (x) {} return v && window.__V8BRIDGE__.netSelectable(v) ? v : window.__V8BRIDGE__.defaultNet(); }
  function netChainId(k) { return (D.nets && D.nets[k || netKey()] && D.nets[k || netKey()].chainId) || CHAIN; }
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
    if (e && e.sign) {
      var rej = e.code === 4001 || /reject|denied|cancel/i.test(m);
      clientLog(e, what);
      if (rej) return "You cancelled the signature.";
      if (e.step) return e.message; // SignError from lib/auth-client.ts: already user-facing
      return "The approval signature didn't go through. Please try again.";
    }
    if ((e && e.code === 4001) || /reject|denied|cancel/i.test(m)) return "You cancelled it in your wallet.";
    if (/insufficient funds/i.test(m)) return "Not enough ETH for this transaction and gas.";
    return what + " didn't go through. Please try again.";
  }
  window.__V8BRIDGE__.friendly = friendly;
  /** connect/sign failures → server log (/api/auth/client-log) so phone failures can be diagnosed */
  function clientLog(e, what) {
    try {
      var body = JSON.stringify({ what: what, step: e && e.step, code: e && e.code, msg: String((e && (e.shortMessage || e.message)) || e).slice(0, 300), wallet: (function () { var x = window.ethereum || {}; return Object.keys(x).filter(function (k) { return /^is[A-Z]/.test(k) && x[k] === true; }).join(","); })(), ua: navigator.userAgent.slice(0, 200) });
      if (navigator.sendBeacon) navigator.sendBeacon("/api/auth/client-log", new Blob([body], { type: "application/json" }));
      else fetch("/api/auth/client-log", { method: "POST", headers: { "content-type": "application/json" }, body: body, keepalive: true });
    } catch (x) {}
  }

  async function ensureChain(p) {
    var hex = "0x" + CHAIN.toString(16);
    var now = await p.request({ method: "eth_chainId" });
    if (parseInt(now, 16) === CHAIN) return;
    try { await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
    catch (e) {
      if (e && (e.code === 4902 || /unrecognized|not added|unknown chain/i.test(String(e.message)))) {
        var add = null; Object.keys(D.nets || {}).forEach(function (k) { if (D.nets[k].chainId === CHAIN) add = D.nets[k].add; });
        await p.request({ method: "wallet_addEthereumChain", params: [add || { chainId: hex, chainName: "Robinhood Chain", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://rpc.mainnet.chain.robinhood.com"], blockExplorerUrls: ["https://robin.etherscan.io"] }] });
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
      fetch("/api/balances?address=" + a + "&chain=" + CHAIN + "&tokens=" + heldTokens().join(","), { cache: "no-store" }).then(function (x) { return x.ok ? x.json() : null; }).catch(function () { return null; }),
      fetch("/api/ix/portfolio/" + a, { cache: "no-store" }).then(function (x) { return x.ok ? x.json() : null; }).catch(function () { return null; }),
    ]);
    var b = r[0], pf = r[1];
    if (b && b.native) w.cash.ETH = b.native.balance || 0;
    // Elysium: native HYPE balance, read on Elysium itself (COUR contracts not needed for this)
    if (netKey() === "elysium") {
      try { var hb = await rpcOn(netChainId("elysium"), "eth_getBalance", [a, "latest"]); w.cash.HYPE = Number(BigInt(hb)) / 1e18; } catch (x) {}
    }
    if (b && b.pairAssets) b.pairAssets.forEach(function (s) { w.stocks[s.symbol] = s.balance || 0; });
    var H = window._holdings;
    if (H) {
      // indexer portfolio for the list, on-chain balanceOf wins for every token we asked about
      var toks = D.tokens || [], q = {};
      if (pf && pf.positions) pf.positions.forEach(function (p) { q[String(p.token).toLowerCase()] = p.balanceWhole; });
      if (b && b.tokenBalances) Object.keys(b.tokenBalances).forEach(function (k) { if (b.tokenBalances[k] != null) q[k] = b.tokenBalances[k]; });
      Object.keys(H).forEach(function (k) { delete H[k]; });
      toks.forEach(function (t) {
        var n = q[String(t.address).toLowerCase()];
        if (n > 0) H[t.tick] = { tok: t, qty: n, eth: D.nativeUsd ? (n * B.tokenPx(t)) / D.nativeUsd : 0 };
      });
    }
    if (window.pfRefresh) window.pfRefresh();
    if (window.render && document.getElementById("home") && document.getElementById("home").classList.contains("active")) window.render();
  }
  window.__V8BRIDGE__.refreshBalances = loadBalances;
  /** tokens whose balance is read on-chain: the open token + everything currently held */
  function heldTokens() {
    var out = [], t = window._tkTok;
    if (t && t.address && !t.stock) out.push(String(t.address).toLowerCase());
    var H = window._holdings || {};
    Object.keys(H).forEach(function (k) { var a = H[k] && H[k].tok && H[k].tok.address; if (a && out.indexOf(String(a).toLowerCase()) < 0) out.push(String(a).toLowerCase()); });
    return out.slice(0, 20);
  }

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
      var C = window.COURChain;
      if (!C) throw err("Still loading — try again in a second.");
      await C.connect(p); // viem wallet client for real txs
      // switch to the selected network, then the approval signature (skipped if already approved)
      try { await C.approveConnection(netChainId()); }
      catch (e) { e.sign = true; try { await C.disconnect(); } catch (x) {} throw e; }
      acc = [C.getWallet().address || acc[0]];
      try { localStorage.setItem("cour-wallet-via", via); } catch (x) {}
      setTimeout(loadBalances, 50);
      return { addr: acc[0], via: via };
    },
    disconnect: function () {
      try { localStorage.removeItem("cour-wallet-via"); } catch (x) {}
      var C = window.COURChain; return C ? C.signOut().catch(function () {}) : Promise.resolve();
    },
    send: function () { return Promise.reject(err("Sending from COUR is coming in the next update.")); },
    swap: function () { return Promise.reject(err("Swaps from the wallet modal are coming in the next update.")); },
  };

  // silent reconnect (no prompt): a wallet that already shared an account with cour.fun
  window.addEventListener("load", function () {
    setTimeout(function () {
      var via = null; try { via = localStorage.getItem("cour-wallet-via"); } catch (x) {}
      var p = pick(via || "");
      if (!p || !via) return;
      Promise.all([p.request({ method: "eth_accounts" }), fetch("/api/auth/me", { cache: "no-store" }).then(function (r) { return r.json(); })]).then(function (r) {
        var acc = r[0], me = r[1], w = W(); if (!acc || !acc.length || !w) return;
        // only an address that approved cour.fun (signature, 7-day session) reconnects silently
        if (!me || !me.address || me.address !== String(acc[0]).toLowerCase()) return;
        attach(p); w.connected = true; w.via = via; w.addr = acc[0];
        if (window.COURChain) window.COURChain.connect(p).catch(function () {});
        if (window.pfRefresh) window.pfRefresh();
        loadBalances();
      }).catch(function () {});
    }, 300);
  });
  window.addEventListener("cour:tx-done", function () { loadBalances(); });
  /** v9 switcher pick: wallet_switchEthereumChain / wallet_addEthereumChain, then the approval
   *  signature for that network (once per 7-day session). Not connected → nothing to do. */
  window.__V8BRIDGE__.onNetChange = function (k) {
    var w = W(), C = window.COURChain;
    if (!w || !w.connected || !C || !cur) { loadBalances(); return; }
    C.approveConnection(netChainId(k)).then(function () { loadBalances(); }).catch(function (e) {
      e.sign = true; var m = friendly(e, "Switching network");
      if (window.pushToast) window.pushToast({ cat: "newtoken", msg: m });
    });
  };
  setInterval(function () { if (!document.hidden) loadBalances(); }, 30000);

  // =====================================================================
  // TOKEN PAGE — real detail / candles / trades / holders for v8's openToken, tkSetTf, tkTab
  // =====================================================================
  var DET = {}, DET_AT = {}, CND = {}, LOADING = {};
  if (D.token && D.token.address) { DET[D.token.address] = D.token; DET_AT[D.token.address] = Date.now(); }
  function addrOf(t) { return String((t && t.address) || "").toLowerCase(); }
  function fmtK(n) { n = +n || 0; return n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(2) + "K" : n.toFixed(2); }
  function ago(ts) { var s = Math.max(0, Math.floor(Date.now() / 1000 - ts)); return s < 60 ? s + "s" : s < 3600 ? Math.floor(s / 60) + "m" : s < 86400 ? Math.floor(s / 3600) + "h" : Math.floor(s / 86400) + "d"; }
  function onTok(t) { return window._tkTok === t && document.getElementById("token") && document.getElementById("token").classList.contains("active"); }
  function fetchDetail(t, cb) {
    var a = addrOf(t); if (!a || LOADING[a]) return; LOADING[a] = 1;
    fetch("/api/v8/token?address=" + a, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      LOADING[a] = 0; if (!j) return;
      var prev = DET[a]; DET[a] = j; DET_AT[a] = Date.now();
      if (j.priceUsd) t.lastPriceUsd = j.priceUsd;
      var hk = function (x) { return JSON.stringify((x && x.holders_) || []) + "|" + (x && x.holders); };
      var changed = !prev || (j.trades[0] && (!prev.trades[0] || prev.trades[0].tx !== j.trades[0].tx)) || hk(prev) !== hk(j);
      if (changed && cb) cb();
    }).catch(function () { LOADING[a] = 0; });
  }
  function refreshOpen(t) {
    if (!onTok(t)) return;
    var amt = document.getElementById("ordAmt");
    if (!amt || !amt.value) { window.openToken(t.tick); return; } // full v8 re-render (stats/about/chart)
    if (window.tkSetTf) window.tkSetTf(window._tkTf || "1M");
    if (window.tkTab) window.tkTab(window._tkTradeTab || "trades", null);
  }
  var B = window.__V8BRIDGE__;
  B.fmtK = fmtK;
  /** explorer link for a chain ("tx" | "address" | "token"); "" when the chain has no explorer
   *  configured (callers hide the link). Robinhood: robin.etherscan.io; alt = Blockscout. */
  B.explorerUrl = function (chainId, kind, id, alt) {
    var n = null; Object.keys(D.nets || {}).forEach(function (k) { if (D.nets[k] && D.nets[k].chainId === chainId) n = D.nets[k]; });
    var base = n ? (alt ? n.explorerAlt : n.explorer) : "";
    return base && id ? String(base).replace(/\/$/, "") + "/" + kind + "/" + id : "";
  };
  B.tokenPx = function (t) { if (t && t.stock) return PX[t.tick] || 0; var d = DET[addrOf(t)]; return (d && d.priceUsd) || t.lastPriceUsd || 0; };
  B.tokenDetail = function (t) {
    if (t && t.stock) return null; // stock page: stockFill() renders real price stats
    var a = addrOf(t), d = DET[a];
    if (!d || Date.now() - (DET_AT[a] || 0) > 15000) fetchDetail(t, function () { CND[a] = {}; refreshOpen(t); });
    return d || null;
  };
  // =====================================================================
  // v9 CHART, REALTIME — 1S 5S 1M 5M 1H 4H 1D. Every candle is built from REAL points:
  //  • COUR token: its trades (indexer history + the 2.5 s on-chain poll), long TFs also from the
  //    indexer's own 1h/1d candles; the open candle always closes at the live price.
  //  • stock / pair asset: every Uniswap v4 swap of its pool (/api/v8/stock-points, 3 s) and the
  //    hourly closes for 1H/4H/1D.
  // No trade in a bucket = a flat candle at the previous close (the price did not move).
  // Rebuilt every second; v9's own open-candle easing (tgt) animates the move.
  // =====================================================================
  var TFS = { "1S": 1, "5S": 5, "1M": 60, "5M": 300, "1H": 3600, "4H": 14400, "1D": 86400 };
  var NC = 150, PTS = {}, PTS_ID = {}, BASE = {}, BASE_AT = {}, SP_AT = {};
  /** price-pane height: v9's 196 on phone/tablet, scaled to the window on desktop (300–420) */
  window.tkPriceH = function () { var w = window.innerWidth || 0, h = window.innerHeight || 800; return w >= 1024 ? Math.max(300, Math.min(420, Math.round(h * 0.4))) : 196; };
  B.chartTfs = function () { return Object.keys(TFS); };
  function keyOf(t) { return t.stock ? "S:" + t.tick : addrOf(t); }
  function addPts(key, arr) {
    var L = (PTS[key] = PTS[key] || []), seen = (PTS_ID[key] = PTS_ID[key] || {}), added = false;
    arr.forEach(function (x) { if (!(x.p > 0) || !x.t) return; var id = x.id || x.t + ":" + x.p; if (seen[id]) return; seen[id] = 1; L.push({ t: x.t, p: x.p, v: x.v || 0 }); added = true; });
    if (added) L.sort(function (a, b) { return a.t - b.t; });
    if (L.length > 6000) L.splice(0, L.length - 6000);
  }
  B.addChartPoints = addPts;
  function pullTokenPts(t) {
    var a = addrOf(t), d = DET[a];
    if (d && d.trades) addPts(a, d.trades.map(function (x) { return { id: (x.tx || "") + ":" + (x.li || 0), t: x.ts, p: x.priceUsd, v: x.priceUsd ? x.amount * x.priceUsd : 0 }; }));
    if (SP_AT[a] && Date.now() - SP_AT[a] < 30000) return;
    SP_AT[a] = Date.now();
    fetch("/api/ix/trades?token=" + a + "&limit=500", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      addPts(a, ((j && j.trades) || []).map(function (x) { var amt = Number(x.tokenAmount) / 1e18; return { id: x.txHash + ":" + x.logIndex, t: x.ts, p: x.priceUsd, v: x.priceUsd ? amt * x.priceUsd : 0 }; }));
    }).catch(function () {});
  }
  function pullStockPts(t) {
    var k = "S:" + t.tick;
    if (SP_AT[k] && Date.now() - SP_AT[k] < 3000) return;
    SP_AT[k] = Date.now();
    fetch("/api/v8/stock-points?sym=" + encodeURIComponent(t.tick) + "&chainId=" + CHAIN, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var pts = (j && j.points) || [];
      addPts(k, pts.map(function (x) { return { id: x.t + ":" + x.p, t: x.t, p: x.p, v: x.v }; }));
      if (pts.length) PX[t.tick] = pts[pts.length - 1].p; // the last swap IS the pool's spot
    }).catch(function () {});
  }
  // long timeframes: real base candles {t,o,h,l,c,v}
  function baseCandles(t, tf) {
    var s = TFS[tf], key = keyOf(t), out = [], by = {};
    if (s < 3600) return [];
    if (t.stock) {
      var hs = HIST[t.tick] || [], cur = Math.floor(Date.now() / 3600000) * 3600;
      hs.forEach(function (c, i) {
        var ht = cur - (hs.length - 1 - i) * 3600, b = Math.floor(ht / s) * s, o = i ? hs[i - 1] : c, k = by[b];
        if (!k) { k = by[b] = { t: b, o: o, h: Math.max(o, c), l: Math.min(o, c), c: c, v: 0 }; out.push(k); }
        else { k.c = c; k.h = Math.max(k.h, c); k.l = Math.min(k.l, c); }
      });
      return out;
    }
    var iv = s >= 86400 ? "1d" : "1h", bk = key + iv;
    if (!BASE[bk] || Date.now() - (BASE_AT[bk] || 0) > 60000) {
      BASE_AT[bk] = Date.now();
      fetch("/api/ix/candles?token=" + key + "&interval=" + iv + "&limit=500", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        BASE[bk] = ((j && j.candles) || []).filter(function (k) { return k.closeUsd != null; });
      }).catch(function () {});
    }
    (BASE[bk] || []).forEach(function (x) {
      var b = Math.floor(x.bucketTs / s) * s, k = by[b];
      if (!k) { k = by[b] = { t: b, o: x.openUsd, h: x.highUsd, l: x.lowUsd, c: x.closeUsd, v: x.volumeUsd || 0 }; out.push(k); }
      else { k.c = x.closeUsd; k.h = Math.max(k.h, x.highUsd); k.l = Math.min(k.l, x.lowUsd); k.v += x.volumeUsd || 0; }
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  function build(t, tf) {
    var s = TFS[tf] || 60, key = keyOf(t), now = Math.floor(Date.now() / 1000), cur = Math.floor(now / s) * s;
    var start = cur - (NC - 1) * s, pts = PTS[key] || [], base = baseCandles(t, tf), live = B.tokenPx(t);
    var by = {}, first = Infinity, prev = null, i;
    base.forEach(function (k) { if (k.t < start) prev = k.c; else by[k.t] = { t: k.t, o: k.o, h: k.h, l: k.l, c: k.c, v: k.v }; first = Math.min(first, k.t); });
    for (i = 0; i < pts.length; i++) {
      var x = pts[i], b = Math.floor(x.t / s) * s;
      first = Math.min(first, b);
      if (b < start) { if (!base.length) prev = x.p; continue; }
      var k = by[b];
      if (k && k.base !== false && base.length && !k.pt) continue; // the indexer candle already holds it
      if (!k) { k = by[b] = { t: b, o: null, h: x.p, l: x.p, c: x.p, v: 0, pt: 1 }; }
      k.c = x.p; k.h = Math.max(k.h, x.p); k.l = Math.min(k.l, x.p); k.v += x.v || 0;
    }
    if (first === Infinity && !(live > 0)) return [];
    // no candles before the asset's first known price (fresh token) — v9 needs ≥ 2 points
    var from = Math.max(start, first === Infinity ? cur - s : Math.min(first, cur - s));
    if (prev == null) prev = by[from] && by[from].o != null ? by[from].o : (by[from] ? by[from].c : live);
    var out = [];
    for (var tb = from; tb <= cur; tb += s) {
      var c = by[tb];
      if (c) { if (c.o == null) c.o = prev; c.h = Math.max(c.h, c.o); c.l = Math.min(c.l, c.o); out.push({ t: tb, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v }); prev = c.c; }
      else out.push({ t: tb, o: prev, h: prev, l: prev, c: prev, v: 0 });
    }
    var lk = out[out.length - 1];
    if (lk && live > 0) { lk.c = live; lk.h = Math.max(lk.h, live); lk.l = Math.min(lk.l, live); }
    return out;
  }
  B.tokenCandles = function (t, tf) {
    if (!t) return [];
    if (t.stock) pullStockPts(t); else pullTokenPts(t);
    return build(t, TFS[tf] ? tf : "1M");
  };
  // every second: rebuild the open timeframe and hand it to v9 (pinned right, eased open candle)
  setInterval(function () {
    var t = window._tkTok, tv = document.getElementById("token");
    if (!t || document.hidden || !tv || !tv.classList.contains("active") || window._tkDrag) return;
    var arr = B.tokenCandles(t, window._tkTf);
    if (arr.length < 2 || !window.tkLiveCandles) return;
    window.tkLiveCandles(arr);
    var pr = document.getElementById("tkPrice"), px = B.tokenPx(t);
    if (pr && px > 0 && window.tkFmtP) pr.textContent = "$" + window.tkFmtP(px);
  }, 1000);
  B.tradesHTML = function (t) {
    if (t && t.stock) return '<div class="pf-empty">Trade history for stock tokens is coming soon.</div>';
    var d = DET[addrOf(t)];
    if (!d) { B.tokenDetail(t); return '<div class="pf-empty">Loading trades…</div>'; }
    if (!d.trades.length) return '<div class="pf-empty">No trades yet.</div>';
    return d.trades.slice(0, 12).map(function (x) { return tradeRow(x, t); }).join("");
  };
  function tradeRow(x, t) {
    var buy = x.side === "buy", ad = x.trader.slice(0, 6) + "…" + x.trader.slice(-4);
    var px = x.priceUsd != null && window.tkFmtP ? "$" + window.tkFmtP(x.priceUsd) : "—";
    var cid = (t && t.chainId) || CHAIN, au = B.explorerUrl(cid, "address", x.trader), tu = x.tx ? B.explorerUrl(cid, "tx", x.tx) : "";
    var adH = au ? '<a class="cour-xl" href="' + au + '" target="_blank" rel="noopener">' + ad + "</a>" : ad;
    var agH = tu ? '<a class="cour-xl" href="' + tu + '" target="_blank" rel="noopener" title="View transaction">' + ago(x.ts) + " ↗</a>" : ago(x.ts);
    return '<div class="tk-trow"><div class="tk-tside ' + (buy ? "buy" : "sell") + '">' + (buy ? "↗" : "↘") + '</div><div class="tk-tamt"><b>' + fmtK(x.amount) + " " + t.tick + "</b><span>" + adH + '</span></div><div class="tk-tprice"><b>' + px + "</b><span>" + (x.source === "pool" ? "Uniswap v4" : "Bonding curve") + '</span></div><div class="tk-ttime">' + agH + "</div></div>";
  }
  B.holdersHTML = function (t) {
    if (t && t.stock) return '<div class="pf-empty">Holder list for stock tokens is coming soon.</div>';
    var d = DET[addrOf(t)];
    if (!d) { B.tokenDetail(t); return '<div class="pf-empty">Loading holders…</div>'; }
    if (!d.holders_.length) return '<div class="pf-empty">No holders yet.</div>';
    return d.holders_.map(function (h, i) {
      var hu = B.explorerUrl((t && t.chainId) || CHAIN, "address", h.address), hs = h.address.slice(0, 6) + "…" + h.address.slice(-4);
      return '<div class="tk-trow"><div class="tk-hrank">#' + (i + 1) + '</div><div class="tk-tamt"><b>' + (hu ? '<a class="cour-xl" href="' + hu + '" target="_blank" rel="noopener">' + hs + "</a>" : hs) + "</b><span>" + fmtK(h.amount) + " " + t.tick + '</span></div><div></div><div class="tk-hpct">' + h.pct.toFixed(2) + "%</div></div>";
    }).join("");
  };
  // indexer reconcile: while a token page is open, re-read its detail (trades, holders, %, stats)
  function reconcile(t) { if (t && !t.stock && onTok(t) && !document.hidden) fetchDetail(t, function () { CND[addrOf(t)] = {}; refreshOpen(t); }); }
  setInterval(function () { reconcile(window._tkTok); }, 10000);

  // =====================================================================
  // REALTIME — a new trade shows up as fast as the chain: eth_getLogs through our own /api/rpc
  // every 2.5 s (curve CurveTrade, or the v4 PoolManager Swap once graduated), drawn with v9's
  // own new-row flash + chart feedback, then reconciled with HyperIndex (holders, %, stats).
  // Latency (block timestamp → row on screen) is kept in window.__courLatency.
  // =====================================================================
  var T_CURVE = "0xff97a934874a0b13dbb8d5d75e670ef1518b2691d415a892491d156802c93059"; // CurveTrade(address,address,bool,uint256×6)
  var T_SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";  // v4 Swap(bytes32,address,int128,int128,uint160,uint128,int24,uint24)
  var RT = { a: null, from: 0, busy: false }, LAT = (window.__courLatency = []);
  function hex(n) { return "0x" + n.toString(16); }
  function topicOf(a) { return "0x" + a.slice(2).toLowerCase().padStart(64, "0"); }
  function word(d, i) { return BigInt("0x" + (d.slice(2 + 64 * i, 2 + 64 * (i + 1)) || "0")); }
  function i128(x) { x = x & ((1n << 128n) - 1n); return x >= 1n << 127n ? x - (1n << 128n) : x; }
  function stockUsdOf(d) { return (d.pair && PX[d.pair]) || d.stockUsd || null; }
  function decodeLog(l, d) {
    var sdec = d.stockDecimals || 18, su = stockUsdOf(d), trader = "0x" + String(l.topics[2] || "").slice(26), ps;
    if (l.topics[0] === T_CURVE) {
      var vS = Number(word(l.data, 5)) / Math.pow(10, sdec), vT = Number(word(l.data, 6)) / 1e18;
      ps = vT > 0 ? vS / vT : null;
      return { side: word(l.data, 0) ? "buy" : "sell", amount: Number(word(l.data, 2)) / 1e18, trader: trader, priceUsd: ps != null && su ? ps * su : null, source: "curve", tx: l.transactionHash, block: parseInt(l.blockNumber, 16), li: parseInt(l.logIndex, 16) };
    }
    var a0 = i128(word(l.data, 0)), a1 = i128(word(l.data, 1)), sq = Number(word(l.data, 2)) / Math.pow(2, 96), P = sq * sq;
    var tokenIs0 = String(d.address).toLowerCase() < String(d.stock).toLowerCase(), td = tokenIs0 ? a0 : a1;
    ps = P > 0 ? (tokenIs0 ? P : 1 / P) * Math.pow(10, 18 - sdec) : null;
    return { side: td < 0n ? "buy" : "sell", amount: Math.abs(Number(td)) / 1e18, trader: trader, priceUsd: ps != null && su ? ps * su : null, source: "pool", tx: l.transactionHash, block: parseInt(l.blockNumber, 16), li: parseInt(l.logIndex, 16) };
  }
  function bumpCandles(arr, p, usd) {
    if (!arr) return;
    if (!arr.length) { arr.push({ o: p, c: p, h: p, l: p, v: 0 }, { o: p, c: p, h: p, l: p, v: usd }); return; }
    var k = arr[arr.length - 1]; k.c = p; k.h = Math.max(k.h, p); k.l = Math.min(k.l, p); k.v = (k.v || 0) + usd;
  }
  async function rtPoll() {
    var t = window._tkTok; if (!t || t.stock || !onTok(t) || document.hidden || RT.busy) return;
    var a = addrOf(t), d = DET[a]; if (!d || !d.curve) return;
    RT.busy = true;
    try {
      var head = Number(BigInt(await rpc("eth_blockNumber", [])));
      if (RT.a !== a) { RT.a = a; RT.from = head + 1; return; } // start at "now"; history comes from the indexer
      if (head < RT.from) return;
      var from = Math.max(RT.from, head - 400), pm = null;
      Object.keys(D.nets || {}).forEach(function (k) { if (D.nets[k].chainId === CHAIN) pm = D.nets[k].poolManager; });
      var f = d.graduated ? (d.poolId && pm ? { address: pm, topics: [T_SWAP, d.poolId] } : null) : { address: d.curve, topics: [T_CURVE, topicOf(a)] };
      if (!f) return;
      var logs = await rpc("eth_getLogs", [{ address: f.address, topics: f.topics, fromBlock: hex(from), toBlock: hex(head) }]);
      RT.from = head + 1;
      if (!logs || !logs.length || RT.a !== a) return;
      var have = {}; d.trades.forEach(function (x) { have[x.tx] = 1; });
      var fresh = logs.map(function (l) { return decodeLog(l, d); }).filter(function (x) { return !have[x.tx]; });
      if (!fresh.length) return;
      fresh.sort(function (x, y) { return y.block - x.block || y.li - x.li; }); // newest first
      // block timestamps (latency + row age)
      var blocks = {}; fresh.forEach(function (x) { blocks[x.block] = 1; });
      await Promise.all(Object.keys(blocks).map(function (b) {
        return rpc("eth_getBlockByNumber", [hex(+b), false]).then(function (blk) { blocks[b] = parseInt(blk.timestamp, 16); }).catch(function () { blocks[b] = Math.floor(Date.now() / 1000); });
      }));
      fresh.forEach(function (x) { x.ts = blocks[x.block]; });
      d.trades = fresh.concat(d.trades).slice(0, 30);
      addPts(a, fresh.map(function (x) { return { id: x.tx + ":" + x.li, t: x.ts, p: x.priceUsd, v: x.priceUsd ? x.amount * x.priceUsd : 0 }; }));
      var last = fresh[0], prevPx = B.tokenPx(t);
      if (last.priceUsd) { d.priceUsd = last.priceUsd; t.lastPriceUsd = last.priceUsd; }
      // trades list: v9's own new-row flash (flash-buy / flash-sell), max 14 rows
      var list = document.getElementById("tkTradeList");
      if (list && (window._tkTradeTab || "trades") === "trades") {
        var empty = list.querySelector(".pf-empty"); if (empty) list.innerHTML = "";
        fresh.slice().reverse().forEach(function (x) {
          var w = document.createElement("div"); w.innerHTML = tradeRow(x, t); var el = w.firstChild;
          el.classList.add(x.side === "buy" ? "flash-buy" : "flash-sell"); list.insertBefore(el, list.firstChild);
        });
        while (list.children.length > 14) list.removeChild(list.lastChild);
      }
      // chart + price: real price moves the last candle; v9's feedback tiers on #tkChart
      if (last.priceUsd) {
        var usd = fresh.reduce(function (s, x) { return s + (x.priceUsd ? x.amount * x.priceUsd : 0); }, 0);
        var C2 = CND[a] || {}; Object.keys(C2).forEach(function (k) { bumpCandles(C2[k], last.priceUsd, usd); });
        var ath = 0; (window._tkCandles || []).forEach(function (k) { if (k.h > ath) ath = k.h; });
        if (window._tkCandles) {
          bumpCandles(window._tkCandles, last.priceUsd, usd);
          // first real candles on an empty chart: v9's window (_tkVc/_tkVs) was sized for 0
          var L = window._tkCandles.length;
          if (window._tkVc < 2) { window._tkVc = Math.min(54, L); window._tkVs = L - window._tkVc; }
          else if (window._tkVs + window._tkVc >= L - 1) window._tkVs = Math.max(0, L - window._tkVc); // stay pinned right
        }
        var up = last.priceUsd >= prevPx, pct = prevPx ? (last.priceUsd / prevPx - 1) * 100 : 0;
        try { if (window.tkComputeCache) window.tkComputeCache(); if (window.renderChart) window.renderChart(up ? "up" : "down"); } catch (x) {}
        var pr = document.getElementById("tkPrice");
        if (pr && window.tkFmtP) pr.textContent = "$" + window.tkFmtP(last.priceUsd);
        if (ath > 0 && last.priceUsd > ath && window.courOnAth) window.courOnAth(t.tick); // real new all-time high
        else {
          var ch = document.getElementById("tkChart");
          if (ch) { ch.classList.remove("tk-shake", "tk-nudge", "tk-drop", "tk-dropbig", "tk-athshake"); void ch.offsetWidth; ch.classList.add(pct <= -1.6 ? "tk-dropbig" : pct < 0 ? "tk-drop" : pct >= 1.2 ? "tk-drop" : "tk-nudge"); }
          if (pr) { pr.style.transition = "color .12s"; pr.style.color = up ? "#c3f53c" : "#f87171"; setTimeout(function () { pr.style.color = ""; }, 420); }
        }
      }
      var shown = Date.now();
      fresh.forEach(function (x) { var ms = shown - x.ts * 1000; LAT.push({ tx: x.tx, block: x.block, ms: ms }); try { console.info("[cour] trade on screen " + ms + " ms after its block (" + x.tx.slice(0, 10) + ")"); } catch (e) {} });
      while (LAT.length > 200) LAT.shift();
      // HyperIndex reconcile: holders + %, 24h volume, exact candles (indexer usually 5-20 s behind)
      [3000, 9000, 20000].forEach(function (ms) { setTimeout(function () { DET_AT[a] = 0; reconcile(t); }, ms); });
      if (window.__V8BRIDGE__.refreshBalances) window.__V8BRIDGE__.refreshBalances();
    } catch (e) { /* rpc hiccup: next tick retries from the same block */ }
    finally { RT.busy = false; }
  }
  setInterval(rtPoll, 2500);

  // =====================================================================
  // TRADES — v8's order modal "Confirm" → COURRouter (curve / v4 pool), via the app's tested
  // chain layer (public/v8/cour-chain.js): quote → minOut (slippage) → guard → approve → send.
  // =====================================================================
  var SLIPPAGE_BPS = 100;
  function decStr(n, d) { var x = Number(n); if (!(x > 0)) return "0"; return x.toFixed(Math.min(d, 12)).replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, ""); }
  B.trade = async function (o) {
    var C = window.COURChain;
    if (!C) throw err("Still loading — try again in a second.");
    if (!C.getWallet().address && cur) await C.connect(cur);
    var chainId = o.tok.chainId || CHAIN, token = o.tok.address;
    var NATIVE_KEYS = { "C:ETH": 1, "C:HYPE": 1 };
    if (o.tok.stock && C.isV4Chain(chainId)) {
      // Elysium: buy the stock token (pair asset) with HYPE through Uniswap v4 (lib/features/v4swap.ts)
      var st4 = null; (D.stocks || []).forEach(function (x) { if (x.sym === o.tok.tick) st4 = x; });
      if (!st4) throw err("This stock token isn't tradable here yet.");
      if (o.side !== "buy") throw err("Selling stock tokens back to HYPE is coming soon. Use a Uniswap v4 app for now.");
      if (!NATIVE_KEYS[o.payKey]) throw err("Stock tokens are bought with HYPE here. Choose HYPE.");
      var inH = C.toRaw(decStr(o.amount, 18), 18);
      var exp = await C.quoteNativeToAsset(chainId, st4.token, inH);
      var sw = await C.nativeToAsset({ chainId: chainId, asset: st4.token, amountIn: inH, minOut: (exp * BigInt(10000 - SLIPPAGE_BPS)) / 10000n, onPhase: o.onPhase });
      try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: st4.token, chainId: chainId, hash: sw.hash } })); } catch (x) {}
      return { hash: sw.hash, url: C.explorerTxUrl(chainId, sw.hash) };
    }
    if (o.tok.stock) {
      // stock token ↔ native ETH through Uniswap v3 SwapRouter02 (lib/features/stockswap.ts)
      var st = null; (D.stocks || []).forEach(function (x) { if (x.sym === o.tok.tick) st = x; });
      if (!st) throw err("This stock token isn't tradable here yet.");
      if (o.payKey !== "C:ETH") throw err("Stock tokens trade against ETH here. Choose ETH.");
      var side = o.side, exK = B.takeExact && B.takeExact(side, o.payKey, o.tok);
      var inRaw = exK != null ? exK : side === "buy" ? C.toRaw(decStr(o.amount, 18), 18) : C.toRaw(decStr(o.tokens, 18), 18);
      var out = await C.quoteStock(chainId, st.token, side, inRaw);
      var h = await C.swapStock({ chainId: chainId, stock: st.token, side: side, amountIn: inRaw, minOut: (out * BigInt(10000 - SLIPPAGE_BPS)) / 10000n, onPhase: o.onPhase });
      try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: st.token, chainId: chainId, hash: h } })); } catch (x) {}
      return { hash: h, url: C.explorerTxUrl(chainId, h) };
    }
    var m = await C.loadMarket(chainId, token);
    var pa = C.findPairAsset(chainId, m.stock), pair = pa ? pa.symbol : "";
    var q, hash;
    if (o.side === "buy") {
      var pay = NATIVE_KEYS[o.payKey] ? "native" : o.payKey === "S:" + pair ? "pair" : null;
      if (!pay) throw err("Pay with " + (C.isV4Chain(chainId) ? "HYPE" : "ETH") + " or " + pair + " for this token.");
      if (pay === "native" && C.isV4Chain(chainId)) {
        // Elysium: step 1 HYPE → pair asset (wrap or v4 swap), step 2 router.buy with what arrived
        var hIn = C.toRaw(decStr(o.amount, 18), 18);
        var exA = B.takeExact && B.takeExact("buy", o.payKey, o.tok);
        if (exA != null) hIn = exA;
        var expA = await C.quoteNativeToAsset(chainId, m.stock, hIn);
        var got = await C.nativeToAsset({ chainId: chainId, asset: m.stock, amountIn: hIn, minOut: (expA * BigInt(10000 - SLIPPAGE_BPS)) / 10000n, onPhase: o.onPhase });
        q = await C.quoteTrade({ market: m, side: "buy", pay: "pair", amountIn: got.received, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
        hash = await C.buy({ chainId: chainId, token: token, stock: m.stock, stockIn: got.received, minOut: q.minOut, onPhase: o.onPhase });
        try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: token, chainId: chainId, hash: hash } })); } catch (x) {}
        DET_AT[addrOf(o.tok)] = 0; CND[addrOf(o.tok)] = {};
        return { hash: hash, url: C.explorerTxUrl(chainId, hash) };
      }
      var ex = B.takeExact && B.takeExact("buy", o.payKey, o.tok);
      var amountIn = ex != null ? ex : C.toRaw(decStr(o.amount, pay === "native" ? 18 : m.stockDecimals), pay === "native" ? 18 : m.stockDecimals);
      q = await C.quoteTrade({ market: m, side: "buy", pay: pay, amountIn: amountIn, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
      hash = pay === "native"
        ? await C.buyWithETH({ chainId: chainId, token: token, ethIn: amountIn, minOut: q.minOut, onPhase: o.onPhase })
        : await C.buy({ chainId: chainId, token: token, stock: m.stock, stockIn: amountIn, minOut: q.minOut, onPhase: o.onPhase });
    } else {
      if (o.payKey !== "S:" + pair) throw err("Sales pay out in " + pair + ". Choose " + pair + " to receive.");
      var exS = B.takeExact && B.takeExact("sell", o.payKey, o.tok);
      var tokensIn = exS != null ? exS : C.toRaw(decStr(o.tokens, 18), 18);
      q = await C.quoteTrade({ market: m, side: "sell", pay: "pair", amountIn: tokensIn, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
      hash = await C.sell({ chainId: chainId, token: token, tokensIn: tokensIn, minOut: q.minOut, onPhase: o.onPhase });
    }
    try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: token, chainId: chainId, hash: hash } })); } catch (x) {}
    DET_AT[addrOf(o.tok)] = 0; CND[addrOf(o.tok)] = {};
    return { hash: hash, url: C.explorerTxUrl(chainId, hash) };
  };
  B.phaseText = function (p) { return ({ approve: "Approve in your wallet…", approving: "Approving…", confirm: "Confirm in your wallet…", pending: "Transaction pending…", done: "Done" })[p] || "Working…"; };

  // =====================================================================
  // LAUNCH — v8's create wizard → IPFS (logo + metadata) → optional ETH→pair swap (the
  // factory's initial buy is paid in the pair asset and is tax-free) → factory.createToken.
  // v8's 4 progress steps follow the real phases.
  // =====================================================================
  B.fillPairs = function (sel) {
    var ps = D.pairs || []; if (!sel || !ps.length) return;
    sel.innerHTML = ps.map(function (p) { return "<option>" + p.symbol + "</option>"; }).join("");
  };
  function rpc(method, params) { return rpcOn(CHAIN, method, params); }
  B.rpcOn = function (chain, method, params) { return rpcOn(chain, method, params); };
  B.chainId = function () { return CHAIN; };
  function rpcOn(chain, method, params) {
    return fetch("/api/rpc?chain=" + chain, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) })
      .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error.message); return j.result; });
  }
  function balanceOf(token, who, tag) { return rpc("eth_call", [{ to: token, data: "0x70a08231" + who.slice(2).toLowerCase().padStart(64, "0") }, tag || "latest"]).then(function (h) { return BigInt(h); }); }
  function dataUrlToFile(u, name) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(u || ""); if (!m) return null;
    var bin = atob(m[2]), arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], name || "logo.png", { type: m[1] });
  }
  B.launch = async function (o, step) {
    var C = window.COURChain;
    if (!C) throw err("Still loading — try again in a second.");
    var w = W(); if (!w || !w.connected) throw err("Connect your wallet first.");
    if (!C.getWallet().address && cur) await C.connect(cur);
    var pa = null; (D.pairs || []).forEach(function (p) { if (p.symbol === o.pair) pa = p; });
    if (!pa) throw err(o.pair + " can't be used as a pair yet.");
    var me = C.getWallet().address;
    step(0, "run");
    var file = dataUrlToFile(o.logo, o.tick.toLowerCase() + ".png");
    if (!file) throw err("Add a logo image first.");
    var image = await C.uploadImageToIpfs(file);
    var meta = await C.uploadMetadata({ name: o.name, symbol: o.tick, description: o.desc || undefined, image: image, links: o.links });
    step(0, "done"); step(1, "run");
    var initialBuy = 0n;
    if (o.buyEth > 0 && C.isV4Chain(CHAIN)) {
      // Elysium: the initial buy is paid in the pair asset — HYPE → pair (wrap or v4 swap) first
      var hRaw = C.toRaw(decStr(o.buyEth, 18), 18);
      var expP = await C.quoteNativeToAsset(CHAIN, pa.address, hRaw);
      initialBuy = (await C.nativeToAsset({ chainId: CHAIN, asset: pa.address, amountIn: hRaw, minOut: (expP * BigInt(10000 - SLIPPAGE_BPS)) / 10000n })).received;
    } else if (o.buyEth > 0) {
      var ethRaw = C.toRaw(decStr(o.buyEth, 18), 18);
      var before = await balanceOf(pa.address, me);
      var q = await C.quoteStock(CHAIN, pa.address, "buy", ethRaw);
      var sh = await C.swapStock({ chainId: CHAIN, stock: pa.address, side: "buy", amountIn: ethRaw, minOut: (q * BigInt(10000 - SLIPPAGE_BPS)) / 10000n });
      // read the balance AT the swap's block: a "latest" read can be served from the RPC proxy's
      // 1.5 s cache and still show the pre-swap balance (→ initial buy of 0)
      var rc = await rpc("eth_getTransactionReceipt", [sh]);
      initialBuy = (await balanceOf(pa.address, me, rc && rc.blockNumber ? rc.blockNumber : "latest")) - before;
      if (initialBuy < 0n) initialBuy = 0n;
    }
    var r = await C.createToken({ name: o.name, symbol: o.tick, metadataURI: meta, stock: pa.address, creatorFeeBps: Math.round(o.feePct * 100), creatorMode: 0, feeRecipient: me, initialBuyStock: initialBuy, minInitialTokens: 0n, salt: C.randomSalt() }, CHAIN);
    step(1, "done"); step(2, "run");
    var token = String(r.token).toLowerCase();
    step(2, "done"); step(3, "run");
    // listed once the indexer has it (usually seconds); the token page also reads the chain directly
    for (var i = 0; i < 20; i++) {
      var j = await fetch("/api/ix/token/" + token).then(function (x) { return x.ok ? x.json() : null; }).catch(function () { return null; });
      if (j && (j.token || j.address)) break;
      await new Promise(function (res) { setTimeout(res, 1500); });
    }
    step(3, "done");
    try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: token, chainId: CHAIN, hash: r.txHash } })); } catch (x) {}
    var hue = hueOf(token);
    var tok = { name: o.name, tick: o.tick, mc: "0", fdv: "—", chg: 0, cat: "new", badge: "New", age: "now", addr: token.slice(0, 6) + "…" + token.slice(-4), h: [4, 4, 4, 4, 4, 4, 4, 4], hue: hue, logo: o.logo, pair: o.pair, desc: o.desc, _mc: 0, _p0: 0, mine: true, creatorFee: o.feePct, links: o.links || {}, address: token, curve: r.curve, pairedStock: pa.address, stockDecimals: pa.decimals, mode: 0, graduated: false, progressBps: 0, lastPriceUsd: null, priceStock: 0, chainId: CHAIN };
    if (D.tokens) D.tokens.unshift(tok);
    return { tok: tok, hash: r.txHash, url: C.explorerTxUrl(CHAIN, r.txHash) };
  };

  // =====================================================================
  // CREATOR FEES (E9) — v9's "Unclaimed creator fees" panel with REAL amounts:
  // FeeVault.feeRecipient(token) == me → mine; FeeVault.creatorOwed(token) = owed pair-asset raw;
  // Claim = FeeVault.claim(token) (lib/features/claims.ts claimCreator). Batched eth_calls.
  // =====================================================================
  var CF = { at: 0, busy: false };
  function chainNet() { var n = null; Object.keys(D.nets || {}).forEach(function (k) { if (D.nets[k].chainId === CHAIN) n = D.nets[k]; }); return n; }
  function pad64(a) { return a.slice(2).toLowerCase().padStart(64, "0"); }
  function pairUsd(t) {
    var sym = t.pair; if (sym && PX[sym] != null) return PX[sym];
    var p = null; (D.stocks || []).forEach(function (x) { if (String(x.token).toLowerCase() === String(t.pairedStock || "").toLowerCase()) p = x.priceUsd; });
    return p || 0;
  }
  function cfRefresh(tokens) {
    var w = W(), n = chainNet(); if (!w || !w.addr || !n || !n.feeVault || CF.busy) return;
    var list = (tokens || D.tokens || []).filter(function (t) { return t && t.address && (t.chainId || CHAIN) === CHAIN; }).slice(0, 150);
    if (!list.length) return;
    CF.busy = true;
    var me = w.addr.toLowerCase(), body = [];
    list.forEach(function (t, i) {
      body.push({ jsonrpc: "2.0", id: 2 * i, method: "eth_call", params: [{ to: n.feeVault, data: "0xd78162e9" + pad64(t.address) }, "latest"] });
      body.push({ jsonrpc: "2.0", id: 2 * i + 1, method: "eth_call", params: [{ to: n.feeVault, data: "0x68eb4512" + pad64(t.address) }, "latest"] });
    });
    var chunks = []; for (var c = 0; c < body.length; c += 50) chunks.push(body.slice(c, c + 50));
    Promise.all(chunks.map(function (ch) {
      return fetch("/api/rpc?chain=" + CHAIN, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ch) }).then(function (r) { return r.json(); });
    })).then(function (parts) {
      var res = {}; parts.forEach(function (arr) { (arr || []).forEach(function (x) { res[x.id] = x.result; }); });
      list.forEach(function (t, i) {
        var rec = res[2 * i], owed = res[2 * i + 1];
        var mine = !!rec && ("0x" + rec.slice(-40)).toLowerCase() === me;
        t.mine = mine || (t.mine && !rec); // keep launch-session flag until the vault answers
        var raw = owed ? BigInt(owed) : 0n, dec = t.stockDecimals || 18;
        t.cfOwedRaw = raw;
        t.cfAcc = mine ? (Number(raw) / Math.pow(10, dec)) * pairUsd(t) : 0;
      });
      CF.at = Date.now();
      try { if (window.cfLive) window.cfLive(); if (window.pfRefresh) window.pfRefresh(); } catch (x) {}
    }).catch(function () {}).then(function () { CF.busy = false; });
  }
  B.cfList = function (tokens) {
    if (Date.now() - CF.at > 30000) cfRefresh(tokens);
    return (tokens || []).filter(function (t) { return t && t.mine; });
  };
  B.cfText = function (t) {
    var raw = t.cfOwedRaw || 0n, dec = t.stockDecimals || 18, v = Number(raw) / Math.pow(10, dec);
    var usd = t.cfAcc || 0;
    return (v ? (v < 0.0001 ? v.toPrecision(3) : v.toFixed(v < 1 ? 6 : 4)) : "0") + " " + (t.pair || "") + " · $" + (usd < 0.01 && usd > 0 ? usd.toPrecision(2) : usd.toFixed(2));
  };
  B.cfClaim = async function (tick, all, tokens) {
    var C = window.COURChain;
    var L = (tokens || []).filter(function (t) { return t && t.mine && (all || t.tick === tick) && t.cfOwedRaw && t.cfOwedRaw > 0n; });
    if (!C || !L.length) return;
    try {
      if (!C.getWallet().address && cur) await C.connect(cur);
      var hashes = [];
      for (var i = 0; i < L.length; i++) {
        var h = await C.claimCreator(CHAIN, L[i].address);
        hashes.push(h);
        L[i].cfOwedRaw = 0n; L[i].cfAcc = 0;
      }
      if (window.eonSfx) try { window.eonSfx("claim"); } catch (x) {}
      var last = hashes[hashes.length - 1], url = B.explorerUrl(CHAIN, "tx", last);
      if (B.toast) B.toast("Claimed creator fees" + (L.length > 1 ? " (" + L.length + " tokens)" : " $" + L[0].tick));
      if (window.W && window.W.log) window.W.log.unshift({ type: "in", title: "Claimed creator fees" + (L.length > 1 ? " (" + L.length + " tokens)" : " $" + L[0].tick), sub: url ? "tx " + last.slice(0, 10) + "…" : "", amt: "", when: "just now" });
      try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { chainId: CHAIN, hash: last } })); } catch (x) {}
      CF.at = 0; cfRefresh(tokens);
    } catch (e) {
      if (B.toast) B.toast(friendly(e, "Claim"));
    }
  };
  window.addEventListener("cour:tx-done", function () { CF.at = 0; });

  // =====================================================================
  // LIVE TRADES (E6) — v9's news panel shows every COUR trade on this network in real time:
  // history from the indexer, then CurveTrade logs from ALL COUR curves via /api/rpc every 2.5 s
  // (≤ 3–4 s block → screen). "Moving now" = last-hour volume + traders.
  // =====================================================================
  B.liveTrades = function (list) {
    var seenTx = {}, feed = [], hour = [], from = 0, busy = false, TOK = {};
    (D.tokens || []).forEach(function (t) { if (t.address) TOK[String(t.address).toLowerCase()] = t; });
    function short(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : ""; }
    function usdTxt(n) { return n == null ? "" : n >= 1e3 ? "$" + (n / 1e3).toFixed(1) + "K" : n >= 1 ? "$" + n.toFixed(0) : "$" + n.toFixed(2); }
    function moving() {
      var cut = Date.now() / 1000 - 3600, v = 0, tr = {};
      hour = hour.filter(function (x) { return x.ts >= cut; });
      hour.forEach(function (x) { v += x.usd || 0; tr[x.trader] = 1; });
      var el = document.getElementById("ltMoving");
      if (el) el.textContent = hour.length ? "Moving now · " + (v > 0 ? usdTxt(v) + " · " : "") + Object.keys(tr).length + " trader" + (Object.keys(tr).length === 1 ? "" : "s") + "/1h" : "All markets";
    }
    function row(x, fresh) {
      if (seenTx[x.tx + ":" + x.li]) return; seenTx[x.tx + ":" + x.li] = 1;
      var t = TOK[x.token], tick = t ? t.tick : short(x.token), el = document.createElement("div");
      el.className = "news-card" + (fresh ? " enter" : ""); el.style.cursor = t ? "pointer" : "";
      var url = B.explorerUrl(CHAIN, "tx", x.tx);
      el.innerHTML = '<span class="news-tag ' + (x.buy ? "nt-web3" : "nt-market") + '">' + (x.buy ? "BUY" : "SELL") + '</span><span class="news-new">NEW</span>'
        + '<div class="news-title"></div><div class="news-meta"><span class="news-src"></span><span class="news-time"></span></div>';
      el.querySelector(".news-title").textContent = (x.buy ? "Bought " : "Sold ") + fmtK(x.amount) + " $" + tick + (x.usd != null ? " · " + usdTxt(x.usd) : "");
      var src = el.querySelector(".news-src");
      if (url) { var a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; a.className = "cour-xl"; a.textContent = short(x.trader) + " ↗"; src.appendChild(a); }
      else src.textContent = short(x.trader);
      el._t = x.ts * 1000;
      if (t) el.addEventListener("click", function (e) { if (e.target.closest("a")) return; if (window.openToken) window.openToken(t.tick); });
      var empty = list.querySelector(".news-empty"); if (empty) empty.remove();
      if (fresh) list.insertBefore(el, list.firstChild); else list.appendChild(el);
      feed.push(el); while (feed.length > 30) { var old = feed.shift(); if (old.parentNode) old.remove(); }
      hour.push({ ts: x.ts, usd: x.usd, trader: x.trader });
    }
    function ago() { feed.forEach(function (el) { var s = Math.max(0, Math.floor((Date.now() - el._t) / 1000)); var tm = el.querySelector(".news-time"); if (tm) tm.textContent = s < 60 ? s + "s ago" : s < 3600 ? Math.floor(s / 60) + "m ago" : Math.floor(s / 3600) + "h ago"; }); }
    // 1) history from the indexer
    ix("/trades?limit=30").then(function (j) {
      ((j && j.trades) || []).slice().reverse().forEach(function (tr) {
        var usd = tr.priceUsd != null ? (Number(tr.tokenAmount) / 1e18) * tr.priceUsd : null;
        row({ tx: tr.txHash || tr.id, li: tr.logIndex || 0, token: String(tr.token).toLowerCase(), trader: tr.trader, buy: tr.side === "buy", amount: Number(tr.tokenAmount) / 1e18, usd: usd, ts: tr.ts }, false);
      });
      // indexer gives oldest-last after reverse+append? keep newest on top
      feed.slice().sort(function (a, b) { return b._t - a._t; }).forEach(function (el) { list.appendChild(el); });
      moving(); ago();
    });
    // 2) realtime: CurveTrade logs from any COUR curve on this network
    async function poll() {
      if (document.hidden || busy) return; busy = true;
      try {
        var head = Number(BigInt(await rpc("eth_blockNumber", [])));
        if (!from) { from = head - 40; }
        if (head < from) return;
        var logs = await rpc("eth_getLogs", [{ topics: [T_CURVE], fromBlock: hex(Math.max(from, head - 2000)), toBlock: hex(head) }]);
        from = head + 1;
        if (!logs || !logs.length) return;
        var blocks = {}; logs.forEach(function (l) { blocks[l.blockNumber] = 1; });
        await Promise.all(Object.keys(blocks).map(function (b) { return rpc("eth_getBlockByNumber", [b, false]).then(function (blk) { blocks[b] = parseInt(blk.timestamp, 16); }).catch(function () { blocks[b] = Math.floor(Date.now() / 1000); }); }));
        for (var i = 0; i < logs.length; i++) {
          var l = logs[i], tok = "0x" + String(l.topics[1] || "").slice(26);
          if (!TOK[tok]) { // a token launched after page load: fetch its tick once
            TOK[tok] = { tick: short(tok), address: tok };
            // not indexed yet (fresh launch): read symbol() on-chain so the row shows $TICK
            await rpc("eth_call", [{ to: tok, data: "0x95d89b41" }, "latest"]).then(function (h) {
              try { var len = parseInt(h.slice(130, 194), 16), hexs = h.slice(194, 194 + 2 * len), str = ""; for (var k = 0; k < hexs.length; k += 2) str += String.fromCharCode(parseInt(hexs.slice(k, k + 2), 16)); if (str) TOK[tok].tick = safe(str); } catch (x) {}
            }).catch(function () {});
          }
          var t = TOK[tok], buy = word(l.data, 0) !== 0n, sAmt = Number(word(l.data, 1)) / Math.pow(10, (t && t.stockDecimals) || 18);
          var usd = t && t.pair ? sAmt * pairUsd(t) : null;
          row({ tx: l.transactionHash, li: parseInt(l.logIndex, 16), token: tok, trader: "0x" + String(l.topics[2] || "").slice(26), buy: buy, amount: Number(word(l.data, 2)) / 1e18, usd: usd, ts: blocks[l.blockNumber] }, true);
        }
        moving();
      } catch (e) { /* next tick retries */ } finally { busy = false; }
    }
    setInterval(poll, 2500); setInterval(function () { ago(); moving(); }, 5000); poll();
  };

  // stock history (7 d hourly) is loaded after the page renders (CDN-cached endpoint), one at a time
  (function loadHist() {
    var need = (D.stocks || []).filter(function (x) { return x.chainId === 99901 && !(x.hist && x.hist.length >= 2); }).map(function (x) { return x.sym; });
    var here = decodeURIComponent((location.pathname.match(/\/stock\/([^/?#]+)/) || [])[1] || "");
    if (here && need.indexOf(here) > 0) { need.splice(need.indexOf(here), 1); need.unshift(here); } // the open stock first
    (function next() {
      var s = need.shift(); if (!s) return;
      fetch("/api/v8/stock-hist?sym=" + encodeURIComponent(s) + "&chainId=99901").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
        if (j && j.hist && j.hist.length >= 2) {
          HIST[s] = j.hist.slice(); var srv = (D.stocks || []).filter(function (x) { return x.sym === s; })[0]; if (j.chg24h != null && (!srv || srv.chg24h == null)) CHG[s] = j.chg24h; // v9 pre-filled 0 from the flat placeholder
          if (window.EX && window.EX.hist) window.EX.hist[s] = B.stockHist(s);
          // the open stock page shows its 24h change right away
          var t = window._tkTok; if (t && t.stock && t.tick === s && CHG[s] != null) { var c = document.getElementById("tkChg"); if (c) { var up = CHG[s] >= 0; c.textContent = (up ? "▲ +" : "▼ ") + Math.abs(CHG[s]).toFixed(2) + "%  ·  24h"; c.className = "tk-chg " + (up ? "up" : "down"); }
            document.querySelectorAll("#tkStats div, #tkStats > *").forEach(function (el) { if (/^24h change/.test(el.textContent || "") && el.lastElementChild) el.lastElementChild.textContent = (CHG[s] >= 0 ? "+" : "") + CHG[s].toFixed(2) + "%"; }); }
        }
      }).catch(function () {}).then(next);
    })();
  })();

  // Robinhood hidden (E2): drop its footer/doc links
  function hideRh() { if (!B.netVisible("robinhood")) document.querySelectorAll("[data-rh]").forEach(function (e) { e.remove(); }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hideRh); else hideRh();

  // keep stock prices live: /api/stocks is the same 60 s-cached on-chain read the server used
  setInterval(function () {
    if (document.hidden) return;
    fetch("/api/stocks", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.stocks) loadStocks(j.stocks); })
      .catch(function () {});
  }, 30000);
})();
