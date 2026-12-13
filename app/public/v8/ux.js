/* COUR v9 UX fixes for phones and in-app wallet browsers (Bitget, MetaMask, Trust…).
 * Loaded with `defer` (runs after v9's inline scripts). v9 markup and render code are not
 * edited: this file only normalises inputs, wraps a few v9 globals and adds real links.
 *  1. Amount inputs: type=text + inputmode=decimal; "," or "." as the decimal separator
 *     (normalised to "." before v9 parses it); one separator max; no thousands separators;
 *     decimals capped to the asset's decimals. Typing and paste use the same rule.
 *  2. 25/50/75/100% + Max: the REAL balance (raw, bigint) of the selected asset via /api/rpc;
 *     native 100% leaves a gas reserve; buttons are disabled while the balance loads. The exact
 *     raw amount goes to the trade (bridge B.takeExact), so 100% sells exactly the balance.
 *  3. Copy: navigator.clipboard.writeText inside the click, fallback hidden textarea +
 *     execCommand("copy") for WebViews; "Copied" feedback in v9's style. Covers every copy
 *     button (v9's own ones too, by patching navigator.clipboard).
 *  4. Explorer: real <a href target=_blank rel=noopener> per chain; hidden when no explorer. */
(function () {
  var B = window.__V8BRIDGE__; if (!B) return;
  var D = B.data || {};
  function $(id) { return document.getElementById(id); }
  function W() { return window.EON_W || {}; }

  // ===================================================================== 1. decimal inputs
  var AMOUNT_IDS = ["ordAmt", "ordLimit", "ctBuy", "wmAmt", "pmA", "pmB", "pmZ"];
  function isAmount(el) {
    if (!el || el.tagName !== "INPUT" || el.readOnly) return false;
    return AMOUNT_IDS.indexOf(el.id) >= 0 || el.getAttribute("data-amount") != null;
  }
  function prep(el) {
    if (el.__courAmt) return; el.__courAmt = 1;
    if (el.type === "number") el.type = "text"; // type=number rejects "," on iOS id-ID keyboards
    el.setAttribute("inputmode", "decimal");
    el.setAttribute("autocomplete", "off"); el.setAttribute("autocorrect", "off"); el.setAttribute("spellcheck", "false");
    el.__courLast = el.value || "";
  }
  function prepAll(root) { AMOUNT_IDS.forEach(function (id) { var el = $(id); if (el) prep(el); }); if (root && root.querySelectorAll) [].forEach.call(root.querySelectorAll("input[data-amount]"), prep); }
  /** decimals of the asset an input is denominated in (caps the fraction digits) */
  function decOf(sym) {
    if (!sym) return 18;
    var d = 18; (D.pairs || []).forEach(function (p) { if (p.symbol === sym && p.decimals != null) d = p.decimals; });
    return d;
  }
  function decFor(el) {
    if (el.id === "ordLimit") return 8; // USD price
    if (el.id === "ordAmt") { var k = ($("ordPay") || {}).value || ""; return decOf(k.split(":")[1]); }
    if (el.id === "wmAmt") { var s = $("wmAsset") || $("wmFrom"); return decOf(s && s.value ? s.value.split(":")[1] : ""); }
    var a = el.getAttribute("data-dec"); return a ? +a : 18;
  }
  /** "1,5" → "1.5"; rejects 2+ separators or any other character. null = reject. */
  function normalise(v, dec) {
    v = String(v == null ? "" : v).replace(/[\s  ]/g, "").replace(/,/g, ".");
    if (v === "") return "";
    if (!/^[0-9]*\.?[0-9]*$/.test(v)) return null;
    if (v.charAt(0) === ".") v = "0" + v;
    var i = v.indexOf(".");
    if (i >= 0 && v.length - i - 1 > dec) v = v.slice(0, i + 1 + dec); // cap fraction digits
    if (dec === 0 && i >= 0) v = v.slice(0, i);
    return v;
  }
  B.normaliseAmount = normalise;
  document.addEventListener("input", function (e) {
    var el = e.target; if (!isAmount(el)) return;
    prep(el);
    var raw = el.value, n = normalise(raw, decFor(el));
    if (n === null) { // reject: restore the last valid value, keep the caret sensible
      var pos = Math.max(0, (el.selectionStart || 0) - (raw.length - el.__courLast.length));
      el.value = el.__courLast;
      try { el.setSelectionRange(pos, pos); } catch (x) {}
      var w = el.closest(".ord-in,.wm-amt,.row"); if (w) { w.classList.add("oc-shake"); setTimeout(function () { w.classList.remove("oc-shake"); }, 420); }
      return;
    }
    if (n !== raw) { var p = el.selectionStart; el.value = n; try { if (p != null) el.setSelectionRange(Math.min(p, n.length), Math.min(p, n.length)); } catch (x) {} }
    el.__courLast = n;
    if (el.__courExact && el.__courExact.value !== n) el.__courExact = null; // user edited: back to the typed amount
  }, true); // capture: runs before v9's own oninput → v9's parseFloat sees "1.5", never "1,5"
  // paste: same rule (handled by the input event above); strip a pasted thousands-grouped number early
  document.addEventListener("paste", function (e) {
    var el = e.target; if (!isAmount(el)) return; prep(el);
  }, true);
  document.addEventListener("focusin", function (e) { if (isAmount(e.target)) prep(e.target); }, true);
  new MutationObserver(function (m) { for (var i = 0; i < m.length; i++) if (m[i].addedNodes.length) { prepAll(document); return; } })
    .observe(document.documentElement, { childList: true, subtree: true });
  prepAll(document);

  // ===================================================================== 2. % buttons / Max
  var NATIVE = "C:";
  function fmtUnits(raw, dec, maxFrac) {
    var neg = raw < 0n; if (neg) raw = -raw;
    var base = 10n ** BigInt(dec), int = raw / base, frac = (raw % base).toString().padStart(dec, "0");
    if (maxFrac != null && maxFrac < dec) frac = frac.slice(0, maxFrac); // truncate = round DOWN (never above balance)
    frac = frac.replace(/0+$/, "");
    return (neg ? "-" : "") + int.toString() + (frac ? "." + frac : "");
  }
  B.fmtUnits = fmtUnits;
  function tokenByTick(tick) { var r = null; (D.tokens || []).forEach(function (t) { if (t.tick === tick) r = t; }); if (!r && window._tkTok && window._tkTok.tick === tick) r = window._tkTok; return r; }
  /** asset key (v9: "C:ETH" | "S:NVDA" | "T:TICK") → { kind, address, decimals } on the trading chain */
  function assetOf(key) {
    var k = String(key || ""), sym = k.slice(2);
    if (k.indexOf(NATIVE) === 0) return { kind: "native", sym: sym, decimals: 18 };
    if (k.indexOf("S:") === 0) {
      var a = null;
      (D.pairs || []).forEach(function (p) { if (p.symbol === sym) a = { kind: "erc20", sym: sym, address: p.address, decimals: p.decimals }; });
      if (!a) (D.stocks || []).forEach(function (s) { if (s.sym === sym && s.token) a = { kind: "erc20", sym: sym, address: s.token, decimals: s.decimals || 18 }; });
      return a;
    }
    if (k.indexOf("T:") === 0) { var t = tokenByTick(sym); return t && t.address ? { kind: "erc20", sym: sym, address: t.address, decimals: 18, tok: t } : null; }
    return null;
  }
  var CACHE = {}, INFL = {};
  function chainOf() { return (B.chainId && B.chainId()) || 4663; }
  function balKey(addr, a) { return chainOf() + ":" + addr.toLowerCase() + ":" + (a.kind === "native" ? "native" : a.address.toLowerCase()); }
  function readBalance(a, fresh) {
    var addr = W().addr; if (!addr || !a) return Promise.reject(new Error("no wallet"));
    var k = balKey(addr, a), c = CACHE[k];
    if (!fresh && c && Date.now() - c.at < 10000) return Promise.resolve(c.raw);
    if (INFL[k]) return INFL[k];
    var p = (a.kind === "native"
      ? B.rpcOn(chainOf(), "eth_getBalance", [addr, "latest"])
      : B.rpcOn(chainOf(), "eth_call", [{ to: a.address, data: "0x70a08231" + addr.slice(2).toLowerCase().padStart(64, "0") }, "latest"])
    ).then(function (h) { var raw = BigInt(h || "0x0"); CACHE[k] = { raw: raw, at: Date.now() }; delete INFL[k]; syncFloat(a, raw); return raw; },
      function (e) { delete INFL[k]; throw e; });
    INFL[k] = p; return p;
  }
  /** keep v9's float balances (used by its "Not enough …" checks) equal to the chain */
  function syncFloat(a, raw) {
    var w = W(), n = Number(fmtUnits(raw, a.decimals, 12));
    if (a.kind === "native") { if (w.cash) w.cash[a.sym || "ETH"] = n; return; }
    if (a.tok) { var H = window._holdings; if (H) { if (H[a.sym]) H[a.sym].qty = n; else if (n > 0) H[a.sym] = { tok: a.tok, qty: n, eth: 0 }; } return; }
    if (w.stocks) w.stocks[a.sym] = n;
  }
  /** gas kept back on a native 100%: 2M gas at the current price (covers L1 posting on Orbit),
   *  at least 0.00002 of the native coin */
  function gasReserve() {
    return B.rpcOn(chainOf(), "eth_gasPrice", []).then(function (h) { var r = BigInt(h) * 2000000n; return r > 20000000000000n ? r : 20000000000000n; },
      function () { return 50000000000000n; });
  }
  // exact amounts handed to the trade (bridge.js B.takeExact) while the input still shows them
  B.takeExact = function (side, payKey, tok) {
    var el = $("ordAmt"), x = el && el.__courExact;
    if (!x || x.side !== side || x.payKey !== payKey || x.tick !== (tok && tok.tick) || x.value !== el.value) return null;
    return x.raw;
  };
  /** v9's ordState "tokens sold" while the input still shows the exact share a % button filled
   *  (extract seam "ord-exact-tq"): the real amount, not a USD/price estimate that drifts with every
   *  realtime price tick and could flip the button to "Not enough" for a 100% sell */
  B.exactTokens = function (tok) {
    var el = $("ordAmt"), x = el && el.__courExact, pay = ($("ordPay") || {}).value;
    if (!x || x.side !== "sell" || x.tick !== (tok && tok.tick) || x.value !== el.value || x.payKey !== pay || x.raw == null) return null;
    return Number(fmtUnits(x.raw, x.dec || 18, 12));
  };
  function pctButtons() { return [].slice.call(document.querySelectorAll("#token .ord-pct button")); }
  function busy(btns, on) { btns.forEach(function (b) { b.disabled = on; b.setAttribute("aria-busy", on ? "true" : "false"); b.style.opacity = on ? ".45" : ""; b.style.cursor = on ? "wait" : ""; }); }
  function sellAsset() {
    var t = window._tkTok; if (!t) return null;
    if (t.stock) { var a = null; (D.pairs || []).forEach(function (p) { if (p.symbol === t.tick) a = { kind: "erc20", sym: t.tick, address: p.address, decimals: p.decimals }; }); if (!a) (D.stocks || []).forEach(function (s) { if (s.sym === t.tick && s.token) a = { kind: "erc20", sym: t.tick, address: s.token, decimals: s.decimals || 18 }; }); return a; }
    return t.address ? { kind: "erc20", sym: t.tick, address: t.address, decimals: 18, tok: t } : null;
  }
  function setAmt(el, str, exact) {
    el.value = str; el.__courLast = str; el.__courExact = exact ? Object.assign({ value: str }, exact) : null;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function v9Short() { var b = $("ordBtn"); return !!(b && /^Not enough/.test(b.textContent)); }
  var origPct = null;
  async function ordPctReal(p) {
    var w = W();
    if (!w.connected) return origPct ? origPct(p) : undefined; // v9: opens connect first
    var btns = pctButtons(), el = $("ordAmt"), t = window._tkTok; if (!el || !t) return;
    busy(btns, true);
    try {
      var sell = window._ordSide === "sell", payKey = ($("ordPay") || {}).value || "C:ETH";
      var C = window.COURChain;
      if (sell) {
        var ta = sellAsset(); if (!ta) throw new Error("no token");
        var bal = await readBalance(ta, true), tokensIn = (bal * BigInt(p)) / 100n;
        if (tokensIn <= 0n) { setAmt(el, "", null); return; }
        // v9's sell input is "amount to receive": fill it from a real quote of selling tokensIn
        var pa = assetOf(payKey), out = 0n, outDec = pa ? pa.decimals : 18, cid = chainOf();
        if (C && C.isV4Chain && C.isV4Chain(cid)) {
          // Elysium: what actually arrives in the chosen asset — sell → pair → HYPE → (other asset)
          var pairTok, pairOut;
          if (t.stock) { pairTok = ta.address; pairOut = tokensIn; }
          else { var m4 = await C.loadMarket(cid, t.address); pairTok = m4.stock; pairOut = (await C.quoteTrade({ market: m4, side: "sell", pay: "pair", amountIn: tokensIn, slippageBps: 100, tick: t.tick })).amountOut; }
          if (pa && pa.kind === "erc20" && String(pa.address).toLowerCase() === String(pairTok).toLowerCase()) { out = pairOut; }
          else {
            var wei = await C.quoteAssetToNative(cid, pairTok, pairOut);
            if (!pa || pa.kind === "native") { out = wei; outDec = 18; }
            else { out = await C.quoteNativeToAsset(cid, pa.address, wei); outDec = pa.decimals; }
          }
        }
        else if (C && t.stock) out = await C.quoteStock(cid, ta.address, "sell", tokensIn);
        else if (C) { var m = await C.loadMarket(cid, t.address); outDec = m.stockDecimals || outDec; out = (await C.quoteTrade({ market: m, side: "sell", pay: "pair", amountIn: tokensIn, slippageBps: 100, tick: t.tick })).amountOut; }
        var s = fmtUnits(out, outDec, Math.min(outDec, 8));
        setAmt(el, s, { side: "sell", payKey: payKey, tick: t.tick, raw: tokensIn, dec: ta.decimals });
        // v9 estimates the tokens sold from USD prices; if that estimate says "Not enough",
        // show a slightly lower receive amount (the exact balance share is still what's sold)
        for (var i = 0; i < 6 && v9Short() && out > 0n; i++) { out = (out * 995n) / 1000n; s = fmtUnits(out, outDec, Math.min(outDec, 8)); setAmt(el, s, { side: "sell", payKey: payKey, tick: t.tick, raw: tokensIn, dec: ta.decimals }); }
      } else {
        var a = assetOf(payKey); if (!a) throw new Error("unknown asset " + payKey);
        var b = await readBalance(a, true), amt = (b * BigInt(p)) / 100n;
        if (a.kind === "native") { var res = await gasReserve(); if (amt > b - res) amt = b - res; }
        if (amt <= 0n) { setAmt(el, "", null); if (window.ordCalc) window.ordCalc(); return; }
        var shown = fmtUnits(amt, a.decimals, Math.min(a.decimals, 8));
        // the input shows ≤ 8 decimals (rounded down); the trade uses the exact bigint
        setAmt(el, shown, { side: "buy", payKey: payKey, tick: t.tick, raw: amt });
      }
    } catch (e) {
      try { console.warn("[cour] % button", e); } catch (x) {}
      toast("Couldn't read your balance. Try again.");
    } finally { busy(btns, false); }
  }
  // prefetch the balance the buttons need, so they are ready (disabled until then)
  var pre = { key: "", t: 0 };
  function prefetch() {
    var w = W(), t = window._tkTok, btns = pctButtons(); if (!btns.length || !t) return;
    if (!w.connected) { busy(btns, false); return; }
    var a = window._ordSide === "sell" ? sellAsset() : assetOf(($("ordPay") || {}).value || "C:ETH");
    if (!a || !w.addr) { busy(btns, false); return; }
    var k = balKey(w.addr, a), c = CACHE[k];
    if (c && Date.now() - c.at < 10000) { busy(btns, false); return; }
    if (pre.key === k && Date.now() - pre.t < 3000) return;
    pre = { key: k, t: Date.now() }; busy(btns, true);
    readBalance(a).then(function () { busy(pctButtons(), false); }, function () { busy(pctButtons(), false); });
  }
  // ---- wallet modal Max (send / swap): real balance, native keeps gas ----
  // 25 / 50 / 75 % next to Max (same real balance; native keeps gas only at Max)
  new MutationObserver(function () {
    var mx = $("wmMax"); if (!mx || mx.__pct || !($("wmAsset") || $("wmFrom"))) return; mx.__pct = 1;
    // a row of its own under the amount box: inline they squeezed the input to 0 px on phones
    var box = mx.parentNode, row = document.createElement("div");
    row.className = "cour-wm-pct"; row.style.cssText = "display:flex;gap:6px;margin:8px 0 2px";
    [25, 50, 75].forEach(function (p) { var x = document.createElement("button"); x.type = "button"; x.className = mx.className; x.dataset.wmPct = p; x.textContent = p + "%"; x.style.flex = "1"; row.appendChild(x); });
    box.parentNode.insertBefore(row, box.nextSibling);
  }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("#wmMax,[data-wm-pct]"); if (!b) return;
    var sel = $("wmAsset") || $("wmFrom"); if (!sel) return; // other forms keep v9's own Max
    e.preventDefault(); e.stopImmediatePropagation();
    var pct = b.dataset.wmPct ? BigInt(b.dataset.wmPct) : 100n;
    var a = assetOf(sel.value), el = $("wmAmt"); if (!a || !el || !W().connected) return;
    b.disabled = true; var t0 = b.textContent; b.textContent = "…";
    readBalance(a, true).then(function (bal) {
      if (pct < 100n) return (bal * pct) / 100n;
      return a.kind === "native" ? gasReserve().then(function (r) { return bal > r ? bal - r : 0n; }) : bal;
    }).then(function (amt) { setAmt(el, amt > 0n ? fmtUnits(amt, a.decimals, Math.min(a.decimals, 8)) : "", null); })
      .catch(function () { toast("Couldn't read your balance. Try again."); })
      .then(function () { b.disabled = false; b.textContent = t0; });
  }, true);

  // ===================================================================== 3. copy
  function legacyCopy(txt) {
    var ta = document.createElement("textarea");
    ta.value = txt; ta.setAttribute("readonly", ""); ta.contentEditable = "true";
    ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;pointer-events:none";
    document.body.appendChild(ta);
    var ok = false, sel = document.getSelection(), prev = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    try {
      var r = document.createRange(); r.selectNodeContents(ta);
      if (sel) { sel.removeAllRanges(); sel.addRange(r); }
      ta.setSelectionRange(0, txt.length); // iOS needs both
      ok = document.execCommand("copy");
    } catch (x) { ok = false; }
    document.body.removeChild(ta);
    if (sel) { sel.removeAllRanges(); if (prev) sel.addRange(prev); }
    return ok;
  }
  var inWebView = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && !!window.ethereum;
  /** call synchronously inside the click handler */
  function copyText(txt) {
    txt = String(txt || ""); if (!txt) return Promise.resolve(false);
    var sync = false;
    // in-app wallet browsers often reject clipboard.writeText after the fact → do the
    // synchronous fallback first while we are still inside the user's tap
    if (inWebView || !(navigator.clipboard && window.isSecureContext && origWrite)) sync = legacyCopy(txt);
    if (navigator.clipboard && origWrite && window.isSecureContext) {
      return origWrite.call(navigator.clipboard, txt).then(function () { return true; }, function () { return sync || legacyCopy(txt); });
    }
    return Promise.resolve(sync);
  }
  B.copyText = copyText;
  // v9's own copy buttons call navigator.clipboard.writeText directly → give them the fallback too
  var origWrite = navigator.clipboard && navigator.clipboard.writeText;
  try {
    if (navigator.clipboard && origWrite) {
      Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: function (t) { return copyText(t); } });
    } else {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: function (t) { return copyText(t); } } });
    }
  } catch (x) {}

  // v9-style feedback: the button says "Copied" (like v9's wCopyAddr) + a short toast
  function toast(msg) {
    // own host with v9's .toaster look: v9 hides #toaster on every view but Home (toastOnView)
    var host = $("courToaster");
    if (!host) { host = document.createElement("div"); host.id = "courToaster"; host.className = "toaster"; host.style.zIndex = "70"; document.body.appendChild(host); }
    var el = document.createElement("div"); el.className = "toast"; el.setAttribute("data-cat", "newtoken");
    el.innerHTML = '<span class="toast-ic newtoken"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span><span class="toast-msg"></span>';
    el.lastChild.textContent = msg;
    host.appendChild(el); while (host.children.length > 3) host.removeChild(host.firstChild);
    setTimeout(function () { el.classList.add("out"); setTimeout(function () { if (el.parentNode) el.remove(); }, 420); }, 1800);
  }
  B.toast = toast;
  function copied(btn, txt, label) {
    var p = copyText(txt);
    if (window.eonSfx) try { window.eonSfx("copy"); } catch (x) {}
    p.then(function (ok) {
      if (btn) { var t0 = btn.getAttribute("data-label") || btn.textContent; btn.setAttribute("data-label", t0); btn.textContent = ok ? "Copied" : "Copy failed"; clearTimeout(btn.__ct); btn.__ct = setTimeout(function () { btn.textContent = btn.getAttribute("data-label"); btn.removeAttribute("data-label"); }, 1400); }
      toast(ok ? (label || "Copied") : "Couldn't copy. Long-press to copy instead.");
    });
  }
  window.wCopyAddr = function (b) { copied(b, W().addr, "Address copied"); };
  // any element with data-copy="<text>" copies on tap (used for CA, creator, tx hash below)
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("[data-copy]"); if (!b) return;
    e.preventDefault(); copied(b, b.getAttribute("data-copy"), b.getAttribute("data-copy-label") || "Copied");
  });

  // ===================================================================== 4. explorer links
  var css = document.createElement("style");
  css.textContent = "a.cour-xl{color:inherit;text-decoration:none}a.cour-xl:hover{color:var(--lime);text-decoration:underline}a.tk-chip{text-decoration:none;display:inline-block}.cour-hide{display:none!important}";
  document.head.appendChild(css);
  function tokenChain(t) { return (t && t.chainId) || chainOf(); }
  /** token page header: CA chip copies the full address; "Explorer ↗" becomes a real link */
  function wireTokenHeader() {
    var t = window._tkTok, chip = $("tkAddr"); if (!chip || !t) return;
    var box = chip.parentNode, ex = box && box.querySelector(".tk-chip:not(#tkAddr)");
    var addr = t.stock ? (function () { var a = ""; (D.stocks || []).forEach(function (s) { if (s.sym === t.tick) a = s.token; }); return a; })() : t.address;
    if (addr) { chip.setAttribute("data-copy", addr); chip.setAttribute("data-copy-label", "Contract address copied"); chip.title = "Copy " + addr; }
    else chip.removeAttribute("data-copy");
    var url = addr ? B.explorerUrl(tokenChain(t), "token", addr) : "";
    if (ex && ex.tagName !== "A") { var a = document.createElement("a"); a.className = ex.className; a.innerHTML = ex.innerHTML; a.target = "_blank"; a.rel = "noopener"; ex.parentNode.replaceChild(a, ex); ex = a; }
    if (ex) { if (url) { ex.href = url; ex.classList.remove("cour-hide"); } else { ex.removeAttribute("href"); ex.classList.add("cour-hide"); } }
    // About: Creator + Contract values copy on tap, with an explorer link next to them
    var about = $("tkAbout"), det = !t.stock && B.tokenDetail ? B.tokenDetail(t) : null;
    if (about) [].forEach.call(about.children, function (row) {
      var l = row.querySelector(".tk-ab-l"), v = row.querySelector(".tk-ab-v"); if (!l || !v || v.__cour) return;
      var full = l.textContent === "Creator" ? det && det.creator : l.textContent === "Contract" ? addr : null;
      if (!full || !/^0x[0-9a-fA-F]{40}$/.test(full)) return;
      v.__cour = 1; v.style.cursor = "pointer"; v.setAttribute("data-copy", full); v.setAttribute("data-copy-label", l.textContent + " address copied"); v.title = "Copy " + full;
      var u = B.explorerUrl(tokenChain(t), "address", full);
      if (u) { var a = document.createElement("a"); a.className = "cour-xl"; a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = " ↗"; a.setAttribute("aria-label", "View on explorer"); a.addEventListener("click", function (e) { e.stopPropagation(); }); v.appendChild(a); }
    });
  }
  /** "View transaction ↗" under a success message (order modal, create done) */
  function txLink(host, chainId, hash) {
    if (!host || !hash) return;
    var url = B.explorerUrl(chainId, "tx", hash), old = host.parentNode && host.parentNode.querySelector(".cour-txl"); if (old) old.remove();
    var d = document.createElement("div"); d.className = "cour-txl"; d.style.cssText = "margin-top:8px;font:12px var(--mono);display:flex;gap:12px;justify-content:center;flex-wrap:wrap";
    if (url) d.innerHTML = '<a class="cour-xl" style="color:var(--lime)" target="_blank" rel="noopener"></a>';
    d.innerHTML += '<button type="button" class="pf-copy">Copy tx hash</button>';
    if (url) { d.firstChild.href = url; d.firstChild.textContent = "View transaction ↗"; }
    d.lastChild.setAttribute("data-copy", hash); d.lastChild.setAttribute("data-copy-label", "Transaction hash copied");
    host.parentNode.insertBefore(d, host.nextSibling);
  }
  // wrap the bridge's trade/launch: the result carries the real tx hash
  var trade0 = B.trade;
  B.trade = function (o) {
    return trade0.apply(this, arguments).then(function (r) {
      setTimeout(function () { txLink($("ocSsub"), tokenChain(o.tok), r && r.hash); clearTimeout(window._ordCloseT); window._ordCloseT = setTimeout(function () { if (window.closeOrdModal) window.closeOrdModal(); var a = $("ordAmt"); if (a) a.value = ""; if (window.refreshAll) window.refreshAll(); if (window.ordCalc) window.ordCalc(); if (window.renderTokOrders) window.renderTokOrders(); }, 6000); }, 0);
      return r;
    });
  };
  var launch0 = B.launch;
  B.launch = function (o) {
    return launch0.apply(this, arguments).then(function (r) {
      setTimeout(function () {
        var sub = $("ctDoneSub"); txLink(sub, chainOf(), r && r.hash);
        var ca = r && r.tok && r.tok.address, box = sub && sub.parentNode && sub.parentNode.querySelector(".cour-txl");
        if (ca && box) { var c = document.createElement("button"); c.type = "button"; c.className = "pf-copy"; c.textContent = "Copy CA"; c.setAttribute("data-copy", ca); c.setAttribute("data-copy-label", "Contract address copied"); box.appendChild(c);
          var u = B.explorerUrl(chainOf(), "token", ca); if (u) { var a = document.createElement("a"); a.className = "cour-xl"; a.style.color = "var(--lime)"; a.target = "_blank"; a.rel = "noopener"; a.href = u; a.textContent = "Token on explorer ↗"; box.appendChild(a); } }
      }, 0);
      return r;
    });
  };

  // ===================================================================== wiring after v9's scripts
  function wrap(name, after) {
    var f = window[name]; if (typeof f !== "function" || f.__cour) return;
    var g = function () { var r = f.apply(this, arguments); try { after.apply(this, arguments); } catch (x) {} return r; };
    g.__cour = 1; window[name] = g;
  }
  function init() {
    origPct = window.ordPct;
    window.ordPct = function (p) { return ordPctReal(p); };
    window.ordPct.__cour = 1;
    wrap("openToken", function () { setTimeout(function () { wireTokenHeader(); prefetch(); }, 0); });
    wrap("ordCalc", function () { prefetch(); });
    wrap("ordSide", function (side) {
      var el = $("ordAmt"); if (el) el.__courExact = null;
      // "Receive in": Elysium defaults to HYPE (sell → pair → HYPE is automatic); elsewhere a
      // COUR token sale pays out in its pair asset
      var t = window._tkTok, sel = $("ordPay");
      var want = window.courCur && window.courCur() === "elysium" ? "C:HYPE" : t && !t.stock && t.pair ? "S:" + t.pair : null;
      if (side === "sell" && t && want && sel && sel.value !== want && [].some.call(sel.options, function (o) { return o.value === want; })) {
        sel.value = want; sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
      prefetch();
    });
    prepAll(document);
    if (window._tkTok) { wireTokenHeader(); prefetch(); }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.addEventListener("cour:tx-done", function () { CACHE = {}; });
})();

