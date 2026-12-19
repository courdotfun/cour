/* COUR v8 data bridge (docs/V8_PORT_MAP.md).
 * Loaded in <head> before any v8 script. v8's render code is untouched; the seams in
 * scripts/extract-v8-doc.mjs point v8's fake data at these functions instead.
 * Data comes from window.__V8DATA__ (server-injected, real: indexer + chain) and is kept
 * fresh by polling our own API (same origin only). Never invents a number. */
(function () {
  var D = window.__V8DATA__ || { tokens: [], stocks: [], topUsers: [], nativeUsd: null };

  // Requests cancelled because the page is being left (navigation / reload / tab close) or aborted on
  // purpose are not errors: WebKit rejects them as "… due to access control checks" / "Load failed".
  // While leaving, or for an AbortError, swallow the rejection so it never reaches the console.
  // Real failures (server errors, bad JSON, revert messages) are untouched.
  var LEAVING = false, LEAVE_T = 0, INFLIGHT = [];
  // WebKit prints "Fetch API cannot load … due to access control checks" for a request the NAVIGATION
  // cancels (before pagehide, whatever .catch the caller has). So same-origin READ requests (GET, and
  // POST /api/rpc — read-only allowlist) carry our own AbortController and are aborted when the page is
  // left: the browser then sees a plain AbortError. Writes (auth, upload, …) are never touched.
  if (window.fetch && window.AbortController) {
    var nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = typeof input === "string" ? input : input instanceof URL ? input.href : null;
      var method = String((init && init.method) || "GET").toUpperCase();
      var same = url != null && (url.charAt(0) === "/" && url.charAt(1) !== "/" || url.indexOf(location.origin + "/") === 0);
      var read = method === "GET" || (method === "POST" && /^(https?:\/\/[^/]+)?\/api\/rpc(\?|$)/.test(url || ""));
      if (!same || !read) return nativeFetch(input, init);
      // a caller's own signal (viem's request timeout) still works: it aborts ours
      var ac = new AbortController(), own = init && init.signal;
      if (own) { if (own.aborted) ac.abort(own.reason); else own.addEventListener("abort", function () { ac.abort(own.reason); }, { once: true }); }
      var p = nativeFetch(input, Object.assign({}, init, { signal: ac.signal }));
      INFLIGHT.push(ac);
      var done = function () { var i = INFLIGHT.indexOf(ac); if (i >= 0) INFLIGHT.splice(i, 1); };
      p.then(done, done);
      return p;
    };
  }
  function leaving() {
    LEAVING = true;
    INFLIGHT.splice(0).forEach(function (ac) { try { ac.abort(); } catch (e) {} });
    // still here 3 s later (wallet deep link, download, cancelled navigation)? then we did not leave:
    // real failures must surface again
    clearTimeout(LEAVE_T); LEAVE_T = setTimeout(function () { LEAVING = false; }, 3000);
  }
  ["pagehide", "beforeunload"].forEach(function (ev) { window.addEventListener(ev, leaving); });
  window.addEventListener("pageshow", function (e) { if (e.persisted) LEAVING = false; }); // back/forward cache restore
  function cancelled(e) { return LEAVING || (!!e && e.name === "AbortError"); }
  window.addEventListener("unhandledrejection", function (e) { if (cancelled(e.reason)) e.preventDefault(); });
  window.__courCancelled = cancelled;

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
    /** real fee of the hop pair asset → native coin; v9's own fee where the chain has none */
    hopFee: function (sym, dflt) { var h = D.hopFees || {}; return h[sym] != null ? h[sym] : dflt; },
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
    if (pf) { PFS[a] = pf; PFS_AT[a] = Date.now(); }
    ACT_AT[a] = 0; // a trade just happened (or a fresh connect): activity re-reads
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
  // Indexer + realtime merge. PEND[a] = trades seen on-chain (RPC logs / own receipts) that the indexer
  // does not have yet, newest first; they stay on screen (row, price, holder changes) until the indexer
  // returns the same txHash:logIndex. BASE[a] = the indexer's own holder list/count, before overlay.
  var PEND = {}, SEEN = {}, BASE = {};
  function tkey(x) { return String(x.tx).toLowerCase() + ":" + (x.li == null ? "" : x.li); }
  function markSeen(a, list) { var S = SEEN[a] || (SEEN[a] = {}); (list || []).forEach(function (x) { S[tkey(x)] = 1; }); return S; }
  function mergeIndexer(a, j) {
    BASE[a] = { holders_: (j.holders_ || []).slice(), holders: j.holders };
    var have = {}; (j.trades || []).forEach(function (x) { have[tkey(x)] = 1; });
    var cut = Date.now() / 1000 - 900; // never keep a pending trade longer than 15 min
    var pend = (PEND[a] || []).filter(function (x) { return !have[tkey(x)] && (x.ts || 0) >= cut; });
    PEND[a] = pend;
    markSeen(a, j.trades);
    if (pend.length) {
      j.trades = pend.concat(j.trades || []).slice(0, 30);
      if (pend[0].priceUsd) j.priceUsd = pend[0].priceUsd;
    }
    applyHolders(a, j);
    return j;
  }
  /** indexer holders + the holder changes of still-pending trades (oldest → newest) */
  function applyHolders(a, d) {
    var base = BASE[a]; if (!base || !d) return;
    var list = base.holders_.map(function (h) { return { address: h.address, amount: h.amount, pct: h.pct }; }), count = base.holders;
    (PEND[a] || []).slice().reverse().forEach(function (x) {
      if (!x.hold) return;
      x.hold.forEach(function (h) {
        var i = -1; list.forEach(function (y, k) { if (y.address === h.addr) i = k; });
        if (i >= 0) list.splice(i, 1);
        if (h.after > 0) list.push({ address: h.addr, amount: h.after, pct: (h.after / 1e9) * 100 });
        if (count != null) count = Math.max(0, count + h.delta);
      });
    });
    list.sort(function (x, y) { return y.amount - x.amount; });
    d.holders_ = list.slice(0, 12); d.holders = count;
  }
  if (D.token && D.token.address) { DET[D.token.address] = D.token; DET_AT[D.token.address] = Date.now(); BASE[D.token.address] = { holders_: (D.token.holders_ || []).slice(), holders: D.token.holders }; markSeen(D.token.address, D.token.trades); }
  function addrOf(t) { return String((t && t.address) || "").toLowerCase(); }
  function fmtK(n) { n = +n || 0; return n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(2) + "K" : n.toFixed(2); }
  function ago(ts) { var s = Math.max(0, Math.floor(Date.now() / 1000 - ts)); return s < 60 ? s + "s" : s < 3600 ? Math.floor(s / 60) + "m" : s < 86400 ? Math.floor(s / 3600) + "h" : Math.floor(s / 86400) + "d"; }
  function onTok(t) { return window._tkTok === t && document.getElementById("token") && document.getElementById("token").classList.contains("active"); }
  function fetchDetail(t, cb) {
    var a = addrOf(t); if (!a || LOADING[a]) return; LOADING[a] = 1;
    fetch("/api/v8/token?address=" + a, { cache: "no-store" }).then(function (r) {
      // 503 = the chain / indexer READ failed: an error to show (and retry), never "not found"
      if (r.status === 503) { B.readError("token " + a, "This token's data could not be read right now — retrying."); return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      LOADING[a] = 0; if (!j) return;
      B.readErrorClear("token " + a);
      var prev = DET[a]; DET[a] = mergeIndexer(a, j); DET_AT[a] = Date.now();
      if (j.priceUsd) t.lastPriceUsd = j.priceUsd;
      var hk = function (x) { return JSON.stringify((x && x.holders_) || []) + "|" + (x && x.holders); };
      var changed = !prev || (j.trades[0] && (!prev.trades[0] || prev.trades[0].tx !== j.trades[0].tx)) || hk(prev) !== hk(j);
      if (changed && cb) cb();
    }).catch(function () { LOADING[a] = 0; });
  }
  // B must be assigned before any top-level B.x = … below (hoisted var would be undefined — broke the whole bridge)
  var B = window.__V8BRIDGE__;
  // ---- READ ERRORS: a failed on-chain read is shown as an error, never as "no price" / "not found" (owner) ----
  var RE = {};
  function reBanner() {
    var keys = Object.keys(RE), el = document.getElementById("courReadErr");
    if (!keys.length) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement("div"); el.id = "courReadErr"; el.setAttribute("role", "status");
      el.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;max-width:min(560px,92vw);padding:9px 14px;border-radius:10px;font:600 12.5px/1.4 var(--mono,monospace);background:#3a1414;color:#ffb4b4;border:1px solid #7a2a2a;box-shadow:0 6px 24px rgba(0,0,0,.35)";
      document.body.appendChild(el);
    }
    el.textContent = "⚠ " + (keys.length === 1 ? RE[keys[0]] : "Some on-chain data could not be read right now (" + keys.length + " sources) — retrying. Values shown as \"—\" may be missing, not zero.");
  }
  B.readError = function (key, msg) { RE[key] = msg; reBanner(); };
  B.readErrorClear = function (key) { if (RE[key]) { delete RE[key]; reBanner(); } };
  // errors the server hit while building this page (lib/server/readErrors.ts)
  (D.readErrors || []).forEach(function (e) { RE["srv:" + e.source] = "Some prices could not be read right now (" + e.source + ") — retrying."; });
  if (D.tokenReadError) RE["srv:token"] = "This token's data could not be read right now — retrying.";
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", reBanner); else reBanner();
  // server-side page errors clear themselves after the next successful snapshot reload
  setTimeout(function () { Object.keys(RE).forEach(function (k) { if (k.indexOf("srv:") === 0) delete RE[k]; }); reBanner(); }, 120000);

  function refreshOpen(t) {
    if (!onTok(t)) return;
    var amt = document.getElementById("ordAmt");
    if (!amt || !amt.value) { window.openToken(t.tick); return; } // full v8 re-render (stats/about/chart)
    if (window.tkSetTf) window.tkSetTf(window._tkTf || "1M");
    if (window.tkTab) window.tkTab(window._tkTradeTab || "trades", null);
  }
  B.fmtK = fmtK;
  /** explorer link for a chain ("tx" | "address" | "token"); "" when the chain has no explorer
   *  configured (callers hide the link). Robinhood: robin.etherscan.io; alt = Blockscout. */
  B.explorerUrl = function (chainId, kind, id, alt) {
    var n = null; Object.keys(D.nets || {}).forEach(function (k) { if (D.nets[k] && D.nets[k].chainId === chainId) n = D.nets[k]; });
    var base = n ? (alt ? n.explorerAlt : n.explorer) : "";
    return base && id ? String(base).replace(/\/$/, "") + "/" + kind + "/" + id : "";
  };
  /** market cap = live price × 1,000,000,000 supply (fixed supply, so FDV = market cap) */
  function mcFmt(v) { return !(v > 0) ? "0" : v >= 1e9 ? (v / 1e9).toFixed(2) + "B" : v >= 1e6 ? (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? (v / 1e3).toFixed(2) + "K" : v.toFixed(2); }
  B.tokenPx = function (t) {
    if (t && t.stock) return PX[t.tick] || 0;
    var d = DET[addrOf(t)], p = (d && d.priceUsd) || (t && t.lastPriceUsd) || 0;
    if (t && p > 0) { t.mc = mcFmt(p * 1e9); t.fdv = t.mc; t._mc = p * 1e9; } // every card / page reads the live value
    return p;
  };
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
  // No trade in a bucket = a flat candle at the previous close (the price did not move): the chart moves in realtime.
  // Rebuilt every second; v9's own open-candle easing (tgt) animates the move.
  // =====================================================================
  var TFS = { "1S": 1, "5S": 5, "1M": 60, "5M": 300, "1H": 3600, "4H": 14400, "1D": 86400 };
  var NC = 600, PTS = {}, PTS_ID = {}, BASE = {}, BASE_AT = {}, SP_AT = {};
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
    // 24h change from the same real points (token younger than 24h: since its first trade)
    if (!t.stock) {
      var P = PTS[keyOf(t)] || [], cut = Date.now() / 1000 - 86400, ref = null;
      for (var i = 0; i < P.length; i++) { if (P[i].t <= cut) ref = P[i].p; else { if (ref == null) ref = P[i].p; break; } }
      if (ref > 0 && px > 0) {
        t.chg = Math.round((px / ref - 1) * 10000) / 100;
        var ce = document.getElementById("tkChg"); if (ce) { var up = t.chg >= 0; ce.textContent = (up ? "▲ +" : "▼ ") + Math.abs(t.chg).toFixed(2) + "%  ·  24h"; ce.className = "tk-chg " + (up ? "up" : "down"); }
      }
    }
    if (pr && px > 0 && window.tkFmtP) pr.textContent = "$" + window.tkFmtP(px);
  }, 1000);
  // ---- pair assets (crypto + stock tokens): Recent trades = the Swap events of the asset's Uniswap v4
  //      pool (same swaps as the realtime chart), refreshed every 4 s while the page is open ----
  var STR = {}, STR_AT = {}, STR_BUSY = {};
  function pairAddr(s) { var a = ""; (D.pairs || []).forEach(function (p) { if (p.symbol === s) a = p.address; }); return a; }
  function loadStockTrades(s) {
    if (STR_BUSY[s]) return; STR_BUSY[s] = 1;
    fetch("/api/v8/stock-trades?sym=" + encodeURIComponent(s) + "&chainId=" + CHAIN).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      STR_BUSY[s] = 0; if (!j) return;
      var prev = STR[s], changed = !prev || JSON.stringify((prev[0] || {}).tx) + prev.length !== JSON.stringify(((j.trades || [])[0] || {}).tx) + (j.trades || []).length;
      STR[s] = j.trades || []; STR_AT[s] = Date.now();
      var t = window._tkTok; if ((changed || !prev) && t && t.stock && t.tick === s && (window._tkTradeTab || "trades") === "trades") { var el = document.getElementById("tkTradeList"); if (el) el.innerHTML = B.tradesHTML(t); }
    }).catch(function () { STR_BUSY[s] = 0; });
  }
  setInterval(function () { var t = window._tkTok, v = document.getElementById("token"); if (t && t.stock && v && v.classList.contains("active") && !document.hidden) loadStockTrades(t.tick); }, 4000);
  function stockTradeRow(x, s) {
    var buy = x.side === "buy", fp = function (v) { return window.tkFmtP ? window.tkFmtP(v) : (+v).toFixed(2); };
    var tu = x.tx ? B.explorerUrl(CHAIN, "tx", x.tx) : "", txs = x.tx ? x.tx.slice(0, 6) + "…" + x.tx.slice(-4) : "";
    var sub = "$" + fmtK(x.valueUsd) + (txs ? " · " + (tu ? '<a class="cour-xl" href="' + tu + '" target="_blank" rel="noopener">tx ' + txs + "</a>" : "tx " + txs) : "");
    var agH = tu ? '<a class="cour-xl" href="' + tu + '" target="_blank" rel="noopener" title="View transaction">' + ago(x.ts) + " ↗</a>" : ago(x.ts);
    return '<div class="tk-trow"><div class="tk-tside ' + (buy ? "buy" : "sell") + '">' + (buy ? "↗" : "↘") + '</div><div class="tk-tamt"><b>' + (buy ? "Bought " : "Sold ") + fmtK(x.amount) + " " + s + "</b><span>" + sub + '</span></div><div class="tk-tprice"><b>$' + fp(x.priceUsd) + "</b><span>Uniswap v4</span></div><div class=\"tk-ttime\">" + agH + "</div></div>";
  }
  // Holders: no real holder list for pair assets → the tab is replaced by an explorer link
  function holdersTabFor(t) {
    var tabs = document.querySelector("#token .tk-tabs"); if (!tabs) return;
    var hb = null; tabs.querySelectorAll(".tk-tab").forEach(function (b) { if (/holders/i.test(b.textContent)) hb = b; });
    var lk = tabs.querySelector(".tk-hx"), ex = t && t.stock ? B.explorerUrl(CHAIN, "token", pairAddr(t.tick)) || B.explorerUrl(CHAIN, "address", pairAddr(t.tick)) : "";
    if (hb) hb.style.display = t && t.stock ? "none" : "";
    if (t && t.stock && ex) { if (!lk) { lk = document.createElement("a"); lk.className = "tk-hx cour-xl"; lk.target = "_blank"; lk.rel = "noopener"; lk.textContent = "View holders on explorer ↗"; tabs.appendChild(lk); } lk.href = ex; lk.style.display = ""; }
    else if (lk) lk.style.display = "none";
  }
  (function () { var c = document.createElement("style"); c.textContent = "#token .tk-tabs{align-items:center}#token .tk-hx{margin-left:auto;font:600 12.5px var(--sans);color:var(--muted);text-decoration:none;white-space:nowrap}#token .tk-hx:hover{color:var(--text)}"; document.head.appendChild(c); })();
  B.tradesHTML = function (t) {
    holdersTabFor(t);
    if (t && t.stock) {
      var L = STR[t.tick];
      if (!L || Date.now() - (STR_AT[t.tick] || 0) > 4000) loadStockTrades(t.tick);
      if (!L) return '<div class="pf-empty">Loading trades…</div>';
      if (!L.length) return '<div class="pf-empty">No swaps in the last 13 hours.</div>';
      return L.slice(0, 15).map(function (x) { return stockTradeRow(x, t.tick); }).join("");
    }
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
    if (t && t.stock) return B.tradesHTML(t); // the Holders tab is hidden for pair assets (explorer link instead)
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
  // every 2.5 s — the COUR hook's Trade(token, …) event, one per swap in both phases (bonding curve and
  // locked LP live in the same v4 pool) — drawn with v9's own new-row flash + chart feedback, then reconciled
  // with the indexer (holders, %, stats). Trader = tx.from (the swap caller in the event is a router).
  // Latency (block timestamp → row on screen) is kept in window.__courLatency.
  // =====================================================================
  var T_TRADE = "0xe89daa9d1b4df5065ace41fcda035c774cf5f249c4720917af5a7b3f81ae3940"; // COURHook Trade(address indexed token, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint160 sqrtPriceX96)
  var RT = { a: null, from: 0, busy: false }, LAT = (window.__courLatency = []);
  function hex(n) { return "0x" + n.toString(16); }
  function topicOf(a) { return "0x" + a.slice(2).toLowerCase().padStart(64, "0"); }
  function word(d, i) { return BigInt("0x" + (d.slice(2 + 64 * i, 2 + 64 * (i + 1)) || "0")); }
  function i128(x) { x = x & ((1n << 128n) - 1n); return x >= 1n << 127n ? x - (1n << 128n) : x; }
  function stockUsdOf(d) { return (d.pair && PX[d.pair]) || d.stockUsd || null; }
  /** quote per whole token from a v4 sqrtPriceX96 (token = 18 decimals; v4 price = currency1/currency0, raw) */
  function priceFromSqrt(sqrtX96, tokenIs0, sdec) {
    var sq = Number(sqrtX96) / Math.pow(2, 96), P = sq * sq;
    return P > 0 ? (tokenIs0 ? P : 1 / P) * Math.pow(10, 18 - sdec) : null;
  }
  function tokenIsZeroOf(d) { return d.tokenIsZero != null ? !!d.tokenIsZero : String(d.address).toLowerCase() < String(d.stock).toLowerCase(); }
  function decodeLog(l, d) {
    var sdec = d.stockDecimals || 18, su = stockUsdOf(d);
    var ps = priceFromSqrt(word(l.data, 5), tokenIsZeroOf(d), sdec);
    // trader is filled with tx.from in ingest(); the event's sender is the swap caller (a router)
    return { side: word(l.data, 0) ? "buy" : "sell", amount: Number(word(l.data, 2)) / 1e18, trader: null, priceUsd: ps != null && su ? ps * su : null, source: d.graduated ? "pool" : "curve", tx: l.transactionHash, block: parseInt(l.blockNumber, 16), li: parseInt(l.logIndex, 16) };
  }
  function bumpCandles(arr, p, usd) {
    if (!arr) return;
    if (!arr.length) { arr.push({ o: p, c: p, h: p, l: p, v: 0 }, { o: p, c: p, h: p, l: p, v: usd }); return; }
    var k = arr[arr.length - 1]; k.c = p; k.h = Math.max(k.h, p); k.l = Math.min(k.l, p); k.v = (k.v || 0) + usd;
  }
  /** the log filter for a token's trades: the COUR hook's Trade event with this token as topic 1 (both phases) */
  function tradeFilter(a, d) {
    return d.hook ? { address: d.hook, topics: [T_TRADE, topicOf(a)] } : null;
  }
  function fmtMcap(v) { return !isFinite(v) || v <= 0 ? "0" : v >= 1e6 ? (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : v.toFixed(0); }
  function setStat(label, text) {
    document.querySelectorAll("#tkStats .tk-stat").forEach(function (el) {
      var l = el.querySelector(".tk-stat-l"), v = el.querySelector(".tk-stat-v");
      if (l && v && l.textContent === label) v.textContent = text;
    });
  }
  /** realtime holder changes: each new trader's balance before its first new trade and now (archive
   *  eth_call), so the count moves only when someone becomes / stops being a holder */
  async function rtHolders(t, a, d, fresh) {
    var by = {};
    fresh.forEach(function (x) { if (x.source !== "curve" || !/^0x[0-9a-f]{40}$/.test(x.trader)) return; var o = by[x.trader]; if (!o || x.block < o.first.block) by[x.trader] = { first: x, last: (o && o.last.block > x.block) ? o.last : x }; else if (x.block > o.last.block) o.last = x; });
    var who = Object.keys(by); if (!who.length) return;
    await Promise.all(who.map(function (w) {
      return Promise.all([balanceOfAt(a, w, hex(by[w].first.block - 1)), balanceOfAt(a, w, "latest")]).then(function (r) {
        var before = Number(r[0]) / 1e18, after = Number(r[1]) / 1e18;
        var h = { addr: w, after: after, delta: before === 0 && after > 0 ? 1 : before > 0 && after === 0 ? -1 : 0 };
        var x = by[w].last; (x.hold || (x.hold = [])).push(h);
      }).catch(function () { /* no holder change shown; the indexer reconcile fixes it */ });
    }));
    applyHolders(a, d);
    if (!onTok(t)) return;
    setStat("Holders", d.holders == null ? "—" : Number(d.holders).toLocaleString());
    if ((window._tkTradeTab || "trades") === "holders" && window.tkTab) window.tkTab("holders", null);
  }
  function balanceOfAt(token, who, tag) { return rpc("eth_call", [{ to: token, data: "0x70a08231" + who.slice(2).padStart(64, "0") }, tag]).then(function (h) { return BigInt(h || "0x0"); }); }
  /** show trade logs of the open token (from polling or from the user's own receipt): dedupe by
   *  txHash:logIndex, row flash, price, market cap, chart, holders; keep them until the indexer has them */
  async function ingest(t, a, d, logs, why) {
    var S = markSeen(a, d.trades);
    var fresh = logs.map(function (l) { return decodeLog(l, d); }).filter(function (x) { return !S[tkey(x)]; });
    fresh.forEach(function (x) { S[tkey(x)] = 1; }); // synchronously, so a poll and a receipt never both draw it
    if (!fresh.length) return;
    fresh.sort(function (x, y) { return y.block - x.block || y.li - x.li; }); // newest first
    // block timestamps (latency + row age)
    var blocks = {}; fresh.forEach(function (x) { blocks[x.block] = 1; });
    await Promise.all(Object.keys(blocks).map(function (b) {
      return rpc("eth_getBlockByNumber", [hex(+b), false]).then(function (blk) { blocks[b] = parseInt(blk.timestamp, 16); }).catch(function () { blocks[b] = Math.floor(Date.now() / 1000); });
    }));
    fresh.forEach(function (x) { x.ts = blocks[x.block]; });
    // trader = tx.from (one lookup per transaction)
    var froms = {}; fresh.forEach(function (x) { froms[x.tx] = null; });
    await Promise.all(Object.keys(froms).map(function (h) {
      return rpc("eth_getTransactionByHash", [h]).then(function (tx) { froms[h] = tx && tx.from ? String(tx.from).toLowerCase() : null; }).catch(function () {});
    }));
    fresh.forEach(function (x) { x.trader = froms[x.tx] || ""; });
    PEND[a] = fresh.concat(PEND[a] || []).sort(function (x, y) { return y.block - x.block || y.li - x.li; });
    d.trades = fresh.concat(d.trades).sort(function (x, y) { return (y.block || 0) - (x.block || 0) || (y.ts || 0) - (x.ts || 0) || (y.li || 0) - (x.li || 0); }).slice(0, 30);
    addPts(a, fresh.map(function (x) { return { id: x.tx + ":" + x.li, t: x.ts, p: x.priceUsd, v: x.priceUsd ? x.amount * x.priceUsd : 0 }; }));
    var last = d.trades[0], prevPx = B.tokenPx(t), newest = fresh[0] === last;
    if (newest && last.priceUsd) { d.priceUsd = last.priceUsd; t.lastPriceUsd = last.priceUsd; t._mc = last.priceUsd * 1e9; t.mc = fmtMcap(t._mc); }
    if (!onTok(t) || RT.a !== a && why === "poll") return;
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
    if (newest && last.priceUsd) {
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
      setStat("Market cap", "$" + t.mc);
      if (ath > 0 && last.priceUsd > ath && window.courOnAth) window.courOnAth(t.tick); // real new all-time high
      else {
        var ch = document.getElementById("tkChart");
        if (ch) { ch.classList.remove("tk-shake", "tk-nudge", "tk-drop", "tk-dropbig", "tk-athshake"); void ch.offsetWidth; ch.classList.add(pct <= -1.6 ? "tk-dropbig" : pct < 0 ? "tk-drop" : pct >= 1.2 ? "tk-drop" : "tk-nudge"); }
        if (pr) { pr.style.transition = "color .12s"; pr.style.color = up ? "#c3f53c" : "#f87171"; setTimeout(function () { pr.style.color = ""; }, 420); }
      }
    }
    var shown = Date.now();
    fresh.forEach(function (x) { var ms = shown - x.ts * 1000; LAT.push({ tx: x.tx, block: x.block, ms: ms, via: why }); try { console.info("[cour] trade on screen " + ms + " ms after its block via " + why + " (" + x.tx.slice(0, 10) + ")"); } catch (e) {} });
    while (LAT.length > 200) LAT.shift();
    rtHolders(t, a, d, fresh);
    // HyperIndex reconcile: exact holders + %, 24h volume, candles (indexer usually 5-60 s behind);
    // pending trades stay merged in until it has them
    [3000, 9000, 20000, 45000].forEach(function (ms) { setTimeout(function () { DET_AT[a] = 0; reconcile(t); }, ms); });
    if (window.__V8BRIDGE__.refreshBalances) window.__V8BRIDGE__.refreshBalances();
  }
  async function rtPoll() {
    var t = window._tkTok; if (!t || t.stock || !onTok(t) || document.hidden || RT.busy) return;
    var a = addrOf(t), d = DET[a]; if (!d || !d.hook) return;
    RT.busy = true;
    try {
      var head = Number(BigInt(await rpc("eth_blockNumber", [])));
      // first poll for this token: look back over the indexer's lag window (~700 blocks ≈ 75 s), so
      // trades the indexer has not reached yet show at once (already-indexed ones are deduped)
      if (RT.a !== a) { RT.a = a; RT.from = head - 700; }
      if (head < RT.from) return;
      var from = Math.max(RT.from, head - 2000), f = tradeFilter(a, d);
      if (!f) return;
      var logs = await rpc("eth_getLogs", [{ address: f.address, topics: f.topics, fromBlock: hex(from), toBlock: hex(head) }]);
      RT.from = head + 1;
      if (!logs || !logs.length || RT.a !== a) return;
      await ingest(t, a, d, logs, "poll");
    } catch (e) { /* rpc hiccup: next tick retries from the same block */ }
    finally { RT.busy = false; }
  }
  setInterval(rtPoll, 2500);
  // OPTIMISTIC — the user's own buy / sell / launch: read its receipt as soon as it is mined and draw
  // the trade from those logs (no wait for the next poll or the indexer); the poll dedupes it later.
  function receiptOf(hash, tries) {
    return rpc("eth_getTransactionReceipt", [hash]).then(function (r) {
      if (r && r.logs) return r;
      if (tries <= 0) return null;
      return new Promise(function (res) { setTimeout(res, 700); }).then(function () { return receiptOf(hash, tries - 1); });
    });
  }
  var RCPT = [];
  B.onReceiptLogs = function (f) { RCPT.push(f); };
  window.addEventListener("cour:tx-done", function (e) {
    var dt = (e && e.detail) || {};
    if (!/^0x[0-9a-fA-F]{64}$/.test(dt.hash || "") || (dt.chainId && dt.chainId !== CHAIN)) return;
    receiptOf(dt.hash, 20).then(function (r) {
      if (!r || r.status === "0x0") return;
      RCPT.forEach(function (f) { try { f(r.logs); } catch (x) {} });
      var t = window._tkTok; if (!t || t.stock) return;
      var a = addrOf(t), d = DET[a]; if (!d || !d.hook) return;
      var f = tradeFilter(a, d); if (!f) return;
      var mine = r.logs.filter(function (l) { return String(l.address).toLowerCase() === String(f.address).toLowerCase() && l.topics[0] === f.topics[0] && String(l.topics[1]).toLowerCase() === String(f.topics[1]).toLowerCase(); });
      if (mine.length) ingest(t, a, d, mine, "receipt");
    }).catch(function () {});
  });

  // =====================================================================
  // TRADES — v8's order modal "Confirm" → COURRouter (curve / v4 pool), via the app's tested
  // chain layer (public/v8/cour-chain.js): quote → minOut (slippage) → guard → approve → send.
  // =====================================================================
  var SLIPPAGE_BPS = 100;
  function decStr(n, d) { var x = Number(n); if (!(x > 0)) return "0"; return x.toFixed(Math.min(d, 12)).replace(/(\.\d*?[1-9])0+$/, "$1").replace(/\.0+$/, ""); }
  // ---- multi-tx flows: "Step i of n · what" above the button; errors on their own line (#13, #5) ----
  function lineEl(anchor, id, cls) {
    if (!anchor || !anchor.parentNode) return null;
    var el = document.getElementById(id);
    if (!el) { el = document.createElement("div"); el.id = id; el.className = cls; }
    var want = id.indexOf("Err") >= 0 ? anchor.nextSibling : anchor;
    if (el.parentNode !== anchor.parentNode || (id.indexOf("Err") >= 0 ? el.previousSibling !== anchor : el.nextSibling !== anchor)) anchor.parentNode.insertBefore(el, want);
    return el;
  }
  function mkSteps(onPhase, plan, anchor) {
    var S = { L: plan.slice(), i: 0, appr: false };
    function show() { var el = lineEl(anchor || document.getElementById("ocGo"), "courStep", "cour-step"); if (el) { el.textContent = S.i ? "Step " + S.i + " of " + S.L.length + " · " + S.L[S.i - 1] : ""; el.style.display = S.i ? "" : "none"; } }
    S.go = function (label) { S.i++; if (S.L[S.i - 1] !== label) S.L.splice(S.i - 1, 0, label); S.appr = false; show(); };
    // an approval the contract helper sends on its own becomes its own visible step
    S.ph = function (p, x) {
      if (p === "approve" && !S.appr) { S.L.splice(S.i - 1, 0, "Approve " + (S.asset || "token")); S.appr = true; show(); }
      else if (p === "confirm" && S.appr) { S.appr = false; S.i++; show(); }
      if (onPhase) onPhase(p, x);
    };
    S.raw = function (p, x) { if (onPhase) onPhase(p, x); };
    S.end = function () { S.i = 0; show(); };
    return S;
  }
  /** show an error under the button (never as the button's label) */
  B.showErr = function (anchor, e, action) {
    var el = lineEl(anchor, anchor && anchor.id === "ocGo" ? "courOrdErr" : "courCtErr", "cour-err");
    var st = document.getElementById("courStep"); if (st) st.style.display = "none";
    if (!el) return;
    el.textContent = B.friendly(e, action); el.style.display = "";
    clearTimeout(el._t); el._t = setTimeout(function () { el.style.display = "none"; }, 9000);
  };
  B.clearErr = function () { ["courOrdErr", "courCtErr"].forEach(function (id) { var e = document.getElementById(id); if (e) e.style.display = "none"; }); };
  async function tokBal(token, who) { return balanceOf(token, who); }

  // =====================================================================
  // ELYSIUM TRADING (Uniswap v4 chains) — every "Pay with" / "Receive in" asset works:
  //   HYPE (native), KNTQ, the token's pair asset, any other pair asset. Each leg is one
  //   wallet tx, shown as "Step i of n · …": wrap/unwrap (no fee), v4 swap, router buy/sell.
  // =====================================================================
  function v4Asset(chainId, sym) {
    var st = null; (D.stocks || []).forEach(function (x) { if (x.sym === sym && (x.chainId || CHAIN) === chainId) st = x; });
    if (!st) return null;
    var pa = window.COURChain.findPairAsset(chainId, st.token);
    return { sym: sym, token: String(st.token).toLowerCase(), dec: (pa && pa.decimals) || 18 };
  }
  function slip(x) { return (x * BigInt(10000 - SLIPPAGE_BPS)) / 10000n; }
  function isWr(C, chainId, a) { return String(a).toLowerCase() === String(C.wrappedNative(chainId) || "").toLowerCase(); }
  function legNative(C, chainId, asset, sym) { return isWr(C, chainId, asset) ? "Unwrap WHYPE → HYPE" : "Swap " + sym + " → HYPE"; }
  function legFromNative(C, chainId, asset, sym) { return isWr(C, chainId, asset) ? "Wrap HYPE → WHYPE" : "Swap HYPE → " + sym; }
  async function toNative(C, chainId, X, amt, S) {
    var out = await C.quoteAssetToNative(chainId, X.token, amt);
    var leg = legNative(C, chainId, X.token, X.sym);
    // Permit2 approvals (first time only) become their own steps, then the swap/unwrap itself
    return (await C.assetToNative({ chainId: chainId, asset: X.token, amountIn: amt, minOut: slip(out), onPhase: S.raw, onStep: function (l) { S.go(/^(Unwrap|Swap)/.test(l) ? leg : l); } })).received;
  }
  async function fromNative(C, chainId, X, wei, S) {
    if (!(wei > 0n)) throw err("The previous step returned no HYPE. Please try again.");
    try { console.info("[cour] leg HYPE → " + X.sym + " with " + String(wei) + " wei"); } catch (x) {}
    var exp = await C.quoteNativeToAsset(chainId, X.token, wei);
    S.go(legFromNative(C, chainId, X.token, X.sym));
    return (await C.nativeToAsset({ chainId: chainId, asset: X.token, amountIn: wei, minOut: slip(exp), onPhase: S.raw })).received;
  }
  /** phases of one contract call → steps: an approval lands on its own (planned) step, then the main one */
  function phaseTo(S, apprLabel, mainLabel, onPhase) {
    return function (p, x) {
      if (p === "approve") { if (S.L[S.i - 1] !== apprLabel) S.go(apprLabel); S.appr = true; }
      else if (p === "confirm") { S.appr = false; if (S.L[S.i - 1] !== mainLabel) S.go(mainLabel); }
      if (onPhase) onPhase(p, x);
    };
  }
  async function allowanceTo(token, me, spenderKey) {
    var n = chainNet(), sp = n && n[spenderKey]; if (!sp) return null;
    try { return BigInt(await rpc("eth_call", [{ to: token, data: "0xdd62ed3e" + pad64(me) + pad64(sp) }, "latest"])); } catch (x) { return null; }
  }
  /** does selling need a token approval to the router first? (so the step list is right from the start) */
  async function sellApprovalNeeded(token, me, o) {
    var n = chainNet(), r = n && n.router; if (!r) return false;
    try {
      var al = BigInt(await rpc("eth_call", [{ to: token, data: "0xdd62ed3e" + pad64(me) + pad64(r) }, "latest"]));
      var ex = B.takeExact && B.takeExact("sell", o.payKey, o.tok);
      var need = ex != null ? ex : window.COURChain.toRaw(decStr(o.tokens, 18), 18);
      return al < need;
    } catch (x) { return false; }
  }
  async function tradeV4(o, C, chainId) {
    var NATIVE = o.payKey === "C:HYPE" || o.payKey === "C:ETH";
    var other = NATIVE ? null : v4Asset(chainId, o.payKey.slice(2));
    if (!NATIVE && !other) throw err("Choose HYPE, KNTQ or a listed asset.");
    var ex = o.noExact ? null : B.takeExact && B.takeExact(o.side, o.payKey, o.tok), hash, S;
    var me = C.getWallet().address;
    if (o.tok.stock) {
      // the token IS a pair asset (stock token / KNTQ / WHYPE page)
      var A = v4Asset(chainId, o.tok.tick); if (!A) throw err("This asset isn't tradable here yet.");
      if (other && other.token === A.token) throw err("Choose a different asset to pay with.");
      var permA = o.side === "buy" ? (NATIVE ? [] : await C.permitStepsNeeded(chainId, other.token, me, 1n)) : await C.permitStepsNeeded(chainId, A.token, me, 1n);
      S = mkSteps(o.onPhase, o.side === "buy"
        ? (NATIVE ? [] : permA.concat([legNative(C, chainId, other.token, other.sym)])).concat([legFromNative(C, chainId, A.token, A.sym)])
        : permA.concat([legNative(C, chainId, A.token, A.sym)]).concat(other ? [legFromNative(C, chainId, other.token, other.sym)] : []), o.stepAnchor);
      try {
        if (o.side === "buy") {
          var wei = NATIVE ? (ex != null ? ex : C.toRaw(decStr(o.amount, 18), 18)) : await toNative(C, chainId, other, ex != null ? ex : C.toRaw(decStr(o.amount, other.dec), other.dec), S);
          var expB = await C.quoteNativeToAsset(chainId, A.token, wei);
          S.go(legFromNative(C, chainId, A.token, A.sym));
          var r1 = await C.nativeToAsset({ chainId: chainId, asset: A.token, amountIn: wei, minOut: slip(expB), onPhase: S.raw }); hash = r1.hash;
        } else {
          var aIn = ex != null ? ex : C.toRaw(decStr(o.tokens, A.dec), A.dec);
          var weiS = await toNative(C, chainId, A, aIn, S);
          if (other) await fromNative(C, chainId, other, weiS, S);
        }
      } finally { S.end(); }
      hash = hash || "";
      try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: A.token, chainId: chainId, hash: hash } })); } catch (x) {}
      return { hash: hash, url: hash ? C.explorerTxUrl(chainId, hash) : "" };
    }
    // COUR token: its curve / pool trades against its pair asset P
    var token = o.tok.address, m = await C.loadMarket(chainId, token);
    var pa = C.findPairAsset(chainId, m.stock), P = { sym: pa ? pa.symbol : "pair", token: String(m.stock).toLowerCase(), dec: m.stockDecimals };
    var payIsP = other && other.token === P.token;
    var permP = o.side === "buy" ? (payIsP || NATIVE ? [] : await C.permitStepsNeeded(chainId, other.token, me, 1n)) : (payIsP ? [] : await C.permitStepsNeeded(chainId, P.token, me, 1n));
    S = mkSteps(o.onPhase, o.side === "buy"
      ? (payIsP ? [] : (NATIVE ? [] : permP.concat([legNative(C, chainId, other.token, other.sym)])).concat([legFromNative(C, chainId, P.token, P.sym)])).concat((await allowanceTo(P.token, me, "router")) === 0n ? ["Approve " + B.dispSym(P.sym)] : []).concat(["Buy $" + o.tok.tick])
      : (await sellApprovalNeeded(token, me, o) ? ["Approve $" + o.tok.tick] : []).concat(["Sell $" + o.tok.tick]).concat(payIsP ? [] : permP.concat([legNative(C, chainId, P.token, P.sym)]).concat(other ? [legFromNative(C, chainId, other.token, other.sym)] : [])), o.stepAnchor);
    S.asset = B.dispSym(P.sym);
    try {
      if (o.side === "buy") {
        var pIn;
        if (payIsP) pIn = ex != null ? ex : C.toRaw(decStr(o.amount, P.dec), P.dec);
        else {
          var w2 = NATIVE ? (ex != null ? ex : C.toRaw(decStr(o.amount, 18), 18)) : await toNative(C, chainId, other, ex != null ? ex : C.toRaw(decStr(o.amount, other.dec), other.dec), S);
          pIn = await fromNative(C, chainId, P, w2, S);
        }
        var qB = await C.quoteTrade({ market: m, side: "buy", pay: "pair", amountIn: pIn, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
        hash = await C.buy({ chainId: chainId, token: token, stock: m.stock, stockIn: pIn, minOut: qB.minOut, onPhase: phaseTo(S, "Approve " + B.dispSym(P.sym), "Buy $" + o.tok.tick, o.onPhase) });
      } else {
        var tIn = ex != null ? ex : C.toRaw(decStr(o.tokens, 18), 18);
        var qS = await C.quoteTrade({ market: m, side: "sell", pay: "pair", amountIn: tIn, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
        S.asset = "$" + o.tok.tick;
        hash = await C.sell({ chainId: chainId, token: token, tokensIn: tIn, minOut: qS.minOut, onPhase: phaseTo(S, "Approve $" + o.tok.tick, "Sell $" + o.tok.tick, o.onPhase) });
        if (!payIsP) {
          var rc = await rpc("eth_getTransactionReceipt", [hash]);
          var bn = rc && rc.blockNumber ? BigInt(rc.blockNumber) : null;
          var gotP = bn ? (await balanceOf(m.stock, me, "0x" + bn.toString(16))) - (await balanceOf(m.stock, me, "0x" + (bn - 1n).toString(16))) : 0n;
          if (gotP > 0n) {
            var weiP = await toNative(C, chainId, P, gotP, S);
            if (other) await fromNative(C, chainId, other, weiP, S);
          }
        }
      }
    } finally { S.end(); }
    try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: token, chainId: chainId, hash: hash } })); } catch (x) {}
    DET_AT[addrOf(o.tok)] = 0; CND[addrOf(o.tok)] = {};
    return { hash: hash, url: C.explorerTxUrl(chainId, hash) };
  }
  // ---- wallet modal: Swap and Send are real (same engine as buy / sell) ----
  function keyAsset(key) {
    var k = String(key || ""), sym = k.slice(2), out = null;
    if (k.indexOf("C:") === 0) return { native: true, sym: sym, dec: 18 };
    if (k.indexOf("S:") === 0) {
      (D.pairs || []).forEach(function (p) { if (p.symbol === sym) out = { sym: sym, address: p.address, dec: p.decimals }; });
      if (!out) (D.stocks || []).forEach(function (x) { if (x.sym === sym) out = { sym: sym, address: x.token, dec: x.decimals || 18 }; });
      return out;
    }
    if (k.indexOf("T:") === 0) { (D.tokens || []).forEach(function (t) { if (t.tick === sym && t.address) out = { sym: sym, address: t.address, dec: 18, tok: t }; }); return out; }
    return null;
  }
  function num(v) { var x = Number(String(v).replace(",", ".")); return x > 0 ? x : 0; }
  B.wallet.swap = async function (fk, tk, amt) {
    B.clearErr();
    var C = window.COURChain; if (!C) throw err("Still loading — try again in a second.");
    if (!C.getWallet().address && cur) await C.connect(cur);
    var chainId = CHAIN, a = num(amt), anchor = document.getElementById("wmGo");
    if (!(a > 0)) throw err("Enter an amount.");
    if (fk === tk) throw err("Choose two different assets.");
    if (!C.isV4Chain(chainId)) throw err("Swaps run on Elysium. Switch the network to Elysium.");
    var F = keyAsset(fk), T = keyAsset(tk); if (!F || !T) throw err("This asset can't be swapped here yet.");
    var base = { noExact: true, stepAnchor: anchor, onPhase: function (p) { if (anchor) anchor.textContent = B.phaseText(p); } };
    var o;
    if (F.tok) o = Object.assign({ tok: F.tok, side: "sell", payKey: tk, tokens: a }, base);          // sell a COUR token
    else if (T.tok) o = Object.assign({ tok: T.tok, side: "buy", payKey: fk, amount: a }, base);       // buy a COUR token
    else if (!T.native) o = Object.assign({ tok: { stock: true, tick: T.sym, chainId: chainId }, side: "buy", payKey: fk, amount: a }, base);
    else o = Object.assign({ tok: { stock: true, tick: F.sym, chainId: chainId }, side: "sell", payKey: tk, tokens: a }, base);
    var r = await tradeV4(o, C, chainId);
    setTimeout(loadBalances, 400);
    return r;
  };
  B.wallet.send = async function (key, to, amt) {
    B.clearErr();
    var C = window.COURChain; if (!C) throw err("Still loading — try again in a second.");
    if (!/^0x[0-9a-fA-F]{40}$/.test(String(to || "").trim())) throw err("Enter a valid 0x address.");
    if (!cur) throw err("Connect your wallet first.");
    if (!C.getWallet().address) await C.connect(cur);
    var A = keyAsset(key), a = num(amt); if (!A) throw err("This asset can't be sent here yet."); if (!(a > 0)) throw err("Enter an amount.");
    var me = C.getWallet().address, hex = "0x" + CHAIN.toString(16);
    var cid = await cur.request({ method: "eth_chainId" });
    if (parseInt(cid, 16) !== CHAIN) await cur.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
    var raw = C.toRaw(decStr(a, A.dec), A.dec), tx;
    to = String(to).trim();
    if (A.native) tx = { from: me, to: to, value: "0x" + raw.toString(16) };
    else tx = { from: me, to: A.address, value: "0x0", data: "0xa9059cbb" + pad64(to) + raw.toString(16).padStart(64, "0") };
    var anchor = document.getElementById("wmGo"); if (anchor) anchor.textContent = B.phaseText("confirm");
    var hash = await cur.request({ method: "eth_sendTransaction", params: [tx] });
    if (anchor) anchor.textContent = B.phaseText("pending");
    for (var i = 0; i < 90; i++) {
      var rc = await rpc("eth_getTransactionReceipt", [hash]).catch(function () { return null; });
      if (rc) { if (rc.status !== "0x1") throw err("The transfer failed on-chain."); break; }
      await new Promise(function (r) { setTimeout(r, 1000); });
    }
    setTimeout(loadBalances, 400);
    return { hash: hash, url: C.explorerTxUrl(CHAIN, hash) };
  };

  /** Elysium pay/receive order: HYPE, KNTQ, the token's pair asset, then the rest */
  B.orderPay = function (l, t) {
    var pair = t && !t.stock ? t.pair : null;
    function rank(a) { return a.key === "C:HYPE" ? 0 : a.key === "S:KNTQ" ? 1 : pair && a.key === "S:" + pair ? 2 : 3; }
    return l.map(function (a, i) { return { a: a, i: i }; }).sort(function (x, y) { return rank(x.a) - rank(y.a) || x.i - y.i; }).map(function (x) { return x.a; });
  };

  B.trade = async function (o) {
    B.clearErr();
    var C = window.COURChain;
    if (!C) throw err("Still loading — try again in a second.");
    if (!C.getWallet().address && cur) await C.connect(cur);
    var chainId = o.tok.chainId || CHAIN, token = o.tok.address;
    if (C.isV4Chain(chainId)) return tradeV4(o, C, chainId);
    var NATIVE_KEYS = { "C:ETH": 1, "C:HYPE": 1 };
    if (o.tok.stock && C.isV4Chain(chainId)) {
      // Elysium: buy the stock token (pair asset) with HYPE through Uniswap v4 (lib/features/v4swap.ts)
      var st4 = null; (D.stocks || []).forEach(function (x) { if (x.sym === o.tok.tick) st4 = x; });
      if (!st4) throw err("This stock token isn't tradable here yet.");
      if (!NATIVE_KEYS[o.payKey]) throw err(o.side === "buy" ? "Stock tokens are bought with HYPE here. Choose HYPE." : "Stock tokens are sold for HYPE here. Choose HYPE to receive.");
      if (o.side !== "buy") {
        var pa4 = C.findPairAsset(chainId, st4.token), dec4 = (pa4 && pa4.decimals) || 18;
        var exS4 = B.takeExact && B.takeExact("sell", o.payKey, o.tok);
        var sIn = exS4 != null ? exS4 : C.toRaw(decStr(o.tokens, dec4), dec4);
        var S4 = mkSteps(o.onPhase, ["Swap " + o.tok.tick + " → HYPE"]);
        try {
          var outH = await C.quoteAssetToNative(chainId, st4.token, sIn);
          var sold = await C.assetToNative({ chainId: chainId, asset: st4.token, amountIn: sIn, minOut: (outH * BigInt(10000 - SLIPPAGE_BPS)) / 10000n, onPhase: S4.raw, onStep: S4.go });
        } finally { S4.end(); }
        try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: st4.token, chainId: chainId, hash: sold.hash } })); } catch (x) {}
        return { hash: sold.hash, url: C.explorerTxUrl(chainId, sold.hash) };
      }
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
        var isW = String(m.stock).toLowerCase() === String(C.wrappedNative(chainId) || "").toLowerCase();
        var SB = mkSteps(o.onPhase, [isW ? "Wrap HYPE → WHYPE" : "Swap HYPE → " + pair, "Buy $" + o.tok.tick]); SB.asset = isW ? "WHYPE" : pair;
        try {
          SB.go(isW ? "Wrap HYPE → WHYPE" : "Swap HYPE → " + pair);
          var expA = await C.quoteNativeToAsset(chainId, m.stock, hIn);
          var got = await C.nativeToAsset({ chainId: chainId, asset: m.stock, amountIn: hIn, minOut: (expA * BigInt(10000 - SLIPPAGE_BPS)) / 10000n, onPhase: SB.raw });
          q = await C.quoteTrade({ market: m, side: "buy", pay: "pair", amountIn: got.received, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
          SB.go("Buy $" + o.tok.tick);
          hash = await C.buy({ chainId: chainId, token: token, stock: m.stock, stockIn: got.received, minOut: q.minOut, onPhase: SB.ph });
        } finally { SB.end(); }
        try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: token, chainId: chainId, hash: hash } })); } catch (x) {}
        DET_AT[addrOf(o.tok)] = 0; CND[addrOf(o.tok)] = {};
        return { hash: hash, url: C.explorerTxUrl(chainId, hash) };
      }
      var ex = B.takeExact && B.takeExact("buy", o.payKey, o.tok);
      var amountIn = ex != null ? ex : C.toRaw(decStr(o.amount, pay === "native" ? 18 : m.stockDecimals), pay === "native" ? 18 : m.stockDecimals);
      q = await C.quoteTrade({ market: m, side: "buy", pay: pay, amountIn: amountIn, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
      hash = pay === "native"
        ? await C.buyWithETH({ chainId: chainId, token: token, ethIn: amountIn, quoteIn: q.stockIn || 0n, quoteMinOut: ((q.stockIn || 0n) * BigInt(10000 - SLIPPAGE_BPS)) / 10000n, minOut: q.minOut, onPhase: o.onPhase })
        : await C.buy({ chainId: chainId, token: token, stock: m.stock, stockIn: amountIn, minOut: q.minOut, onPhase: o.onPhase });
    } else {
      var toNative = !!NATIVE_KEYS[o.payKey] && C.isV4Chain(chainId);
      if (o.payKey !== "S:" + pair && !toNative) throw err("Choose HYPE or " + B.dispSym(pair) + " to receive.");
      var exS = B.takeExact && B.takeExact("sell", o.payKey, o.tok);
      var tokensIn = exS != null ? exS : C.toRaw(decStr(o.tokens, 18), 18);
      q = await C.quoteTrade({ market: m, side: "sell", pay: "pair", amountIn: tokensIn, slippageBps: SLIPPAGE_BPS, tick: o.tok.tick });
      if (!toNative) hash = await C.sell({ chainId: chainId, token: token, tokensIn: tokensIn, minOut: q.minOut, onPhase: o.onPhase });
      else {
        // Elysium: sell for the pair asset, then turn exactly what arrived into HYPE (unwrap or v4 swap)
        var isWs = String(m.stock).toLowerCase() === String(C.wrappedNative(chainId) || "").toLowerCase();
        var SS = mkSteps(o.onPhase, ["Sell $" + o.tok.tick, isWs ? "Unwrap WHYPE → HYPE" : "Swap " + pair + " → HYPE"]); SS.asset = "$" + o.tok.tick;
        try {
          var me2 = C.getWallet().address, b0 = await tokBal(m.stock, me2);
          SS.go("Sell $" + o.tok.tick);
          hash = await C.sell({ chainId: chainId, token: token, tokensIn: tokensIn, minOut: q.minOut, onPhase: SS.ph });
          var rcS = await rpc("eth_getTransactionReceipt", [hash]);
          var gotP = (await balanceOf(m.stock, me2, rcS && rcS.blockNumber ? rcS.blockNumber : "latest")) - b0;
          if (gotP > 0n) {
            var outN = await C.quoteAssetToNative(chainId, m.stock, gotP);
            var fin = await C.assetToNative({ chainId: chainId, asset: m.stock, amountIn: gotP, minOut: (outN * BigInt(10000 - SLIPPAGE_BPS)) / 10000n, onPhase: SS.raw, onStep: SS.go });
            hash = fin.hash;
          }
        } finally { SS.end(); }
      }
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
    var ps = (D.pairs || []).slice(); if (!sel || !ps.length) return;
    // owner decision: HYPE (WHYPE behind the scenes) first, KNTQ second, then stock tokens; default = first
    var rank = function (x) { return x.symbol === "WHYPE" ? 0 : x.symbol === "KNTQ" ? 1 : 2; };
    ps = ps.map(function (p, i) { return { p: p, i: i }; }).sort(function (a, b) { return rank(a.p) - rank(b.p) || a.i - b.i; }).map(function (x) { return x.p; });
    sel.innerHTML = ps.map(function (p) { return '<option value="' + p.symbol + '">' + B.dispSym(p.symbol) + "</option>"; }).join("");
    sel.selectedIndex = 0;
  };
  function rpc(method, params) { return rpcOn(CHAIN, method, params); }
  B.rpcOn = function (chain, method, params) { return rpcOn(chain, method, params); };
  B.chainId = function () { return CHAIN; };
  function rpcOn(chain, method, params) {
    return fetch("/api/rpc?chain=" + chain, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) })
      .then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error.message); return j.result; },
        // a cancelled request settles never (callers neither see a fake result nor log an error)
        function (e) { if (cancelled(e)) return new Promise(function () {}); throw e; });
  }
  function balanceOf(token, who, tag) { return rpc("eth_call", [{ to: token, data: "0x70a08231" + who.slice(2).toLowerCase().padStart(64, "0") }, tag || "latest"]).then(function (h) { return BigInt(h); }); }
  function dataUrlToFile(u, name) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(u || ""); if (!m) return null;
    var bin = atob(m[2]), arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], name || "logo.png", { type: m[1] });
  }
  B.launch = async function (o, step) {
    B.clearErr();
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
    var isWL = String(pa.address).toLowerCase() === String(C.wrappedNative(CHAIN) || "").toLowerCase();
    if (D.launchesPaused) throw err("Launches are not open yet.");
    // fee mode: required, chosen in the form (CreatorMode enum: 0 CREATOR · 1 HOLDERS · 2 BUYBACK · 3 BUYBACK_BURN)
    var mode = B.selectedMode();
    if (mode == null) { var fm0 = document.getElementById("fMode"); if (fm0) { fm0.classList.add("bad"); fm0.scrollIntoView({ block: "center", behavior: "smooth" }); } throw err("Choose a fee mode."); }
    // quotes with a USD price on-chain start at the contract's USD market cap (startMcQuote = 0); a quote without one
    // needs the creator's starting market cap in quote units (D6, "USD unavailable" field injected below)
    var startMcQuote = 0n;
    // the USD-price read failed (RPC): never guess "no USD price" — the Factory would refuse the launch
    if (D.launchQuotesError) throw err("Couldn't read pair prices right now. Reload the page and try again.");
    if (!B.quotePriced(pa.address)) {
      var smc = parseFloat(String((document.getElementById("ctStartMc") || {}).value || "").replace(/,/g, ""));
      if (!(smc > 0)) { var fs0 = document.getElementById("fStartMc"); if (fs0) fs0.classList.add("bad"); throw err("Set the starting market cap in " + B.dispSym(o.pair) + "."); }
      startMcQuote = C.toRaw(decStr(smc, pa.decimals || 18), pa.decimals || 18);
    }
    // the factory pulls the initial buy in the pair asset: an approval is needed unless one is still open
    var needAppr = false;
    if (o.buyEth > 0) {
      var nf = chainNet(), fac = nf && nf.factory;
      if (fac) { try { needAppr = BigInt(await rpc("eth_call", [{ to: pa.address, data: "0xdd62ed3e" + pad64(me) + pad64(fac) }, "latest"])) === 0n; } catch (x) { needAppr = true; } }
    }
    var apprL = "Approve " + B.dispSym(o.pair);
    var SL = mkSteps(null, (o.buyEth > 0 && C.isV4Chain(CHAIN) ? [isWL ? "Wrap HYPE → WHYPE" : "Swap HYPE → " + o.pair] : []).concat(needAppr ? [apprL] : []).concat(["Create $" + o.tick]), o.stepAnchor);
    SL.asset = isWL ? "WHYPE" : B.dispSym(o.pair);
    if (o.buyEth > 0 && C.isV4Chain(CHAIN)) {
      // Elysium: the initial buy is paid in the pair asset — HYPE → pair (wrap or v4 swap) first
      SL.go(isWL ? "Wrap HYPE → WHYPE" : "Swap HYPE → " + o.pair);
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
    var r;
    // createToken reports "approve" (only when it really sends one) and "confirm" for the launch tx
    var phL = function (p) { if (p === "approve") SL.go(apprL); else if (p === "confirm") SL.go("Create $" + o.tick); };
    // without an initial buy the Factory pulls a 0.01 probe of the quote (returned in the same transaction): wrap it
    if (initialBuy === 0n && isWL) {
      var probe = await C.launchQuotePull(pa.address, 0n, CHAIN), haveW = await balanceOf(pa.address, me);
      if (haveW < probe) await C.nativeToAsset({ chainId: CHAIN, asset: pa.address, amountIn: probe - haveW, minOut: probe - haveW });
    }
    try { r = await C.createToken({ name: o.name, symbol: o.tick, metadataURI: meta, quote: pa.address, creatorFeeBps: Math.round(o.feePct * 100), creatorMode: mode, feeRecipient: me, initialBuyQuote: initialBuy, minInitialTokens: 0n, startMcQuote: startMcQuote, salt: C.randomSalt() }, CHAIN, phL); }
    finally { SL.end(); }
    step(1, "done"); step(2, "run");
    var token = String(r.token).toLowerCase();
    step(2, "done"); step(3, "run");
    // listed once the indexer has it (usually seconds); the token page also reads the chain directly
    // (short: the chain feed + this receipt already put it on Home with its real price; the token page reads the chain)
    for (var i = 0; i < 3; i++) {
      var j = await fetch("/api/ix/token/" + token).then(function (x) { return x.ok ? x.json() : null; }).catch(function () { return null; });
      if (j && (j.token || j.address)) break;
      await new Promise(function (res) { setTimeout(res, 1500); });
    }
    step(3, "done");
    try { window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: token, chainId: CHAIN, hash: r.txHash } })); } catch (x) {}
    var hue = hueOf(token);
    var tok = { name: o.name, tick: o.tick, mc: "0", fdv: "—", chg: 0, cat: "new", badge: "New", age: "now", addr: token.slice(0, 6) + "…" + token.slice(-4), h: [4, 4, 4, 4, 4, 4, 4, 4], hue: hue, logo: o.logo, pair: o.pair, desc: o.desc, _mc: 0, _p0: 0, mine: true, creatorFee: o.feePct, links: o.links || {}, address: token, poolId: r.poolId, pairedStock: pa.address, stockDecimals: pa.decimals, mode: mode, graduated: false, progressBps: 0, lastPriceUsd: null, priceStock: 0, chainId: CHAIN };
    // market cap from the launch receipt (price after the initial buy, else the launch price), so the card
    // never shows "0"; live:true → later Trade logs from the chain feed keep it moving
    tok.live = true;
    try {
      var lrc = await rpc("eth_getTransactionReceipt", [r.txHash]), lp = lrc && launchPriceStock(lrc.logs || [], token, pa.decimals || 18, pa.address);
      if (lp && lrc.blockNumber) tok.ranks = { new: -parseInt(lrc.blockNumber, 16) / 1e9 };
      if (lp) setTokPrice(tok, lp);
    } catch (x) {}
    // the chain feed may already have added this token (it polls every 2.5 s): keep only the launcher's copy
    [D.tokens, window.__courTokens].forEach(function (arr) { if (!arr) return; for (var i = arr.length - 1; i >= 0; i--) if (String(arr[i].address).toLowerCase() === token) { if (!(tok._mc > 0) && arr[i]._mc > 0) setTokPrice(tok, arr[i].priceStock); arr.splice(i, 1); } });
    if (D.tokens) D.tokens.unshift(tok);
    return { tok: tok, hash: r.txHash, url: C.explorerTxUrl(CHAIN, r.txHash) };
  };

  // =====================================================================
  // CREATOR FEES (E9) — v9's "Unclaimed creator fees" panel with REAL amounts:
  // FeeVault.tokenData(token): feeRecipient == me (CREATOR mode) → mine; creatorOwed = owed quote raw;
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
    // FeeVault.tokenData(token) (0x27e45c2c) — an all-static struct, 13 words inline: word 2 = feeRecipient,
    // word 4 = mode, word 6 = creatorOwed (claimable by the fee recipient)
    list.forEach(function (t, i) {
      body.push({ jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: n.feeVault, data: "0x27e45c2c" + pad64(t.address) }, "latest"] });
    });
    var chunks = []; for (var c = 0; c < body.length; c += 50) chunks.push(body.slice(c, c + 50));
    Promise.all(chunks.map(function (ch) {
      return fetch("/api/rpc?chain=" + CHAIN, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ch) }).then(function (r) { return r.json(); });
    })).then(function (parts) {
      var res = {}; parts.forEach(function (arr) { (arr || []).forEach(function (x) { res[x.id] = x.result; }); });
      list.forEach(function (t, i) {
        var td = res[i], ok = !!td && td.length >= 2 + 64 * 13;
        var rec = ok ? ("0x" + td.slice(2 + 64 * 2 + 24, 2 + 64 * 3)).toLowerCase() : null;
        var mine = !!rec && rec === me; // I am this token's fee recipient (any mode)
        t.mine = mine || (t.mine && !ok); // keep launch-session flag until the vault answers
        var raw = ok && mine ? word(td, 6) : 0n, dec = t.stockDecimals || 18; // creatorOwed, claimable by me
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
  // CHAIN FEED — one shared poll for the whole app (Home lists + Live trades): every 2.5 s one
  // eth_getLogs for the COUR hook's Trade + the Factory's TokenLaunched from the last block seen to head, via /api/rpc.
  // The first poll looks back over what the page snapshot + the indexer may not have yet
  // (snapshot age + 90 s at ≤ 10 blocks/s, max 2000 blocks); later polls only fetch new blocks.
  // =====================================================================
  var T_LAUNCH = "0x9b0a2386fd3b892cade5eb9eb4fd12ece185c5a1d80b865be68625ef19fb4c42"; // TokenLaunched(address indexed token, bytes32 indexed poolId, address indexed creator, address quote, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint160 startSqrtPriceX96, uint256 startMcQuote, uint256 graduationRaise, bool usdPriced, string metadataURI)
  var EXCL = {}; (D.excludedTokens || []).forEach(function (a) { EXCL[String(a).toLowerCase()] = 1; });
  /** tokens kept out of every listing and live feed (the E2E test token) */
  function excluded(a) { return !!EXCL[String(a || "").toLowerCase()]; }
  function tokTopic(l) { return "0x" + String(l.topics[1] || "").slice(26).toLowerCase(); }
  var FEED = { subs: [], from: 0, busy: false, startHead: 0 };
  B.onChainLogs = function (f) { FEED.subs.push(f); };
  async function feedPoll() {
    if (document.hidden || FEED.busy || !FEED.subs.length) return;
    FEED.busy = true;
    try {
      var head = Number(BigInt(await rpc("eth_blockNumber", [])));
      if (!FEED.from) {
        var ageS = Math.max(0, (Date.now() - (D.pubAt || D.at || Date.now())) / 1000);
        FEED.from = head - Math.min(2000, Math.ceil((ageS + 90) * 10)); FEED.startHead = head;
      }
      if (head < FEED.from) return;
      var from = Math.max(FEED.from, head - 2000);
      var net = chainNet() || {};
      var addrs = [net.hook, net.factory].filter(Boolean);
      if (!addrs.length) return;
      var logs = await rpc("eth_getLogs", [{ address: addrs, topics: [[T_TRADE, T_LAUNCH]], fromBlock: hex(from), toBlock: hex(head) }]);
      // only the COUR contracts' own events, never an excluded token
      logs = (logs || []).filter(function (l) { return l.topics && !excluded(tokTopic(l)); });
      FEED.from = head + 1;
      if (logs && logs.length) FEED.subs.forEach(function (f) { try { f(logs, "poll"); } catch (x) {} });
    } catch (e) { /* next tick retries from the same block */ } finally { FEED.busy = false; }
  }
  setTimeout(feedPoll, 400); setInterval(feedPoll, 2500);

  // ---- NEW TOKENS ON HOME without waiting for the indexer: a TokenLaunched log (poll, or the user's own
  // receipt) becomes a card at the top of "New" and in its pair list. Name/ticker from the token contract,
  // logo via /api/token-image (reads metadataURI on-chain when the indexer has not got it), launch price
  // from the event's startSqrtPriceX96; the hook's Trade logs then move price / market cap. Deduped by address.
  var LIVE_BUSY = {};
  function clean64(s) { return String(s || "").replace(/[<>&"'`\\]/g, "").slice(0, 64); }
  function abiString(h) {
    try { if (!h || h.length < 130) return ""; var len = parseInt(h.slice(66, 130), 16), hx = h.slice(130, 130 + 2 * len), b = []; for (var i = 0; i < hx.length; i += 2) b.push(parseInt(hx.slice(i, i + 2), 16)); return new TextDecoder().decode(new Uint8Array(b)); } catch (e) { return ""; }
  }
  function pairOf(stock) { var p = null; (D.pairs || []).forEach(function (x) { if (String(x.address).toLowerCase() === stock) p = x; }); return p; }
  function liveTokList() { return window.__courTokens || null; }
  function findTok(a) { var T = liveTokList() || D.tokens || [], hit = null; T.forEach(function (t) { if (String(t.address).toLowerCase() === a) hit = t; }); return hit; }
  var RENDER_T = 0;
  function rerenderHome() {
    if (RENDER_T) return;
    RENDER_T = setTimeout(function () { RENDER_T = 0; try { if (typeof window.render === "function") window.render(); } catch (x) {} }, 300);
  }
  /** quote-per-token price of `a` from a launch tx's logs: after its last Trade (initial buy), else the start price */
  function launchPriceStock(logs, a, sdec, quote) {
    var ps = null, tz = a < String(quote || "").toLowerCase();
    logs.forEach(function (l) {
      if (!l.topics || tokTopic(l) !== a) return;
      if (l.topics[0] === T_LAUNCH && ps == null) ps = priceFromSqrt(word(l.data, 4), tz, sdec);
    });
    logs.forEach(function (l) {
      if (!l.topics || l.topics[0] !== T_TRADE || tokTopic(l) !== a) return;
      var p = priceFromSqrt(word(l.data, 5), tz, sdec); if (p > 0) ps = p;
    });
    return ps;
  }
  /** set price / market cap of a Home token from its stock price (null pair price → leave as is) */
  function setTokPrice(t, ps) {
    if (!(ps > 0)) return false;
    var pu = pairUsd(t); if (!(pu > 0)) return false;
    t.priceStock = ps; t.lastPriceUsd = ps * pu; t._mc = t.lastPriceUsd * 1e9; t.mc = mcFmt(t._mc); t.fdv = t.mc;
    if (!t._p0) t._p0 = t.lastPriceUsd;
    return true;
  }
  async function liveLaunch(l) {
    var a = "0x" + String(l.topics[1]).slice(26).toLowerCase();
    if (LIVE_BUSY[a] || findTok(a)) return null;
    LIVE_BUSY[a] = 1;
    try {
      var stock = "0x" + l.data.slice(26, 66).toLowerCase(), feeBps = Number(word(l.data, 1)), mode = Number(word(l.data, 2)), startSqrt = word(l.data, 4);
      var poolId = String(l.topics[2]).toLowerCase(), creator = "0x" + String(l.topics[3]).slice(26).toLowerCase();
      var r = await Promise.all([rpc("eth_call", [{ to: a, data: "0x06fdde03" }, "latest"]), rpc("eth_call", [{ to: a, data: "0x95d89b41" }, "latest"])]);
      var name = clean64(abiString(r[0])), sym = clean64(abiString(r[1])).toUpperCase();
      if (!sym) return null; // not a COUR token we can read: leave it to the indexer
      var p = pairOf(stock), sdec = (p && p.decimals) || 18, pairSym = p ? p.symbol : "";
      var ps = priceFromSqrt(startSqrt, a < stock, sdec), pu = pairUsd({ pair: pairSym, pairedStock: stock }) || null;
      var priceUsd = pu != null ? ps * pu : null, mc = priceUsd != null ? priceUsd * 1e9 : 0;
      var blk = parseInt(l.blockNumber, 16), me = (window.__V8BRIDGE__.wallet && window.__V8BRIDGE__.wallet.addr && String(window.__V8BRIDGE__.wallet.addr).toLowerCase()) || "";
      var tok = {
        name: name || sym, tick: sym, mc: fmtMcap(mc), fdv: "—", chg: 0, cat: "new", badge: "New", age: "now",
        addr: a.slice(0, 6) + "…" + a.slice(-4), h: [4, 4, 4, 4, 4, 4, 4, 4], hue: hueOf(a), logo: "/api/token-image/" + a,
        pair: pairSym, desc: "", _mc: mc, _p0: priceUsd || 0, mine: !!me && me === creator, creatorFee: feeBps / 100,
        address: a, poolId: poolId, pairedStock: stock, stockDecimals: sdec, mode: mode, graduated: false, progressBps: 0,
        lastPriceUsd: priceUsd, priceStock: ps, chainId: CHAIN, ranks: { new: -blk / 1e9 }, live: true,
      };
      // same rule as the server (app/v8doc/route.ts): only the official CA may be called COUR
      var OFF = D.officialCour ? String(D.officialCour).toLowerCase() : null;
      if (OFF && a === OFF) tok.official = true;
      else if (/^\$?cour$/i.test(tok.tick) || /^\$?cour$/i.test(tok.name)) { tok.tick = "COUR·" + a.slice(2, 6); tok.notOfficial = true; }
      if (findTok(a)) return null; // raced with the launcher's own insert
      var T = liveTokList(); if (T) T.unshift(tok);
      if (D.tokens && D.tokens !== T) D.tokens.unshift(tok);
      if (blk > FEED.startHead && FEED.startHead) try { add("l:" + a, { cat: "newtoken", tick: tok.tick, hue: tok.hue, logo: tok.logo, msg: "New launch: <b>$" + tok.tick + "</b>" }); } catch (x) {}
      try { console.info("[cour] new token " + tok.tick + " on Home from block " + blk + " (" + ((window.__courLaunchSeen = window.__courLaunchSeen || {})[a] = Date.now()) + ")"); } catch (x) {}
      return tok;
    } catch (e) { return null; } finally { LIVE_BUSY[a] = 0; }
  }
  async function liveTokens(logs) {
    var fac = String((chainNet() || {}).factory || "").toLowerCase(), changed = false;
    var hk = String((chainNet() || {}).hook || "").toLowerCase();
    logs = logs.filter(function (l) { return l.topics && !excluded(tokTopic(l)); });
    var launches = logs.filter(function (l) { return l.topics && l.topics[0] === T_LAUNCH && (!fac || String(l.address).toLowerCase() === fac); });
    var made = await Promise.all(launches.map(liveLaunch));
    if (made.some(Boolean)) changed = true;
    logs.forEach(function (l) {
      if (!l.topics || l.topics[0] !== T_TRADE || (hk && String(l.address).toLowerCase() !== hk)) return;
      // tokens added live (feed or the launcher's own insert) and any token still without a price: indexed
      // tokens with a price keep the indexer's numbers (the open token page has its own realtime path)
      var t = findTok(tokTopic(l)); if (!t || (!t.live && t._mc > 0)) return;
      var p = priceFromSqrt(word(l.data, 5), tokenIsZeroOf({ address: t.address, stock: t.pairedStock, tokenIsZero: t.tokenIsZero }), t.stockDecimals || 18);
      if (p > 0 && setTokPrice(t, p)) changed = true;
    });
    if (changed) rerenderHome();
  }
  B.onChainLogs(function (logs) { liveTokens(logs).catch(function () {}); });
  if (B.onReceiptLogs) B.onReceiptLogs(function (logs) { liveTokens(logs).catch(function () {}); });

  // ---- HOME SPARKLINES, realtime (owner 14 Dec): every card's line = the last 5-minute closes, traded buckets
  // only (it waves over the whole width, no flat line + jump at the end); number + colour = the 24 h change.
  // One /api/v8/sparks call every 5 s while Home is on screen: pair assets for v9's Crypto / Stock cards
  // (B.spark5m, seam "spark-5m-stocks") and the COUR tokens on the page (t.h / t.chg, re-render only on change).
  var SP5 = {}, SP5_BUSY = false;
  B.spark5m = function (sym) { var h = SP5[sym]; if (!h || h.length < 2) return null; h = h.slice(); if (PX[sym] > 0) h[h.length - 1] = PX[sym]; return h; };
  function homeOnScreen() { var h = document.getElementById("home"); return !document.hidden && !!h && h.classList.contains("active"); }
  async function pollSparks() {
    if (SP5_BUSY || !homeOnScreen()) return;
    SP5_BUSY = true;
    try {
      var T = liveTokList() || D.tokens || [], addrs = [];
      T.forEach(function (t) { var a = String(t.address || "").toLowerCase(); if (/^0x[0-9a-f]{40}$/.test(a) && addrs.indexOf(a) < 0 && addrs.length < 80) addrs.push(a); });
      var j = await fetch("/api/v8/sparks?chainId=" + CHAIN + "&tokens=" + addrs.join(",")).then(function (r) { return r.ok ? r.json() : null; });
      if (!j) return;
      if (j.pairs) SP5 = j.pairs;
      var changed = false;
      T.forEach(function (t) {
        var sp = j.tokens && j.tokens[String(t.address || "").toLowerCase()]; if (!sp || !sp.h || sp.h.length < 2) return;
        var h = sp.h.slice(); if (t.lastPriceUsd > 0) h[h.length - 1] = t.lastPriceUsd;
        if (JSON.stringify(h) !== JSON.stringify(t.h)) { t.h = h; changed = true; }
        if (sp.chg !== t.chg) { t.chg = sp.chg; changed = true; }
      });
      if (changed) rerenderHome();
    } catch (e) { /* next poll */ } finally { SP5_BUSY = false; }
  }
  setTimeout(pollSparks, 1200); setInterval(pollSparks, 5000);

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
      el.innerHTML = '<span class="news-tag ' + (x.launch || x.buy ? "nt-web3" : "nt-market") + '">' + (x.launch ? "LAUNCH" : x.buy ? "BUY" : "SELL") + '</span><span class="news-new">NEW</span>'
        + '<div class="news-title"></div><div class="news-meta"><span class="news-src"></span><span class="news-time"></span></div>';
      el.querySelector(".news-title").textContent = x.launch ? "Launched $" + tick : (x.buy ? "Bought " : "Sold ") + fmtK(x.amount) + " $" + tick + (x.usd != null ? " · " + usdTxt(x.usd) : "");
      var src = el.querySelector(".news-src");
      if (url) { var a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; a.className = "cour-xl"; a.textContent = short(x.trader) + " ↗"; src.appendChild(a); }
      else src.textContent = short(x.trader);
      el._t = x.ts * 1000;
      if (t) el.addEventListener("click", function (e) { if (e.target.closest("a")) return; if (window.openToken) window.openToken(t.tick); });
      var empty = list.querySelector(".news-empty"); if (empty) empty.remove();
      if (fresh) list.insertBefore(el, list.firstChild); else list.appendChild(el);
      feed.push(el); while (feed.length > 30) { var old = feed.shift(); if (old.parentNode) old.remove(); }
      if (!x.launch) hour.push({ ts: x.ts, usd: x.usd, trader: x.trader });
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
    // 2) realtime: the shared CHAIN FEED (the COUR hook's Trade + the Factory's TokenLaunched, polled once for
    //    the whole app) and the user's own receipts; deduped by txHash:logIndex; trader = tx.from
    var fac = String((chainNet() || {}).factory || "").toLowerCase(), hk2 = String((chainNet() || {}).hook || "").toLowerCase();
    B.onChainLogs(function (logs) { handle(logs).catch(function () {}); });
    if (B.onReceiptLogs) B.onReceiptLogs(function (logs) { handle(logs).catch(function () {}); });
    async function handle(logs) {
        logs = (logs || []).filter(function (l) { return l.topics && !excluded(tokTopic(l)) && ((l.topics[0] === T_TRADE && (!hk2 || String(l.address).toLowerCase() === hk2)) || (l.topics[0] === T_LAUNCH && (!fac || String(l.address).toLowerCase() === fac))); });
        if (!logs.length) return;
        logs = logs.filter(function (l) { return !seenTx[l.transactionHash + ":" + parseInt(l.logIndex, 16)]; });
        if (!logs.length) return;
        var blocks = {}; logs.forEach(function (l) { blocks[l.blockNumber] = 1; });
        await Promise.all(Object.keys(blocks).map(function (b) { return rpc("eth_getBlockByNumber", [b, false]).then(function (blk) { blocks[b] = parseInt(blk.timestamp, 16); }).catch(function () { blocks[b] = Math.floor(Date.now() / 1000); }); }));
        var froms = {}; logs.forEach(function (l) { if (l.topics[0] === T_TRADE) froms[l.transactionHash] = ""; });
        await Promise.all(Object.keys(froms).map(function (h) { return rpc("eth_getTransactionByHash", [h]).then(function (tx) { froms[h] = tx && tx.from ? String(tx.from).toLowerCase() : ""; }).catch(function () {}); }));
        for (var i = 0; i < logs.length; i++) {
          var l = logs[i], tok = "0x" + String(l.topics[1] || "").slice(26);
          if (!TOK[tok] || TOK[tok].stub) { // a token launched after page load
            var lt = findTok(tok); // already on Home via the chain feed (name, tick, pair, price)
            if (lt) TOK[tok] = lt;
            else {
              TOK[tok] = { tick: short(tok), address: tok, stub: true };
              // not indexed yet (fresh launch): read symbol() on-chain so the row shows $TICK
              await rpc("eth_call", [{ to: tok, data: "0x95d89b41" }, "latest"]).then(function (h) { var str = safe(abiString(h)); if (str) TOK[tok].tick = str; }).catch(function () {});
            }
          }
          if (l.topics[0] === T_LAUNCH) {
            row({ tx: l.transactionHash, li: parseInt(l.logIndex, 16), token: tok, trader: "0x" + String(l.topics[3] || "").slice(26), launch: true, amount: 0, usd: null, ts: blocks[l.blockNumber] }, true);
            continue;
          }
          var t = TOK[tok], buy = word(l.data, 0) !== 0n, sAmt = Number(word(l.data, 1)) / Math.pow(10, (t && t.stockDecimals) || 18);
          var usd = t && t.pair ? sAmt * pairUsd(t) : null;
          row({ tx: l.transactionHash, li: parseInt(l.logIndex, 16), token: tok, trader: froms[l.transactionHash] || "", buy: buy, amount: Number(word(l.data, 2)) / 1e18, usd: usd, ts: blocks[l.blockNumber] }, true);
        }
        moving();
    }
    setInterval(function () { ago(); moving(); }, 5000);
  };

  // stock history (7 d hourly) is loaded after the page renders (CDN-cached endpoint), one at a time
  (function loadHist() {
    var need = (D.stocks || []).filter(function (x) { return x.chainId === 99901 && !(x.hist && x.hist.length >= 2); }).map(function (x) { return x.sym; });
    need.sort(function (a, b) { return Number(B.isCrypto(b)) - Number(B.isCrypto(a)); }); // Crypto row is first on Home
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

  // =====================================================================
  // REAL PROFILE DATA — activity, stats, followers, other users' pages. Nothing demo:
  // activity = this wallet's on-chain trades (indexer), volume/trades = indexer portfolio stats,
  // followers = /api/follow (DB; 0 when none). v9's seeded NOVA/FLARE/… history is removed.
  // =====================================================================
  var ACT = {}, ACT_AT = {}, PFS = {}, PFS_AT = {}, FOLC = {}, FOL_AT = {};
  function meAddr() { var w = W(); return w && w.connected && w.addr ? String(w.addr).toLowerCase() : ""; }
  B.dispSym = function (s) { return s === "WHYPE" ? "HYPE" : s; }; // HYPE is wrapped behind the scenes
  function tokByAddr(a) { a = String(a || "").toLowerCase(); var hit = null; (D.tokens || []).forEach(function (t) { if (String(t.address).toLowerCase() === a) hit = t; }); return hit; }
  function loadAct(addr, cb) {
    if (!addr || (ACT_AT[addr] && Date.now() - ACT_AT[addr] < 15000)) return;
    ACT_AT[addr] = Date.now();
    ix("/trades?trader=" + addr + "&limit=40").then(function (j) {
      ACT[addr] = ((j && j.trades) || []).filter(function (x) { return String(x.trader).toLowerCase() === addr; }); // server filter + client guard
      if (cb) cb();
    });
  }
  function loadPf(addr, cb) {
    if (!addr || (PFS_AT[addr] && Date.now() - PFS_AT[addr] < 15000)) return;
    PFS_AT[addr] = Date.now();
    ix("/portfolio/" + addr).then(function (j) { if (j) PFS[addr] = j; if (cb) cb(); });
  }
  function actRow(x, mode) {
    var t = tokByAddr(x.token), tick = t ? t.tick : short(String(x.token)), buy = x.side === "buy";
    var amt = Number(x.tokenAmount) / 1e18, sd = (t && t.stockDecimals) || 18, pay = Number(x.stockAmount) / Math.pow(10, sd);
    var pair = B.dispSym((t && t.pair) || ""), usd = x.priceUsd != null ? amt * x.priceUsd : null;
    var tu = x.txHash ? B.explorerUrl((t && t.chainId) || CHAIN, "tx", x.txHash) : "";
    var when = tu ? '<a class="cour-xl" href="' + tu + '" target="_blank" rel="noopener">' + ago(x.ts) + " ago ↗</a>" : ago(x.ts) + " ago";
    if (mode === "user") return '<div class="ug-act"><span class="ug-ic ' + (buy ? "in" : "out") + '">' + (buy ? "↓" : "↑") + '</span><div><b>' + (buy ? "Bought " : "Sold ") + fmtK(amt) + " $" + tick + "</b><small>" + when + "</small></div><em>" + (usd != null ? "$" + (usd >= 1 ? usd.toFixed(2) : usd.toFixed(4)) : "") + "</em></div>";
    return '<div class="pf-act"><div class="pf-actic ' + (buy ? "buy" : "sell") + '">' + (buy ? "↗" : "↘") + '</div><div class="pf-act-main"><b>' + (buy ? "Bought " : "Sold ") + fmtK(amt) + " $" + tick + "</b><span>" + (pay ? (pay < 0.0001 ? pay.toPrecision(3) : +pay.toFixed(4)) + " " + pair : "") + '</span></div><div class="pf-act-r">' + when + "</div></div>";
  }
  /** own profile → Activity tab */
  B.activityHTML = function () {
    var a = meAddr();
    if (!a) return '<div class="tk-card" style="padding:20px 16px"><div class="pf-empty">Connect your wallet to see your activity.</div></div>';
    loadAct(a, function () { if (window.pfRefresh) window.pfRefresh(); });
    var L = ACT[a];
    if (!L) return '<div class="tk-card" style="padding:20px 16px"><div class="pf-empty">Loading your activity…</div></div>';
    if (!L.length) return '<div class="tk-card" style="padding:20px 16px"><div class="pf-empty">No transactions yet.</div></div>';
    return '<div class="tk-card" style="padding:6px 16px">' + L.map(function (x) { return actRow(x, "own"); }).join("") + "</div>";
  };
  /** wallet page → Activity: same rows/source as Profile → Activity */
  B.walletActHTML = function () {
    var a = meAddr();
    if (!a) return '<div class="wl-none">Connect your wallet to see your activity.</div>';
    loadAct(a, function () { if (window.renderWallet) window.renderWallet(); });
    var L = ACT[a];
    if (!L) return '<div class="wl-none">Loading…</div>';
    if (!L.length) return '<div class="wl-none">No activity yet.</div>';
    return L.map(function (x) {
      var t = tokByAddr(x.token), tick = t ? t.tick : short(String(x.token)), buy = x.side === "buy";
      var amt = Number(x.tokenAmount) / 1e18, sd = (t && t.stockDecimals) || 18, pay = Number(x.stockAmount) / Math.pow(10, sd), pair = B.dispSym((t && t.pair) || "");
      var tu = x.txHash ? B.explorerUrl((t && t.chainId) || CHAIN, "tx", x.txHash) : "";
      var payS = (pay < 0.0001 ? pay.toPrecision(3) : +pay.toFixed(4)) + " " + pair;
      return '<div class="wl-act-row"><div class="wl-act-ic ' + (buy ? "in" : "out") + '">' + (buy ? "↓" : "↑") + '</div><div><b>' + (buy ? "Bought " : "Sold ") + fmtK(amt) + " $" + tick + "</b><span>" + (buy ? "with " : "for ") + payS + '</span></div><div class="wl-act-r">' + (buy ? "+" : "-") + fmtK(amt) + " " + tick + "<small>" + (tu ? '<a class="cour-xl" href="' + tu + '" target="_blank" rel="noopener">' + ago(x.ts) + " ago ↗</a>" : ago(x.ts) + " ago") + "</small></div></div>";
    }).join("");
  };
  /** own profile stat tiles: real holdings / created / volume / trades */
  B.profileStats = function (holds) {
    var a = meAddr(), st = a && PFS[a] && PFS[a].stats;
    if (a) loadPf(a, function () { if (window.pfRefresh) window.pfRefresh(); });
    var created = a ? (D.tokens || []).filter(function (t) { return t.mine; }).length : 0;
    var vol = st ? st.volumeUsd || 0 : null;
    return [["Holdings", String(holds)], ["Created", String(created)], ["Total volume", vol == null ? "—" : vol >= 1000 ? "$" + (vol / 1000).toFixed(1) + "K" : "$" + vol.toFixed(2)], ["Trades", st ? String(st.tradeCount || 0) : "—"]];
  };
  /** another wallet's page (Top users): real holdings, activity, portfolio */
  B.userPage = function (addr, rerender) {
    addr = String(addr || "").toLowerCase();
    var again = function () { if (rerender) rerender(); };
    loadAct(addr, again); loadPf(addr, again); B.folLoad(addr);
    var pf = PFS[addr], pos = (pf && pf.positions) || [], tot = 0;
    var hold = pos.map(function (p) { var t = tokByAddr(p.token); var v = t ? (p.balanceWhole || 0) * B.tokenPx(t) : 0; tot += v; return t ? { tok: t, v: v } : null; })
      .filter(Boolean).sort(function (x, y) { return y.v - x.v; }).slice(0, 4);
    var L = ACT[addr];
    return {
      port: pf ? pf.totalValueUsd || tot : 0,
      hold: hold.map(function (h) { return h.tok; }),
      shares: hold.map(function (h) { return tot > 0 ? Math.round((h.v / tot) * 100) : 0; }),
      launches: pf && pf.stats ? pf.stats.launchCount || 0 : 0,
      actHTML: !L ? '<div class="pf-empty">Loading…</div>' : !L.length ? '<div class="pf-empty">No trades yet.</div>' : L.slice(0, 6).map(function (x) { return actRow(x, "user"); }).join(""),
    };
  };
  // followers / following: /api/follow (real DB rows; 0 when none)
  B.folGet = function (a) { return FOLC[String(a || "").toLowerCase()] || null; };
  B.folLoad = function (a) {
    a = String(a || "").toLowerCase(); if (!a || (FOL_AT[a] && Date.now() - FOL_AT[a] < 30000)) return;
    FOL_AT[a] = Date.now();
    fetch("/api/follow?address=" + a + "&chainId=" + CHAIN, { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.followers != null) { FOLC[a] = j; try { window.dispatchEvent(new Event("cour-fol")); } catch (e) {} }
    }).catch(function () {});
  };
  B.folSet = function (a, on) {
    a = String(a || "").toLowerCase(); var c = FOLC[a] || { followers: 0, following: 0, isFollowing: false };
    if (!!c.isFollowing !== !!on) { c.isFollowing = !!on; c.followers = Math.max(0, c.followers + (on ? 1 : -1)); FOLC[a] = c; }
    fetch("/api/follow?chainId=" + CHAIN, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ target: a, action: on ? "follow" : "unfollow" }) })
      .then(function (r) { if (!r.ok && window.pushToast) window.pushToast(r.status === 401 ? "Connect your wallet to follow" : "Couldn't follow right now"); FOL_AT[a] = 0; B.folLoad(a); })
      .catch(function () { FOL_AT[a] = 0; B.folLoad(a); });
  };
  // own profile header: real follower/following counts
  setInterval(function () {
    var a = meAddr(), fr = document.getElementById("pfFlr"), fg = document.getElementById("pfFlg");
    if (!fr) return;
    if (!a) { fr.textContent = "0"; if (fg) fg.textContent = "0"; return; }
    B.folLoad(a); var c = FOLC[a];
    fr.textContent = String(c ? c.followers : 0); if (fg) fg.textContent = String(c ? c.following : 0);
  }, 2000);

  // DISPLAY LAYER (text nodes only; input values untouched):
  //  • tiny numbers in subscript notation: 0.000004123 → 0.0₅4123 (so price moves are visible)
  //  • Elysium: v9's native-coin math is already in HYPE (nativeUsd = HYPE price); its labels say "ETH"
  (function displayLayer() {
    var RX = /\bETH\b/g, SUBRX = /0\.(0{4,})(\d{1,6})/g, SUB = "₀₁₂₃₄₅₆₇₈₉";
    function sub(n) { return String(n).split("").map(function (d) { return SUB[+d]; }).join(""); }
    function ely() { return netKey() === "elysium"; }
    function txt(v) {
      if (!v) return v;
      var o = v;
      if (v.indexOf("0.0000") >= 0) v = v.replace(SUBRX, function (_, z, d) { return "0.0" + sub(z.length) + d; });
      if (v.indexOf("ETH") >= 0 && ely()) v = v.replace(RX, "HYPE");
      return v === o ? null : v;
    }
    function fix(node) {
      if (!node) return;
      if (node.nodeType === 3) { var r = txt(node.nodeValue); if (r != null) node.nodeValue = r; return; }
      if (node.nodeType !== 1 || node.tagName === "SCRIPT" || node.tagName === "STYLE" || node.tagName === "TEXTAREA") return;
      var w = document.createTreeWalker(node, 4, null), t; while ((t = w.nextNode())) { var x = txt(t.nodeValue); if (x != null) t.nodeValue = x; }
      if (ely() && node.querySelectorAll) node.querySelectorAll("[placeholder*=ETH]").forEach(function (e) { e.placeholder = e.placeholder.replace(RX, "HYPE"); });
    }
    function start() {
      fix(document.body);
      new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === "characterData") fix(m.target); else m.addedNodes.forEach(fix); }); })
        .observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  })();

  // ---- crypto detail page (HYPE / KNTQ): no stock fields (market hours, backing, issuer) ----
  B.cryptoFill = function (s, t) {
    var pa = null; (D.pairs || []).forEach(function (p) { if (p.symbol === s) pa = p; });
    var $ = function (id) { return document.getElementById(id); };
    var px = PX[s] || 0, c = CHG[s], addr = pa ? pa.address : "", ex = addr ? B.explorerUrl(CHAIN, "address", addr) : "";
    var link = function (txt) { return ex ? '<a class="cour-xl" href="' + ex + '" target="_blank" rel="noopener">' + txt + " ↗</a>" : txt; };
    var shortA = addr ? addr.slice(0, 6) + "…" + addr.slice(-4) : "—";
    var quote = pa && pa.quote ? (pa.quote === "USDC" ? "USDC" : "HYPE") : "—";
    var fee = pa && pa.fee != null ? (pa.fee === 0x800000 ? "dynamic" : (pa.fee / 1e4).toFixed(2) + "%") : "—";
    var poolName = s + "/" + (quote === "USDC" ? "USDC" : "WHYPE");
    var lp = pa && pa.fee != null && pa.fee !== 0x800000 ? pa.fee / 1e4 : (D.hopFees || {})[s] != null && (D.hopFees || {})[s] > 0 ? (D.hopFees || {})[s] * 100 : null;
    var feeTxt = (s === "WHYPE" ? "Wrap/unwrap: no fee · " : "") + "Pool fee (" + poolName + "): " + (lp != null ? lp.toFixed(2) + "%" : "dynamic");
    var copyB = addr ? ' <button type="button" class="cr-copy" data-copy-addr="' + addr + '" title="Copy address" aria-label="Copy contract address"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg></button>' : "";
    var addrH = addr ? '<span title="' + addr + '">' + shortA + "</span>" + copyB + (ex ? ' <a class="cour-xl" href="' + ex + '" target="_blank" rel="noopener" title="View on explorer">Explorer</a>' : "") : "—";
    var chgTxt = c == null ? "…" : (c >= 0 ? "+" : "") + Number(c).toFixed(2) + "%";
    if ($("tkStats")) $("tkStats").innerHTML = [["Price", "$" + (window.tkFmtP ? window.tkFmtP(px) : px)], ["24h change", chgTxt], ["Type", "Crypto token"], ["Network", "Elysium"], ["Contract", link(shortA)]]
      .map(function (a) { return '<div class="tk-stat"><div class="tk-stat-l">' + a[0] + '</div><div class="tk-stat-v">' + a[1] + "</div></div>"; }).join("");
    if ($("tkAbout")) { $("tkAbout").innerHTML = [["Asset", t.name + " (" + s + ")"], ["Ticker", s], ["Contract", addrH], ["Price source", "Uniswap v4 · " + poolName + " pool"], ["Fees", feeTxt], ["Trading", "24/7 on-chain"]]
      .map(function (a) { return '<div><div class="tk-ab-l">' + a[0] + '</div><div class="tk-ab-v">' + a[1] + "</div></div>"; }).join(""); $("tkAbout").classList.add("cr-about"); }
    if ($("stkNote2")) $("stkNote2").textContent = "Trades 24/7 on Uniswap v4. Pay with HYPE or any asset in your wallet.";
    var note = document.querySelector("#token .lg-note"); if (note) note.style.display = "none";
  };
  (function () {
    var c = document.createElement("style");
    // About: label above value (same as token pages), never wider than the card; one column on phones
    c.textContent = "#tkAbout.cr-about{grid-template-columns:repeat(2,minmax(0,1fr))}#tkAbout .tk-ab-v{word-break:normal;overflow-wrap:anywhere}#tkAbout .tk-ab-v .cour-xl{white-space:nowrap}"
      + "#tkAbout .cr-copy{display:inline-grid;place-items:center;width:22px;height:22px;margin-left:4px;vertical-align:-5px;border:1px solid var(--border);border-radius:6px;background:var(--bg);color:var(--muted);cursor:pointer}#tkAbout .cr-copy:hover{color:var(--text)}"
      + "@media(max-width:820px){#tkAbout.cr-about,#token.tk-stock .tk-abgrid{grid-template-columns:minmax(0,1fr)}}";
    document.head.appendChild(c);
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-copy-addr]"); if (!b) return;
      var v = b.getAttribute("data-copy-addr"), ok = function () { if (window.okTx && window.okTx.ok) window.okTx.ok("Address copied", ""); };
      if (navigator.clipboard) navigator.clipboard.writeText(v).then(ok, function () {}); 
    });
  })();
  // =====================================================================
  // LOGOS FOLLOW THE THEME (owner 12 Dec). One source per logo (v9 LOGOS / logoMap). A logo drawn in
  // black is shown white in Dark and in its real colour in Light (dark variant derived from the same SVG
  // by onDark). Every logo holder gets its plate from --logo-bg/--logo-border. The swap runs in the
  // class-change MutationObserver (microtask, before paint) → no flash on toggle.
  // =====================================================================
  var LT = { L: null, orig: {}, dark: {}, pairs: [] };
  function themeDark() { var b = document.body; if (b && b.classList.contains("theme-light")) return false; if (b && b.classList.contains("theme-cartoon")) return true; try { return localStorage.getItem("eon-theme") !== "light"; } catch (e) { return true; } }
  B.logoTheme = function (L) {
    LT.L = L;
    for (var q in L) { var o = L[q], d = B.onDark(o); LT.orig[q] = o; LT.dark[q] = d; if (d !== o && LT.pairs.every(function (p) { return p[0] !== o; })) LT.pairs.push([o, d]); }
    setLogos(themeDark());
    // SVG logo FILES (e.g. /assets/logos/spcx.svg): same rule, dark variant derived from the file itself
    var seen = {};
    Object.keys(L).forEach(function (q) {
      var u = LT.orig[q];
      if (typeof u !== "string" || !/\.svg(\?|$)/.test(u) || u.indexOf("data:") === 0 || seen[u]) return; seen[u] = 1;
      fetch(u).then(function (r) { return r.ok ? r.text() : null; }).then(function (txt) {
        if (!txt) return;
        var d = B.onDark("data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(txt))));
        if (B.onDark === null || d === "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(txt)))) return; // nothing drawn in black
        Object.keys(LT.orig).forEach(function (k) { if (LT.orig[k] === u) LT.dark[k] = d; });
        LT.pairs.push([u, d]);
        var dk = themeDark(); setLogos(dk); if (dk) swapDom(true);
      }).catch(function () {});
    });
  };
  function setLogos(dark) { if (!LT.L) return; for (var q in LT.orig) LT.L[q] = dark ? LT.dark[q] : LT.orig[q]; }
  function swapDom(dark) {
    if (!LT.pairs.length) return;
    var from = dark ? 0 : 1, to = dark ? 1 : 0;
    document.querySelectorAll('img[src^="data:image/svg"]').forEach(function (im) { var v = im.getAttribute("src"); for (var i = 0; i < LT.pairs.length; i++) if (v === LT.pairs[i][from]) { im.setAttribute("src", LT.pairs[i][to]); break; } });
    document.querySelectorAll('[style*="data:image/svg"]').forEach(function (el) { var v = el.getAttribute("style"), n = v; LT.pairs.forEach(function (p) { if (n.indexOf(p[from]) >= 0) n = n.split(p[from]).join(p[to]); }); if (n !== v) el.setAttribute("style", n); });
  }
  var LOGO_IMG = 'img[src^="data:image/svg"],img[src^="data:image/png"],img[src*="/assets/logos/"],img[src*="/api/token-image/"]';
  var LOGO_BG = '[style*="url(data:image/svg"],[style*="url(\\"data:image/svg"],[style*="/assets/logos/"],[style*="/api/token-image/"]';
  // contrast: measure each logo's brightness once (alpha-weighted, from the image itself). A very light logo
  // (e.g. WHYPE mint) gets a dark plate in Light; a very dark one gets a light plate in Dark.
  var LUM = {};
  function urlOf(el) { if (el.tagName === "IMG") return el.getAttribute("src"); var m = /url\(["']?([^"')]+)["']?\)/.exec(el.getAttribute("style") || ""); return m ? m[1] : (el.querySelector("img") || {}).getAttribute ? el.querySelector("img").getAttribute("src") : null; }
  function lum(u, cb) {
    if (!u || /\/api\/token-image\//.test(u)) return cb(null);
    if (typeof LUM[u] === "number") return cb(LUM[u]);
    if (LUM[u]) return LUM[u].push(cb);
    LUM[u] = [cb];
    var im = new Image(); im.decoding = "async";
    im.onload = function () {
      var v = null;
      try { var c = document.createElement("canvas"); c.width = c.height = 24; var x = c.getContext("2d"); x.drawImage(im, 0, 0, 24, 24); var d = x.getImageData(0, 0, 24, 24).data, sum = 0, w = 0;
        for (var i = 0; i < d.length; i += 4) { var a = d[i + 3] / 255; if (a < 0.15) continue; sum += a * (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; w += a; }
        v = w ? sum / w : null; } catch (e) { v = null; }
      var q = LUM[u]; LUM[u] = v == null ? -1 : v; q.forEach(function (f) { f(v); });
    };
    im.onerror = function () { var q = LUM[u]; LUM[u] = -1; q.forEach(function (f) { f(null); }); };
    im.src = u;
  }
  function classify(el) { var u = urlOf(el); el.__lu = u; lum(u, function (v) { el.classList.toggle("lg-light", v != null && v > 0.72); el.classList.toggle("lg-dark", v != null && v >= 0 && v < 0.14); }); }
  function markPlates() {
    document.querySelectorAll(LOGO_IMG).forEach(function (im) {
      if (im.__lp || im.closest("#topUsers,.tu-ava,.mascot,#courFoot,.dv-body")) return; im.__lp = 1;
      var cs = getComputedStyle(im), own = cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent";
      var par = im.parentElement, small = par && par.offsetWidth > 0 && par.offsetWidth <= 96 && par.offsetHeight <= 96;
      var pl = own || !small ? im : par; pl.classList.add("lg-plate"); classify(pl);
    });
    document.querySelectorAll(LOGO_BG).forEach(function (el) { if (!el.__lp && el.offsetWidth <= 120) { el.__lp = 1; el.classList.add("lg-plate"); classify(el); } });
  }
  (function () {
    var c = document.createElement("style");
    c.textContent = "body{--logo-bg:#0a0d0b;--logo-border:rgba(255,255,255,.14)}body.theme-light{--logo-bg:#ffffff;--logo-border:rgba(16,24,20,.16)}"
      + ".lg-plate{background-color:var(--logo-bg)!important;box-shadow:0 0 0 1px var(--logo-border)}"
      + "body.theme-light .lg-plate.lg-light{background-color:#17211d!important}body:not(.theme-light) .lg-plate.lg-dark{background-color:#eef2ef!important}";
    document.head.appendChild(c);
    var lastDark = null, t = 0;
    // re-measure a plate whenever its logo changes (e.g. the token page avatar is reused for every token)
    function pass() { t = 0; markPlates(); swapDom(themeDark()); document.querySelectorAll(".lg-plate").forEach(function (el) { if (urlOf(el) !== el.__lu) classify(el); }); }
    function start() {
      lastDark = themeDark();
      new MutationObserver(function () { var d = themeDark(); if (d !== lastDark) { lastDark = d; setLogos(d); swapDom(d); document.querySelectorAll(".lg-plate").forEach(classify); } }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
      new MutationObserver(function () { if (!t) t = setTimeout(pass, 120); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "style"] });
      pass();
    }
    if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  })();

  // ---- Home sections: a token can be in several (server ranks); order = the server's order per section ----
  B.secList = function (list, key) {
    var out = (list || []).filter(function (t) { return t.ranks ? t.ranks[key] != null : t.cat === key; });
    return out.sort(function (a, b) { return ((a.ranks || {})[key] || 0) - ((b.ranks || {})[key] || 0); });
  };
  // Graduation progress = COURHook.progressBps (tokens sold / curve tokens; graduation = the curve sold out, 79.46 % of
  // supply, price ×14.97 from launch). Same number on cards, token page, marquee and docs.
  B.gradPct = function (t) {
    var pct = Math.max(0, Math.min(100, Number((t && t.progressBps) || 0) / 100));
    return pct > 0 && pct < 1 ? pct.toFixed(2) : pct.toFixed(pct >= 10 ? 0 : 1);
  };
  // bar shown only in "About to graduate" (and its Show more page)
  B.gradBar = function (t) {
    if (!t || t.graduated || t.progressBps == null) return "";
    var pct = Math.max(0, Math.min(100, Number(t.progressBps) / 100));
    return '<div class="gbar"><div class="gbar-l"><b>' + B.gradPct(t) + '% to graduation</b><span>' + (t.mc ? "MC $" + t.mc : "") + '</span></div><div class="gbar-t"><i style="width:' + Math.max(pct, 1.5) + '%"></i></div></div>';
  };
  // token page: "Graduated ✓" badge, or a "x% to graduation" chip next to the badge (launched tokens only)
  (function () {
    var c = document.createElement("style");
    c.textContent = "#tkGradChip{display:inline-flex;align-items:center;margin-left:6px;padding:2px 9px;border-radius:999px;border:1px solid var(--border);background:var(--surface-2);color:var(--muted);font:700 11px/1.4 var(--sans);white-space:nowrap;vertical-align:middle}";
    document.head.appendChild(c);
    setInterval(function () {
      var t = window._tkTok, bd = document.getElementById("tkBadge"), ch = document.getElementById("tkGradChip");
      if (!bd) return;
      if (!t || t.stock) { if (ch) ch.remove(); return; }
      if (t.graduated) { if (bd.textContent !== "Graduated ✓") { bd.textContent = "Graduated ✓"; bd.className = "tk-badge b-grad"; } if (ch) ch.remove(); return; }
      if (!ch) { ch = document.createElement("span"); ch.id = "tkGradChip"; bd.parentNode.insertBefore(ch, bd.nextSibling); }
      var txt = B.gradPct(t) + "% to graduation"; if (ch.textContent !== txt) ch.textContent = txt;
    }, 1000);
  })();
  (function () {
    var c = document.createElement("style");
    c.textContent = ".card .gbar{display:none;margin:10px 0 2px}.hscroll[data-sec=graduating] .card .gbar,#category[data-sec=graduating] .card .gbar{display:block}"
      + ".gbar-l{display:flex;justify-content:space-between;font:600 11.5px var(--sans);color:var(--muted);margin-bottom:5px}.gbar-l b{color:var(--text)}.gbar-l span{font-family:var(--mono)}"
      + ".gbar-t{height:7px;border-radius:99px;background:var(--surface-2);border:1px solid var(--border);overflow:hidden}.gbar-t i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--lime,#c3f53c),#f5c451)}";
    document.head.appendChild(c);
  })();
  // ---- Create: fee mode (required) + 20/80 split info + permanence warning + Launch summary row ----
  // CreatorMode enum (src/types/CreatorMode.sol): 0 CREATOR · 1 HOLDERS · 2 BUYBACK · 3 BUYBACK_BURN. The creator
  // side of every fee is 80 % (PLATFORM_SHARE_BPS = 2000 → 20 % to the COUR protocol). Fee (COURHook.launch) and
  // mode (FeeVault.registerToken) have no setter: permanent after launch.
  // t = title · g = where the creator side goes (shown on the card) · to = short destination for the per-trade line
  var MODES = [
    { v: 0, t: "Creator", g: "Your wallet, to claim when you like", to: "to you", d: "The creator side of every fee builds up for your wallet. Claim it any time." },
    { v: 1, t: "Holders", g: "Everyone holding the token, pro rata", to: "to holders", d: "Shared by balance, one block after each trade, only to balances still held then. Each holder claims." },
    { v: 2, t: "Buyback", g: "Buys the token back → your wallet", to: "to buybacks", d: "Builds a buyback budget. You trigger each buyback (not automatic); bought tokens go to your wallet." },
    { v: 3, t: "Buyback & burn", g: "Buys the token back → burned", to: "to buyback & burn", d: "Same buyback budget, triggered by you; the bought tokens are burned." },
  ];
  B.modeLabel = function (v) { var m = MODES.filter(function (x) { return x.v === v; })[0]; return m ? m.t : ""; };
  B.selectedMode = function () { var r = document.querySelector('input[name="ctMode"]:checked'); return r ? Number(r.value) : null; };
  (function () {
    var css = document.createElement("style");
    // cards, not bare radios: the design's `.field input{width:100%…}` (and the cartoon theme's borders) turned each
    // radio into a full-width bar — the radio is visually hidden (still focusable / keyboard-selectable)
    css.textContent = "#fMode .md-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}"
      + "@media(max-width:640px){#fMode .md-grid{grid-template-columns:1fr}}"
      + "#fMode .md-opt{position:relative;display:block;padding:14px 16px;border:1.5px solid var(--border);border-radius:14px;cursor:pointer;background:transparent;transition:border-color .15s,background .15s}"
      + "#fMode .md-opt:hover{border-color:var(--muted)}"
      + "#fMode .md-opt:has(input:checked){border-color:var(--lime,#2fd39a);background:var(--surface-2);box-shadow:inset 0 0 0 1px var(--lime,#2fd39a)}"
      + "#fMode .md-opt:has(input:focus-visible){outline:2px solid var(--lime,#2fd39a);outline-offset:2px}"
      + "#create #fMode .md-opt input,#fMode .md-opt input{position:absolute!important;opacity:0!important;width:1px!important;height:1px!important;margin:0!important;padding:0!important;border:0!important;box-shadow:none!important;pointer-events:none}"
      + "#fMode .md-opt b{display:block;font-size:15px}#fMode .md-opt i{display:block;font-style:normal;margin-top:3px;font-size:13px;color:var(--text)}"
      + "#fMode .md-opt span{display:block;margin-top:6px;color:var(--muted);font-size:12.5px;line-height:1.45}"
      + "#fMode .md-opt .md-ck{position:absolute;top:12px;right:12px;width:18px;height:18px;border-radius:50%;border:1.5px solid var(--muted)}"
      + "#fMode .md-opt:has(input:checked) .md-ck{border-color:var(--lime,#2fd39a);background:radial-gradient(circle,var(--lime,#2fd39a) 0 45%,transparent 50%)}"
      // small, quiet helper lines (same size on desktop and phone; plain body font, never the display font)
      + "#fMode .md-each,#fMode .md-note,#fMode .md-warn{font:400 12px/1.45 var(--sans,system-ui)!important;letter-spacing:0!important;text-transform:none!important}"
      + "#fMode .md-each{margin-top:10px;color:var(--muted)}#fMode .md-each b{font:inherit!important;font-weight:600!important;color:var(--text)}"
      + "#fMode .md-note{margin-top:4px;color:var(--muted)}"
      + "#fMode .md-warn{margin-top:4px;color:var(--muted)}#fMode .md-warn::before{content:'';display:inline-block;width:6px;height:6px;border-radius:50%;background:#e0a84a;margin-right:6px;vertical-align:1px}"
      + ".ct-split{margin-top:8px;color:var(--muted);font-size:12.5px}";
    document.head.appendChild(css);
    function build() {
      var fee = document.getElementById("ctFee"); if (!fee || document.getElementById("fMode")) return;
      var feeField = fee.closest(".field"); if (!feeField) return;
      var f = document.createElement("div"); f.className = "field"; f.id = "fMode";
      f.innerHTML = "<label>Where your creator fees go</label>"
        + '<div class="md-grid">'
        + MODES.map(function (m) { return '<label class="md-opt"><input type="radio" name="ctMode" value="' + m.v + '"><span class="md-ck" aria-hidden="true"></span><b>' + m.t + "</b><i>" + m.g + "</i><span>" + m.d + "</span></label>"; }).join("")
        + "</div>"
        + '<div class="md-each"></div>'
        + '<div class="md-note" style="display:none">Buybacks are triggered by the fee recipient, within on-chain limits (min size, max 2% of reserve, within 3% of 5-min TWAP).</div>'
        + '<div class="md-warn">Fee and mode are permanent after launch.</div>'
        + '<div class="err">Choose a fee mode.</div>';
      feeField.parentNode.insertBefore(f, feeField.nextSibling);
      // per-trade line, from the slider: creator side = 80 % of the fee (PLATFORM_SHARE_BPS 2000 → 20 % to COUR)
      function each() {
        var p = Number(fee.value) || 0, v = B.selectedMode(), m = MODES.filter(function (x) { return x.v === v; })[0];
        var r = function (x) { return (Math.round(x * 100) / 100).toString(); };
        var el = f.querySelector(".md-each"); el.innerHTML = "";
        el.appendChild(document.createTextNode("Each trade: " + p + "% fee → "));
        var b = document.createElement("b"); b.textContent = r(p * 0.8) + "% " + (m ? m.to : "to the fee mode you pick"); el.appendChild(b);
        el.appendChild(document.createTextNode(" · " + r(p * 0.2) + "% to COUR"));
      }
      fee.addEventListener("input", each);
      each();
      f.addEventListener("change", function () {
        f.classList.remove("bad");
        var v = B.selectedMode();
        f.querySelector(".md-note").style.display = v === 2 || v === 3 ? "" : "none";
        each();
        sumRow();
      });
    }
    // the Launch summary is re-rendered by v8 (innerHTML) on every input: re-add the "Fee mode" row each time
    function sumRow() {
      var sum = document.getElementById("ctSum"); if (!sum || !sum.querySelector("h4")) return;
      var row = sum.querySelector(".pm-row[data-mode]"), v = B.selectedMode(), txt = v == null ? "Not chosen" : B.modeLabel(v);
      if (!row) {
        row = document.createElement("div"); row.className = "pm-row"; row.setAttribute("data-mode", "1");
        var feeRow = [].filter.call(sum.querySelectorAll(".pm-row"), function (r) { return /Creator fee/.test(r.textContent); })[0];
        sum.insertBefore(row, feeRow ? feeRow.nextSibling : null);
      }
      row.innerHTML = "Fee mode<b></b>"; row.querySelector("b").textContent = txt;
    }
    new MutationObserver(function () { build(); var sum = document.getElementById("ctSum"); if (sum && sum.querySelector("h4") && !sum.querySelector(".pm-row[data-mode]")) sumRow(); })
      .observe(document.documentElement, { childList: true, subtree: true });
  })();

  // ---- Create: "Starting market cap" field for quotes without a USD price on COUR (D6) ----
  // A quote with a USD route in COURPriceReader starts at the contract's USD market cap; any other quote needs the
  // creator's starting market cap in quote units — shown with "USD unavailable", hidden for priced quotes.
  // Suggested start market cap for a pair WITHOUT a USD price on COUR: $4,000 (Factory.startMcUsd) / the asset's market
  // price (spot of its on-chain pool, D.stocks). A prefill only — labelled, editable. Same rule as
  // lib/util/startMcEstimate.ts (test/start-mc-estimate.test.ts runs this copy too).
  B.startMcEstimate = function (priceUsd) {
    if (typeof priceUsd !== "number" || !isFinite(priceUsd) || priceUsd <= 0) return null;
    var v = 4000 / priceUsd; if (!isFinite(v) || v <= 0) return null;
    var digits = Math.max(0, 3 - Math.floor(Math.log10(v)));
    return v.toFixed(Math.min(digits, 12)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  };
  B.quotePriced = function (addr) { return (D.launchQuotes || []).indexOf(String(addr || "").toLowerCase()) >= 0; };
  (function () {
    var css = document.createElement("style");
    css.textContent = "#fStartMc .usd-na{display:inline-block;margin-left:8px;padding:1px 7px;border-radius:99px;font:700 10px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);border:1px solid var(--border)}"
      + "#fStartMc small{display:block;margin-top:6px;color:var(--muted)}";
    document.head.appendChild(css);
    function estHint() {
      var f = document.getElementById("fStartMc"); if (!f) return;
      var h = f.querySelector(".smc-est"), inp = f.querySelector("input"), est = f.dataset.est, sym = (f.querySelector(".smc-sym") || {}).textContent || "";
      if (!h) return;
      h.innerHTML = "";
      if (!est) { h.textContent = "No market price for " + sym + " — set the starting market cap yourself."; return; }
      if (inp.value === est) { h.appendChild(document.createTextNode("≈ $4,000 — ")); var b = document.createElement("b"); b.textContent = "estimated from market price"; h.appendChild(b); h.appendChild(document.createTextNode(". You can change it.")); return; }
      h.appendChild(document.createTextNode("Estimated from market price: " + est + " " + sym + " (≈ $4,000). "));
      var a = document.createElement("a"); a.href = "#"; a.textContent = "Use it"; a.onclick = function (e) { e.preventDefault(); inp.value = est; inp.dataset.user = ""; f.classList.remove("bad"); estHint(); }; h.appendChild(a);
    }
    function pairAsset(sym) { var p = null; (D.pairs || []).forEach(function (x) { if (x.symbol === sym) p = x; }); return p; }
    function sync() {
      var sel = document.getElementById("ctPair"); if (!sel) return;
      var anchor = document.querySelector('.pairgrid[data-for="ctPair"]'); anchor = (anchor && anchor.closest(".field")) || sel.closest(".field"); if (!anchor) return;
      var f = document.getElementById("fStartMc");
      if (!f) {
        f = document.createElement("div"); f.className = "field"; f.id = "fStartMc";
        f.innerHTML = '<label>Starting market cap (<span class="smc-sym"></span>)<span class="usd-na">USD unavailable</span></label>'
          + '<input id="ctStartMc" placeholder="0.00" inputmode="decimal">'
          + '<small class="smc-est"></small>'
          + '<small>This pair has no USD price on COUR, so the curve starts at the market cap you set here, in <span class="smc-sym"></span>. Prices on the token page are shown in <span class="smc-sym"></span>.</small>'
          + '<div class="err">Set a starting market cap.</div>';
        anchor.parentNode.insertBefore(f, anchor.nextSibling);
        f.querySelector("input").addEventListener("input", function () { f.classList.remove("bad"); this.dataset.user = "1"; estHint(); });
      }
      var pa = pairAsset(sel.value), show = !!pa && !B.quotePriced(pa.address);
      f.style.display = show ? "" : "none";
      f.querySelectorAll(".smc-sym").forEach(function (e) { e.textContent = pa ? B.dispSym(pa.symbol) : ""; });
      // prefill ≈ $4,000 at the market price; a pair change re-estimates unless the creator typed a value for this pair
      var inp = f.querySelector("input"), st = null;
      (D.stocks || []).forEach(function (x) { if (pa && String(x.token).toLowerCase() === String(pa.address).toLowerCase()) st = x; });
      var est = show ? B.startMcEstimate(st && st.priceUsd) : null;
      if (inp.dataset.pair !== (pa && pa.address)) { inp.dataset.pair = pa ? pa.address : ""; inp.dataset.user = ""; inp.value = est || ""; }
      f.dataset.est = est || "";
      estHint();
      // "Initial buy" label follows the pair: the amount is HYPE, wrapped (WHYPE pair) or swapped into the pair asset
      // before the buy (launch flow: o.buyEth → nativeToAsset)
      var bi = document.getElementById("ctBuy"), bl = bi && bi.closest(".field") && bi.closest(".field").querySelector("label");
      if (bl && pa) {
        var ps = B.dispSym(pa.symbol), wl = /^WHYPE$/i.test(pa.symbol);
        bl.textContent = wl ? "Initial buy (HYPE)" : "Initial buy (HYPE → " + ps + ")";
        var hint = bi.parentNode.querySelector(".ib-hint");
        if (!hint) { hint = document.createElement("small"); hint.className = "ib-hint"; hint.style.cssText = "display:block;margin-top:6px;color:var(--muted)"; bi.parentNode.insertBefore(hint, bi.nextSibling); }
        hint.textContent = wl ? "Optional. Wrapped 1:1 to WHYPE, then spent on your token in the launch transaction." : "Optional. Swapped to " + ps + " first, then spent on your token in the launch transaction.";
      }
    }
    document.addEventListener("change", function (e) { if (e.target && e.target.id === "ctPair") sync(); }, true);
    document.addEventListener("click", function (e) { if (e.target && e.target.closest && e.target.closest('.pairgrid[data-for="ctPair"]')) setTimeout(sync, 0); }, true);
    new MutationObserver(function () { if (document.getElementById("ctPair") && !document.getElementById("fStartMc")) sync(); }).observe(document.documentElement, { childList: true, subtree: true });
  })();

  // ---- Create: pair chips grouped "Crypto" | "Stock tokens" ----
  (function () {
    var css = document.createElement("style");
    css.textContent = ".pairgrid .pg-group{grid-column:1/-1;font:700 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:6px 0 -2px}";
    document.head.appendChild(css);
    new MutationObserver(function () {
      var box = document.querySelector('.pairgrid[data-for="ctPair"]'); if (!box || box.querySelector(".pg-group") || !box.children.length) return;
      var chips = [].slice.call(box.children), firstC = null, firstS = null;
      chips.forEach(function (b) { var v = b.dataset && b.dataset.v; if (!v) return; if (B.isCrypto(v)) { if (!firstC) firstC = b; } else if (!firstS) firstS = b; });
      function lab(txt, before) { if (!before) return; var d = document.createElement("div"); d.className = "pg-group"; d.textContent = txt; box.insertBefore(d, before); }
      lab("Crypto", firstC); lab("Stock tokens", firstS);
    }).observe(document.documentElement, { childList: true, subtree: true });
  })();

  // =====================================================================
  // OFFICIAL $COUR. Inactive until NEXT_PUBLIC_OFFICIAL_COUR_TOKEN is set (the $COUR launched on the COUR Factory; server → D.officialCour).
  //  • pinned first in every list (render + search seams call pinOfficial)
  //  • gold check + "Official" after every "$COUR" on screen (cards, token page, search, live trades,
  //    portfolio); first card of the Crypto section
  //  • impostors (another token named/ticked COUR) are shown as $COUR·abcd with "Not the official COUR"
  // =====================================================================
  var OFF = D.officialCour || null;
  function offTok() { var t = null; (D.tokens || []).forEach(function (x) { if (OFF && String(x.address).toLowerCase() === OFF) t = x; }); return t; }
  B.officialCour = function () { return OFF; };
  B.pinOfficial = function (list) {
    if (!OFF || !list || !list.length) return list;
    return list.slice().sort(function (a, b) { var A = String(a && a.address).toLowerCase() === OFF, Bb = String(b && b.address).toLowerCase() === OFF; return Number(Bb) - Number(A); });
  };
  (function officialBadges() {
    var GOLD = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="#f5c451" d="M12 1.6l2.5 1.8 3.1-.1 1 2.9 2.5 1.8-.9 3 .9 3-2.5 1.8-1 2.9-3.1-.1L12 22.4l-2.5-1.8-3.1.1-1-2.9-2.5-1.8.9-3-.9-3 2.5-1.8 1-2.9 3.1.1z"/><path fill="#1a1200" d="M10.4 15.6l-3.2-3.2 1.4-1.4 1.8 1.8 4.9-4.9 1.4 1.4z"/></svg>';
    var css = document.createElement("style");
    css.textContent = ".cour-off{display:inline-flex;align-items:center;gap:4px;margin-left:6px;padding:2px 8px 2px 4px;border-radius:999px;background:rgba(245,196,81,.14);border:1px solid rgba(245,196,81,.55);color:#f5c451;font:700 11px/1.3 var(--sans);vertical-align:middle;white-space:nowrap}"
      + ".cour-fake{display:inline-flex;align-items:center;margin-left:6px;padding:2px 8px;border-radius:999px;background:rgba(248,113,113,.14);border:1px solid rgba(248,113,113,.6);color:#f87171;font:700 11px/1.3 var(--sans);vertical-align:middle;white-space:nowrap}";
    document.head.appendChild(css);
    // badge follows the official token's own ticker (address-matched), so it is right whatever its symbol
    var OT = offTok(), OTICK = OT ? String(OT.tick).replace(/[^A-Za-z0-9]/g, "") : "COUR";
    var RX_OFF = new RegExp("\\$" + OTICK + "(?![·\\w])"), RX_FAKE = /\$?COUR·[0-9a-f]{4}/;
    function mark(node) {
      if (!node || node.nodeType !== 3) return;
      var v = node.nodeValue || "", el = node.parentElement;
      if (!el || el.closest(".cour-off,.cour-fake,script,style,textarea,input,#courFoot,#docs,#roadmap")) return;
      var kind = OFF && RX_OFF.test(v) ? "off" : RX_FAKE.test(v) ? "fake" : null;
      if (!kind || el.querySelector(kind === "off" ? ".cour-off" : ".cour-fake") || (el.nextElementSibling && el.nextElementSibling.classList.contains(kind === "off" ? "cour-off" : "cour-fake"))) return;
      var b = document.createElement("span");
      if (kind === "off") { b.className = "cour-off"; b.innerHTML = GOLD + "Official"; b.title = "Official COUR token · " + OFF; }
      else { b.className = "cour-fake"; b.textContent = "Not the official COUR"; }
      if (node.nextSibling) el.insertBefore(b, node.nextSibling); else el.appendChild(b);
    }
    function scan(root) { var w = document.createTreeWalker(root, 4, null), t, L = []; while ((t = w.nextNode())) if (t.nodeValue && (t.nodeValue.indexOf(OTICK) >= 0 || t.nodeValue.indexOf("COUR·") >= 0)) L.push(t); L.forEach(mark); }
    // the token page title shows the NAME: badge it when the open token is the official one
    function tkName() {
      var n = document.getElementById("tkName"), t = window._tkTok; if (!n || !t) return;
      var off = OFF && String(t.address || "").toLowerCase() === OFF, fake = !!t.notOfficial, has = n.parentNode.querySelector(".cour-off,.cour-fake");
      if (has && !((off && has.classList.contains("cour-off")) || (fake && has.classList.contains("cour-fake")))) { has.remove(); has = null; }
      if (!has && (off || fake)) { var b = document.createElement("span"); b.className = off ? "cour-off" : "cour-fake"; if (off) b.innerHTML = GOLD + "Official"; else b.textContent = "Not the official COUR"; n.parentNode.insertBefore(b, n.nextSibling); }
    }
    // Crypto section: $COUR first (a copy of its own card, same click target)
    function crypto() {
      var row = document.getElementById("cryRow"), t = offTok(); if (!row || !t || row.querySelector("[data-cour-official]")) return;
      var src = null; document.querySelectorAll("#sections .card").forEach(function (c) { if (!src && (c.textContent || "").indexOf("$" + t.tick) >= 0) src = c; });
      if (!src) return; var cp = src.cloneNode(true); cp.setAttribute("data-cour-official", "1"); row.insertBefore(cp, row.firstChild); row.scrollLeft = 0; requestAnimationFrame(function () { row.scrollLeft = 0; });
      var cnt = row.previousElementSibling && row.previousElementSibling.querySelector(".rh-count"); if (cnt) cnt.textContent = String(row.querySelectorAll(".card").length);
    }
    var busy = false;
    function run() { if (busy) return; busy = true; requestAnimationFrame(function () { try { scan(document.body); tkName(); if (OFF) crypto(); } catch (e) {} busy = false; }); }
    // only while there is something to mark (official CA configured, or an impostor in the list): no cost otherwise
    function start() { if (!OFF && !(D.tokens || []).some(function (x) { return x.notOfficial; })) return; run(); new MutationObserver(run).observe(document.body, { childList: true, subtree: true, characterData: true }); }
    if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  })();

  // keep stock prices live: /api/stocks is the same 60 s-cached on-chain read the server used
  setInterval(function () {
    if (document.hidden) return;
    fetch("/api/stocks", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.stocks) loadStocks(j.stocks); })
      .catch(function () {});
  }, 30000);
})();

// deep link /token/… or /stock/…: the server hides Home from the first paint (html.tok-boot) so no Home
// flashes before the token view; drop the class once the token view is up (or after 6 s, whatever happens)
(function () {
  var root = document.documentElement; if (!root.classList.contains("tok-boot")) return;
  var t0 = Date.now(), iv = setInterval(function () {
    var tv = document.getElementById("token");
    if ((tv && tv.classList.contains("active")) || Date.now() - t0 > 6000) { root.classList.remove("tok-boot"); clearInterval(iv); }
  }, 40);
})();