// ---------------------------------------------------------------------------------------------
// Phone header = ONE row like v9 mobile: logo · search · Connect · "⋯". Network, theme and sound
// move into the "⋯" menu (each item just presses the real control, so behaviour is unchanged).
// ---------------------------------------------------------------------------------------------
(function () {
  var css = document.createElement("style");
  css.textContent =
    "@media (max-width:820px){" +
    "header{display:flex!important;align-items:center;gap:8px;padding:10px 12px!important}" +
    "header .brand{padding:0!important;flex:none}" +
    "header .brand b.wm{font-size:24px!important}" +
    "header .bar{flex:1 1 auto;min-width:0;flex-wrap:nowrap!important;gap:8px!important;padding:0!important}" +
    "header .search-top{flex:1 1 auto!important;min-width:0;height:40px}" +
    "header .search-top .kbd{display:none}" +
    "header #netChip,header #themeBtn,header #sndBtn{display:none!important}" +
    "header .btn-connect{flex:none;padding:0 12px;height:40px;font-size:13px}" +
    "header .search-top{flex:1 1 0!important;min-width:44px!important}" +
    "header .w-chip{order:2;flex:none;max-width:42%;min-width:0;overflow:hidden}" +
    "header .w-chip .w-chip-txt span{display:none}" +
    "header .search-top input{min-width:0;width:100%}" +
    "#courMore{display:inline-grid!important;order:3}" +
    "}" +
    "#courMore{display:none;place-items:center;flex:none;width:40px;height:40px;border-radius:12px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--panel,#0e1310);color:var(--text,#eef2ee);font:800 18px/1 var(--sans);cursor:pointer}" +
    "#courMoreMenu{position:fixed;z-index:9999;right:10px;top:58px;min-width:210px;background:var(--panel,#0e1310);border:1px solid var(--border,rgba(255,255,255,.14));border-radius:14px;padding:6px;box-shadow:0 12px 40px rgba(0,0,0,.45);display:none}" +
    "#courMoreMenu.on{display:block}" +
    "#courMoreMenu button{display:flex;width:100%;align-items:center;justify-content:space-between;gap:10px;background:none;border:0;color:var(--text,#eef2ee);font:600 14px var(--sans);padding:12px;border-radius:10px;cursor:pointer;text-align:left}" +
    "#courMoreMenu button:active,#courMoreMenu button:hover{background:rgba(255,255,255,.06)}" +
    "#courMoreMenu small{color:var(--muted,#8b968e);font:600 12px var(--sans)}";
  document.head.appendChild(css);
  function txt(el) { return el ? (el.getAttribute("aria-label") || el.title || el.textContent || "").trim() : ""; }
  function init() {
    var bar = document.querySelector("header .bar"), con = bar && bar.querySelector(".btn-connect");
    if (!bar || !con || document.getElementById("courMore")) return;
    var b = document.createElement("button"); b.id = "courMore"; b.type = "button"; b.setAttribute("aria-label", "More"); b.textContent = "⋯";
    bar.appendChild(b);
    var m = document.createElement("div"); m.id = "courMoreMenu"; m.setAttribute("role", "menu"); document.body.appendChild(m);
    function item(label, value, fn) { var x = document.createElement("button"); x.type = "button"; x.innerHTML = "<span></span><small></small>"; x.firstChild.textContent = label; x.lastChild.textContent = value; x.onclick = function (e) { e.stopPropagation(); m.classList.remove("on"); fn(); }; return x; }
    function fill() {
      var net = document.getElementById("netChip"), th = document.getElementById("themeBtn"), sn = document.getElementById("sndBtn");
      m.innerHTML = "";
      if (net) m.appendChild(item("Network", (net.textContent || "").replace(/[▾▼]/g, "").trim(), function () { net.click(); }));
      if (th) m.appendChild(item("Theme", (document.getElementById("themeLbl") || th).textContent.trim() ? "Switch to " + (document.getElementById("themeLbl") || th).textContent.trim() : "Switch", function () { th.click(); }));
      if (sn) m.appendChild(item("Sound", /off/i.test(txt(sn)) ? "Off" : "On", function () { sn.click(); }));
    }
    b.onclick = function (e) { e.stopPropagation(); if (m.classList.contains("on")) { m.classList.remove("on"); return; } fill(); var r = b.getBoundingClientRect(); m.style.top = Math.round(r.bottom + 8) + "px"; m.classList.add("on"); };
    document.addEventListener("click", function (e) { if (!m.contains(e.target)) m.classList.remove("on"); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();

// ---------------------------------------------------------------------------------------------
// Footer = the content container's width (same left/right edges as the page sections), a tab title
// per view, and Oink's welcome bubble once per session (closable; hidden while the footer is in view).
// ---------------------------------------------------------------------------------------------
(function () {
  function $(id) { return document.getElementById(id); }
  // 1. footer aligned with #sections (symmetric at every width)
  var fcss = document.createElement("style");
  // one bottom gap = room for the floating bottom nav (no stacked paddings → no empty band)
  fcss.textContent = "@media(min-width:1024px){#courFoot.cf{padding-bottom:18px!important}main{padding-bottom:112px!important}#stage{padding-bottom:0!important}}"
    + "@media(max-width:1023px){#courFoot.cf.cf-out{margin:8px 16px 0!important;padding-bottom:calc(118px + env(safe-area-inset-bottom))!important}}";
  document.head.appendChild(fcss);
  function alignFoot() {
    var f = $("courFoot"), sec = $("sections"), main = document.querySelector("main");
    if (!f || !main) return;
    // phones: the side panels (Live trades, Top movers) follow <main>; the footer goes after them
    var panels = document.querySelectorAll(".news-panel, .side-panel"), last = panels.length ? panels[panels.length - 1] : null;
    if (window.innerWidth < 1024 && last && last.offsetParent && last.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_PRECEDING) { last.parentNode.insertBefore(f, last.nextSibling); f.classList.add("cf-out"); }
    else if (window.innerWidth >= 1024 && f.parentNode !== main) { main.appendChild(f); f.classList.remove("cf-out"); }
    if (window.innerWidth < 1024 || !sec || !sec.offsetParent) { f.style.marginLeft = f.style.marginRight = ""; return; }
    // shift by the real difference between the footer's and the sections' edges (main has padding)
    var r = sec.getBoundingClientRect(), fr = f.getBoundingClientRect(), cs = getComputedStyle(f);
    var ml = parseFloat(cs.marginLeft) || 0, mr = parseFloat(cs.marginRight) || 0;
    f.style.marginLeft = Math.round(ml + (r.left - fr.left)) + "px";
    f.style.marginRight = Math.round(mr + (fr.right - r.right)) + "px";
  }
  window.addEventListener("resize", alignFoot);
  // 2. tab titles
  var HOME = "COUR — Launch tokens paired with stocks & crypto on Elysium";
  function setTitle(v) {
    var t = window._tkTok, D = (window.__V8DATA__ || {}).docs;
    var map = { home: HOME, profile: "Portfolio · COUR", create: "Launch a token · COUR", pools: "Pools · COUR", category: "Explore · COUR" };
    if (v === "token" && t) document.title = (t.stock ? (t.name || t.tick) : (t.name || t.tick) + " ($" + t.tick + ")") + " · COUR";
    else if (v === "docs") { var h1 = document.querySelector("#docs h1"); document.title = (h1 ? h1.textContent : D ? D.title : "Docs") + " · COUR Docs"; }
    else if (v === "roadmap") document.title = "Roadmap 2027 · COUR";
    else if (v === "user") document.title = "Trader · COUR";
    else document.title = map[v] || HOME;
  }
  function wrapView() {
    var sv = window.showView; if (!sv || sv.__title) return;
    window.showView = function (v) { var r = sv.apply(this, arguments); try { setTitle(v); setTimeout(alignFoot, 50); } catch (e) {} return r; };
    window.showView.__title = 1;
  }
  // 3. Oink welcome bubble: once per session, ✕ to close, out of the way of the footer
  function oink() {
    var wrap = document.querySelector(".mascot"), type = $("mascotType"), bubble = document.querySelector(".mascot-bubble");
    if (!wrap || !type || !bubble) return;
    var st = document.createElement("style");
    st.textContent = ".mascot.cour-nobubble .mascot-bubble{opacity:0!important;pointer-events:none!important;visibility:hidden}.mascot-bubble .cour-x{position:absolute;top:4px;right:6px;border:0;background:none;color:inherit;font:700 13px/1 var(--sans);opacity:.55;cursor:pointer;padding:2px 4px}.mascot-bubble .cour-x:hover{opacity:1}";
    document.head.appendChild(st);
    var x = document.createElement("button"); x.type = "button"; x.className = "cour-x"; x.setAttribute("aria-label", "Close"); x.textContent = "✕";
    x.onclick = function (e) { e.stopPropagation(); closed = true; try { sessionStorage.setItem("cour-oink-closed", "1"); } catch (er) {} apply(); };
    bubble.appendChild(x);
    var closed = false, footVisible = false;
    try { closed = sessionStorage.getItem("cour-oink-closed") === "1"; } catch (e) {}
    function greeted() { try { return sessionStorage.getItem("cour-oink-greeted") === "1"; } catch (e) { return false; } }
    function apply() {
      var isGreet = /^Hey, welcome to COUR/.test(type.textContent || "") || (type.textContent || "") === "";
      var hide = closed || footVisible || (isGreet && greeted() && !wrap.__greetNow);
      wrap.classList.toggle("cour-nobubble", !!hide);
    }
    // the greeting plays once per session; afterwards it stays hidden (other Oink lines still show)
    new MutationObserver(function () {
      var t = type.textContent || "";
      if (/^Hey, welcome to COUR/.test(t) && !greeted()) { wrap.__greetNow = 1; if (/help you with\?$/.test(t)) { try { sessionStorage.setItem("cour-oink-greeted", "1"); } catch (e) {} setTimeout(function () { wrap.__greetNow = 0; apply(); }, 6000); } }
      apply();
    }).observe(type, { childList: true, characterData: true, subtree: true });
    var f = $("courFoot");
    if (f && "IntersectionObserver" in window) new IntersectionObserver(function (en) { footVisible = en[0].isIntersecting; apply(); }, { threshold: 0.05 }).observe(f);
    apply();
  }
  function init() { alignFoot(); setTimeout(alignFoot, 400); setTimeout(alignFoot, 1500); wrapView(); oink(); var v = (document.querySelector(".view.active") || {}).id; if (v) setTitle(v); }
  if (document.readyState === "complete") setTimeout(init, 0); else window.addEventListener("load", function () { setTimeout(init, 0); });
  // openToken switches view without showView in some paths: retitle on token open too
  document.addEventListener("click", function () { setTimeout(function () { var v = (document.querySelector(".view.active") || {}).id; if (v) setTitle(v); }, 120); }, true);
})();

// ---------------------------------------------------------------------------------------------
// Home right column (v9 reference): Top users → Live trades → Top Movers, following the scroll and
// filling the screen height (no black band beside or under it). Docs hide the column (docs-view.js).
// ---------------------------------------------------------------------------------------------
(function () {
  var css = document.createElement("style");
  css.textContent =
    // reference "index (2).html": compact Top users card in the ~304px column
    ".news-panel #topUsers{flex:0 0 auto;margin:0 0 16px;background:var(--surface);border:1px solid var(--border-strong);border-radius:16px;padding:14px 12px 12px}" +
    ".news-panel #topUsers .row-head{margin:0 0 12px;padding:0 1px 11px;border-bottom:2px solid var(--ink,var(--border))}.news-panel #topUsers .row-head h2{font-size:16px;margin:0}" +
    ".news-panel #topUsers .tu-pod{gap:8px}.news-panel #topUsers .tu-pc{padding:28px 6px 12px;border-radius:16px}.news-panel #topUsers .tu-pc.p1{padding:36px 6px 16px}.news-panel #topUsers .tu-pc .tu-ava{width:48px;height:48px}.news-panel #topUsers .tu-pc.p1 .tu-ava{width:62px;height:62px}.news-panel #topUsers .tu-pc .tu-nm{font-size:9.5px;margin-top:9px}.news-panel #topUsers .tu-pc .tu-v{font-size:13px}.news-panel #topUsers .tu-pc.p1 .tu-v{font-size:15px}.news-panel #topUsers .tu-pc .tu-sb{font-size:10.5px;padding:2px 7px}.news-panel #topUsers .tu-medal{top:7px;left:7px;width:20px;height:20px;font-size:11px}.news-panel #topUsers .tu-crown{width:22px;height:17px;top:7px}.news-panel #topUsers .tu-list{grid-template-columns:1fr}.news-panel #topUsers .tu-row{padding:9px 12px}.news-panel #topUsers .tu-ava{width:40px;height:40px}" +
    // reference button + mono address line
    ".tu-all{border:2px solid var(--ink,var(--border-strong))!important;background:var(--surface-2)!important;box-shadow:0 3px 0 var(--ink,transparent);transition:transform .08s,box-shadow .08s}.tu-all:active{transform:translateY(3px);box-shadow:0 1px 0 var(--ink,transparent)!important}.tu-sb{font-family:var(--mono)}" +
    // names never lose their start ("0x…"): block + end ellipsis instead of a centred flex box clipping both sides
    ".tu-pc .tu-nm{display:block;width:100%;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tu-pc .tu-nm .vchk{display:inline-block;vertical-align:middle}" +
    // empty places: grey Oink silhouette + "—" (never invented users)
    ".tu-empty{cursor:default;pointer-events:none}.tu-empty .tu-ghost svg{filter:grayscale(1) brightness(.45);opacity:.55}.tu-pc.tu-empty{opacity:.7}.tu-pc.tu-empty .tu-v,.tu-row.tu-empty .tu-v,.tu-empty .tu-nm,.tu-empty .tu-sb{color:var(--muted)!important}.tu-pc.p1.tu-empty::after{display:none}.tu-pc.p1.tu-empty .tu-ava{animation:none}" +
    // desktop: the column is part of the page — natural height, no inner scrolling, moves with the page
    // (no scroll JS). Live trades: latest 8; Top Movers: 10 rows.
    "@media(min-width:821px){.news-panel{height:auto!important}.news-panel .news-box{flex:none!important;min-height:0}.news-panel .news-list{flex:none!important;overflow:visible!important;max-height:none!important}.news-panel .news-list>:nth-child(n+7){display:none!important}.news-panel .movers{flex:none!important;overflow:visible!important;margin-top:16px!important}.news-panel .movers-list>:nth-child(n+9){display:none!important}}" +
    // thin theme scrollbars on every scrolling panel (Chrome/Edge/Safari + Firefox)
    ".news-panel *,.news-panel,.news-list,.movers,.movers-list,.hscroll,.dv-side,.dv-toc{scrollbar-width:thin;scrollbar-color:var(--border-strong) transparent}" +
    ".news-panel ::-webkit-scrollbar,.news-panel::-webkit-scrollbar,.movers::-webkit-scrollbar,.news-list::-webkit-scrollbar,.dv-side::-webkit-scrollbar,.dv-toc::-webkit-scrollbar{width:6px;height:6px;background:transparent}" +
    ".news-panel ::-webkit-scrollbar-thumb,.news-panel::-webkit-scrollbar-thumb,.movers::-webkit-scrollbar-thumb,.news-list::-webkit-scrollbar-thumb,.dv-side::-webkit-scrollbar-thumb,.dv-toc::-webkit-scrollbar-thumb{background:var(--border-strong);border-radius:6px}" +
    ".news-panel ::-webkit-scrollbar-track,.news-panel ::-webkit-scrollbar-corner{background:transparent}" +
    // phones: Top users is a full section, podium stays 3 columns
    "@media(max-width:820px){#topUsers .tu-pod{grid-template-columns:1fr 1.18fr 1fr}}" +
    "body.theme-cartoon .news-panel #topUsers{border:2.5px solid var(--ink);border-radius:24px;box-shadow:0 6px 0 var(--ink)}";
  document.head.appendChild(css);
  function place() {
    var p = document.querySelector(".news-panel"), tu = document.getElementById("topUsers");
    if (p && tu && tu.parentNode !== p) p.insertBefore(tu, p.firstChild);
  }
  // The stage is absolutely positioned and the column is absolute inside it, so the page height comes
  // from <main>. When the column is taller than the left content, <main> gets a min-height so the page
  // (and the footer) end below it. Runs on load/resize/content change only — never on scroll.
  var last = -1, pend = 0;
  function fit() {
    pend = 0;
    var p = document.querySelector(".news-panel"), f = document.getElementById("courFoot");
    if (!p || !f) return;
    var sp = document.getElementById("colSpacer");
    if (!sp) { sp = document.createElement("div"); sp.id = "colSpacer"; sp.setAttribute("aria-hidden", "true"); }
    if (sp.nextElementSibling !== f) f.parentNode.insertBefore(sp, f);
    if (window.innerWidth <= 820 || getComputedStyle(p).display === "none") { if (sp.style.height !== "0px") { sp.style.height = "0px"; last = -1; } return; }
    // footer must start below the column: grow the spacer by exactly the missing distance
    var cur = sp.offsetHeight, footTop = f.offsetTop - cur, need = Math.max(0, Math.ceil(p.offsetTop + p.offsetHeight + 12 - footTop));
    if (Math.abs(need - last) < 4) return;
    last = need; sp.style.height = need + "px";
    window.dispatchEvent(new Event("resize")); // v9 fitStage recomputes the page height
  }
  function sched() { if (!pend) pend = setTimeout(fit, 120); } // debounced: live-trade updates never cause a burst of re-layouts
  function init() { place(); sched(); }
  if (window.ResizeObserver) { var ro = new ResizeObserver(sched); var obs = function () { var p = document.querySelector(".news-panel"); if (p && !p.__ro) { p.__ro = 1; ro.observe(p); } }; obs(); document.addEventListener("DOMContentLoaded", obs); }
  window.addEventListener("resize", sched);
  new MutationObserver(function () { place(); }).observe(document.documentElement, { childList: true, subtree: false });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.addEventListener("load", init);
  document.addEventListener("click", function () { setTimeout(sched, 400); }, true); // a view change re-runs fitStage
})();

// ---------------------------------------------------------------------------------------------
// Phones: Oink never covers controls. Smaller on phones; when it overlaps a carousel arrow (or any
// button) it slides to the screen edge, fades and lets taps through, and comes back after.
// ---------------------------------------------------------------------------------------------
(function () {
  var css = document.createElement("style");
  css.textContent = "@media(max-width:820px){.mascot{width:60px!important;transition:transform .25s ease,opacity .25s ease}.mascot.cour-dodge{transform:translate(62%,-50%)!important;opacity:.45}.mascot.cour-dodge .mascot-bubble{opacity:0!important;visibility:hidden}}";
  document.head.appendChild(css);
  var raf = 0;
  function check() {
    raf = 0;
    var m = document.querySelector(".mascot"); if (!m || window.innerWidth > 820) return;
    var img = m.querySelector(".mascot-img") || m, r = img.getBoundingClientRect();
    if (m.classList.contains("cour-dodge")) { r = { left: r.left - r.width * 0.62, right: r.right - r.width * 0.62, top: r.top, bottom: r.bottom }; }
    var hit = false;
    document.querySelectorAll(".sc-btn, .row-tools button, .tk-tf, .wl-mini").forEach(function (b) {
      if (hit) return; var q = b.getBoundingClientRect(); if (!q.width) return;
      if (q.right > r.left - 6 && q.left < r.right + 6 && q.bottom > r.top - 6 && q.top < r.bottom + 6) hit = true;
    });
    m.classList.toggle("cour-dodge", hit);
  }
  function sched() { if (!raf) raf = requestAnimationFrame(check); }
  window.addEventListener("scroll", sched, { passive: true });
  window.addEventListener("resize", sched);
  document.addEventListener("click", function () { setTimeout(sched, 400); }, true);
  setInterval(sched, 1500);
})();
