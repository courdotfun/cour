/* COUR docs behaviour (CSP: external file). Diagrams use the real contract parameters:
 * supply 1e9 · start $4,000 · graduation $60,000 (×15) · vT0 1,071,428,571.43 · vTStop 276,641,667.59
 * creator fee 1–10 % · split 80/20 · anti-snipe 99 % × ((5−t)/5)^6 over 5 s · LP NFT → 0x…dEaD */
(function () {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var DATA = {}; try { DATA = JSON.parse(($("#docs-data") || {}).textContent || "{}"); } catch (e) {}
  var SUPPLY = 1e9, START = 4000, VT0 = 1071428571.43, VTSTOP = 276641667.59, VS0 = (START / SUPPLY) * VT0, K = VS0 * VT0;
  var HYPE = 0; // live HYPE price, filled from /api/stocks
  function fmt$(v) { return v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(v >= 1e4 ? 1 : 2) + "K" : "$" + v.toFixed(v < 10 ? 2 : 0); }
  function sub(p) { // 0.000004123 → 0.0₅4123
    if (!(p > 0)) return "0"; if (p >= 0.01) return p.toFixed(4);
    var z = Math.max(0, -Math.floor(Math.log10(p)) - 1), d = Math.round(p * Math.pow(10, z + 4)), S = "₀₁₂₃₄₅₆₇₈₉";
    return "0.0" + String(z).split("").map(function (c) { return S[+c]; }).join("") + d;
  }
  function toast(t) { var e = $("[data-toast]"); if (!e) return; e.textContent = t; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(function () { e.classList.remove("on"); }, 1800); }
  function copy(text) { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast("Copied"); }, function () { var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); toast("Copied"); } catch (e) {} ta.remove(); }); }
  var SVGNS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) { var e = document.createElementNS(SVGNS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }
  function css(v) { return getComputedStyle(document.body).getPropertyValue(v).trim() || "#c3f53c"; }

  // ── drawer (phone) ───────────────────────────────────────────────
  var side = $("[data-side]"), scrim = $("[data-scrim]");
  function drawer(on) { if (side) side.classList.toggle("open", on); if (scrim) scrim.classList.toggle("on", on); }
  var mb = $("[data-menu]"); if (mb) mb.onclick = function () { drawer(!side.classList.contains("open")); };
  if (scrim) scrim.onclick = function () { drawer(false); };

  // ── scroll-spy ───────────────────────────────────────────────────
  var heads = $$("article h2[id]"), links = $$(".toc a[data-toc]");
  function spy() {
    var cur = heads.length ? heads[0].id : null;
    heads.forEach(function (h) { if (h.getBoundingClientRect().top < 120) cur = h.id; });
    links.forEach(function (a) { a.classList.toggle("on", a.dataset.toc === cur); });
  }
  if (heads.length) { window.addEventListener("scroll", spy, { passive: true }); spy(); }
  $$(".toc-m a").forEach(function (a) { a.addEventListener("click", function () { var d = a.closest("details"); if (d) d.open = false; }); });

  // ── search ───────────────────────────────────────────────────────
  var si = $("[data-search]"), sr = $("[data-sres]"), hl = -1;
  function results(q) {
    q = q.trim().toLowerCase(); if (q.length < 2) return [];
    var out = [];
    (DATA.index || []).forEach(function (p) {
      var sc = 0, at = null;
      if (p.t.toLowerCase().indexOf(q) >= 0) sc += 10;
      if (p.d.toLowerCase().indexOf(q) >= 0) sc += 4;
      p.h.forEach(function (h) { if (h[1].toLowerCase().indexOf(q) >= 0) { sc += 6; at = at || h; } });
      var i = p.x.toLowerCase().indexOf(q); if (i >= 0) sc += 2;
      if (sc) out.push({ p: p, sc: sc, at: at, snip: i >= 0 ? p.x.slice(Math.max(0, i - 50), i + 90) : p.d });
    });
    return out.sort(function (a, b) { return b.sc - a.sc; }).slice(0, 8);
  }
  function showRes() {
    var rs = results(si.value); hl = -1;
    sr.innerHTML = ""; if (!rs.length) { sr.classList.toggle("on", si.value.trim().length >= 2); if (si.value.trim().length >= 2) sr.innerHTML = '<a><small>No results</small></a>'; return; }
    rs.forEach(function (r) { var a = document.createElement("a"); a.href = "/docs/" + r.p.s + (r.at ? "#" + r.at[0] : ""); a.textContent = r.p.t + (r.at ? " › " + r.at[1] : ""); var s = document.createElement("small"); s.textContent = "…" + r.snip + "…"; a.appendChild(s); sr.appendChild(a); });
    sr.classList.add("on");
  }
  if (si) {
    si.addEventListener("input", showRes);
    si.addEventListener("keydown", function (e) {
      var as = $$("a", sr); if (!as.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hl = (hl + (e.key === "ArrowDown" ? 1 : -1) + as.length) % as.length; as.forEach(function (a, i) { a.classList.toggle("hl", i === hl); }); }
      if (e.key === "Enter") { var t = as[Math.max(0, hl)]; if (t && t.href) location.href = t.href; }
      if (e.key === "Escape") { sr.classList.remove("on"); si.blur(); }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "/" && document.activeElement !== si && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); si.focus(); } });
    document.addEventListener("click", function (e) { if (!e.target.closest(".search")) sr.classList.remove("on"); });
  }

  // ── Copy for AI ──────────────────────────────────────────────────
  var aiB = $("[data-ai]"), aiM = $("[data-ai-menu]");
  if (aiB) aiB.onclick = function (e) { e.stopPropagation(); aiM.classList.toggle("on"); };
  document.addEventListener("click", function (e) { if (aiM && !e.target.closest(".ai")) aiM.classList.remove("on"); });
  $$("[data-copy]").forEach(function (b) {
    b.onclick = function () {
      aiM.classList.remove("on");
      if (b.dataset.copy === "page") return copy(DATA.md || document.title);
      fetch("/llms.txt").then(function (r) { return r.text(); }).then(copy, function () { toast("Couldn't load /llms.txt"); });
    };
  });
  var ol = $("[data-open-llms]"); if (ol) ol.onclick = function () { window.open("/llms.txt", "_blank", "noopener"); };
  $$(".copy-code").forEach(function (b) { b.onclick = function () { copy(b.parentNode.querySelector("code").textContent); }; });

  // ── widgets ──────────────────────────────────────────────────────
  function head(w, t, s) { w.innerHTML = "<h4></h4><div class='sub'></div>"; w.firstChild.textContent = t; w.children[1].textContent = s; }

  function curve(w) {
    head(w, "Bonding curve — every COUR token", "Drag to see price and market cap as the supply sells. Values in USD at launch prices of the pair asset.");
    var W = 640, H = 260, P = { l: 52, r: 16, t: 14, b: 34 };
    var svg = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Bonding curve" }, w);
    var maxS = VT0 - VTSTOP, X = function (s) { return P.l + (s / SUPPLY) * (W - P.l - P.r) / 0.8; };
    var mc = function (s) { var vT = VT0 - s, vS = K / vT; return (vS / vT) * SUPPLY; };
    var Y = function (v) { return H - P.b - ((v - 0) / 66000) * (H - P.t - P.b); };
    [0, 20000, 40000, 60000].forEach(function (v) { el("line", { x1: P.l, x2: W - P.r, y1: Y(v), y2: Y(v), stroke: "rgba(150,170,155,.18)" }, svg); var t = el("text", { x: P.l - 8, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: css("--muted") }, svg); t.textContent = fmt$(v); });
    [0, 20, 40, 60, 80].forEach(function (pc) { var t = el("text", { x: X(SUPPLY * pc / 100), y: H - 12, "text-anchor": "middle", "font-size": 11, fill: css("--muted") }, svg); t.textContent = pc + "%"; });
    var d = ""; for (var i = 0; i <= 120; i++) { var s = (maxS * i) / 120; d += (i ? "L" : "M") + X(s).toFixed(1) + "," + Y(mc(s)).toFixed(1); }
    el("path", { d: d, fill: "none", stroke: css("--lime"), "stroke-width": 3 }, svg);
    el("line", { x1: X(maxS), x2: X(maxS), y1: P.t, y2: H - P.b, stroke: css("--teal") || "#2dd4a0", "stroke-dasharray": "5 5" }, svg);
    var gl = el("text", { x: X(maxS) - 6, y: P.t + 12, "text-anchor": "end", "font-size": 11, fill: "#2dd4a0" }, svg); gl.textContent = "Graduation · $60K · 79.5 % sold";
    var dot = el("circle", { r: 6, fill: css("--lime") }, svg), guide = el("line", { stroke: "rgba(195,245,60,.5)", "stroke-dasharray": "3 4" }, svg);
    var row = document.createElement("div"); row.className = "wrow"; row.innerHTML = "<label>Supply sold</label><input type='range' min='0' max='1000' value='300' aria-label='Supply sold'>"; w.appendChild(row);
    var kv = document.createElement("div"); kv.className = "kv"; w.appendChild(kv);
    function upd() {
      var s = maxS * (+row.lastChild.value / 1000), vT = VT0 - s, vS = K / vT, m = (vS / vT) * SUPPLY, paid = vS - VS0;
      dot.setAttribute("cx", X(s)); dot.setAttribute("cy", Y(m)); guide.setAttribute("x1", X(s)); guide.setAttribute("x2", X(s)); guide.setAttribute("y1", Y(m)); guide.setAttribute("y2", H - P.b);
      kv.innerHTML = "";
      [[((s / SUPPLY) * 100).toFixed(1) + "%", "of supply sold"], [fmt$(m), "market cap"], ["$" + sub(m / SUPPLY), "price per token"], [fmt$(paid) + (HYPE ? " ≈ " + (paid / HYPE).toFixed(0) + " HYPE" : ""), "pair value paid in"]]
        .forEach(function (a) { var x = document.createElement("div"); x.innerHTML = "<b></b><span></span>"; x.firstChild.textContent = a[0]; x.lastChild.textContent = a[1]; kv.appendChild(x); });
    }
    row.lastChild.oninput = upd; upd(); w._upd = upd;
  }

  function fees(w) {
    head(w, "Fee calculator", "Pick a creator fee and a trade size. The same rule applies on the curve and, after graduation, on the Uniswap v4 pool (COUR hook).");
    var st = { fee: 3, amt: 100, grad: false };
    var chips = document.createElement("div"); chips.className = "wrow"; w.appendChild(chips);
    for (var f = 1; f <= 10; f++) (function (f) { var c = document.createElement("button"); c.type = "button"; c.className = "chip"; c.textContent = f + "%"; c.onclick = function () { st.fee = f; draw(); }; chips.appendChild(c); })(f);
    var r2 = document.createElement("div"); r2.className = "wrow"; r2.innerHTML = "<label>Trade size $</label><input type='number' min='1' value='100' style='width:110px;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:9px;padding:6px 9px'><span style='flex:1'></span><button type='button' class='chip on' data-ph='0'>Before graduation</button><button type='button' class='chip' data-ph='1'>After graduation</button>"; w.appendChild(r2);
    r2.querySelector("input").oninput = function () { st.amt = Math.max(0, +String(this.value).replace(",", ".") || 0); draw(); };
    $$("[data-ph]", r2).forEach(function (b) { b.onclick = function () { st.grad = b.dataset.ph === "1"; draw(); }; });
    var bar = document.createElement("div"); bar.style.cssText = "display:flex;height:16px;border-radius:9px;overflow:hidden;margin:14px 0 4px;background:var(--surface-2)"; w.appendChild(bar);
    var kv = document.createElement("div"); kv.className = "kv"; w.appendChild(kv);
    var note = document.createElement("div"); note.className = "sub"; note.style.marginTop = "10px"; w.appendChild(note);
    function draw() {
      $$(".chip", chips).forEach(function (c, i) { c.classList.toggle("on", i + 1 === st.fee); });
      $$("[data-ph]", r2).forEach(function (b) { b.classList.toggle("on", (b.dataset.ph === "1") === st.grad); });
      var fee = st.amt * st.fee / 100, cr = fee * 0.8, pr = fee - cr;
      // the fee itself, split 80 / 20 (to scale)
      bar.innerHTML = "<i title='creator side 80 %' style='width:80%;background:var(--lime)'></i><i title='protocol 20 %' style='width:20%;background:#2dd4a0'></i>";
      kv.innerHTML = "";
      [["$" + fee.toFixed(2), "total fee (" + st.fee + "%)"], ["$" + cr.toFixed(2), "creator side · 80 %"], ["$" + pr.toFixed(2), "COUR protocol · 20 %"], ["$" + (st.amt - fee).toFixed(2), "goes into the trade"]]
        .forEach(function (a) { var x = document.createElement("div"); x.innerHTML = "<b></b><span></span>"; x.firstChild.textContent = a[0]; x.lastChild.textContent = a[1]; kv.appendChild(x); });
      note.textContent = st.grad ? "After graduation the COUR hook takes the fee on every Uniswap v4 swap (buy: from the amount in, sell: from the amount out). The pool's own LP fee is 0." : "On the curve the fee is taken from the pair amount you pay (buy) or receive (sell). In the first 5 seconds after launch an anti-snipe tax is added on buys.";
    }
    draw();
  }

  function modes(w) {
    head(w, "Where the fee goes — the 4 fee modes", "Every fee lands in the FeeVault. 20 % is the protocol's; the creator picks at launch where the other 80 % goes.");
    var M = [["Creator", "Fee recipient claims it (FeeVault.claim)."], ["Holders", "Shared by every eligible holder, pro rata; each claims (claimHolder)."], ["Buyback", "Budget the fee recipient spends on buying the token (executeBuyback, ≥ $50); tokens go to the recipient."], ["Buyback & burn", "Same buyback, tokens are sent to 0x…dEaD."]];
    var cur = 0, row = document.createElement("div"); row.className = "wrow"; w.appendChild(row);
    M.forEach(function (m, i) { var c = document.createElement("button"); c.type = "button"; c.className = "chip"; c.textContent = m[0]; c.onclick = function () { cur = i; draw(); }; row.appendChild(c); });
    var W = 640, H = 200, svg = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Fee flow" }, w);
    var txt = document.createElement("div"); txt.className = "sub"; txt.style.marginTop = "8px"; w.appendChild(txt);
    function box(x, y, w2, h, label, on, color) { el("rect", { x: x, y: y, width: w2, height: h, rx: 12, fill: on ? "rgba(195,245,60,.10)" : "rgba(150,170,155,.08)", stroke: on ? (color || css("--lime")) : "rgba(150,170,155,.3)" }, svg); var t = el("text", { x: x + w2 / 2, y: y + h / 2 + 4, "text-anchor": "middle", "font-size": 13, "font-weight": 700, fill: css("--text") }, svg); t.textContent = label; }
    function arrow(x1, y1, x2, y2, label, on) { el("path", { d: "M" + x1 + "," + y1 + " L" + x2 + "," + y2, stroke: on ? css("--lime") : "rgba(150,170,155,.35)", "stroke-width": on ? 2.5 : 1.5, fill: "none", "marker-end": "url(#ah)" }, svg); if (label) { var t = el("text", { x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 6, "text-anchor": "middle", "font-size": 11, fill: css("--muted") }, svg); t.textContent = label; } }
    function draw() {
      $$(".chip", row).forEach(function (c, i) { c.classList.toggle("on", i === cur); });
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      var defs = el("defs", {}, svg), mk = el("marker", { id: "ah", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto" }, defs); el("path", { d: "M0,0 L10,5 L0,10 z", fill: css("--muted") }, mk);
      box(10, 80, 110, 44, "Trade fee", true); arrow(120, 102, 200, 102, "", true); box(200, 80, 110, 44, "FeeVault", true);
      arrow(310, 92, 420, 40, "20 %", true); box(420, 18, 210, 44, "COUR protocol treasury", true, "#2dd4a0");
      arrow(310, 112, 420, 160, "80 %", true); box(420, 138, 210, 44, ["Fee recipient", "All holders", "Buyback → recipient", "Buyback → 0x…dEaD"][cur], true);
      txt.textContent = M[cur][1];
    }
    draw();
  }

  function timeline(w) {
    head(w, "Life of a token", "From launch to a permanent Uniswap v4 pool.");
    var S = [["Launch", "1B supply minted to the curve · launch fee 0"], ["Anti-snipe", "first 5 s: buy tax 99 % → 0"], ["Bonding curve", "$4K → $60K market cap"], ["Graduation", "79.5 % of supply sold"], ["Uniswap v4 pool", "full range · COUR hook fee"], ["LP NFT → 0x…dEaD", "liquidity can never be removed"]];
    var ol = document.createElement("div"); ol.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;counter-reset:s";
    S.forEach(function (s, i) { var d = document.createElement("div"); d.style.cssText = "position:relative;background:var(--surface-2);border-radius:14px;padding:12px 12px 12px 40px"; d.innerHTML = "<span style='position:absolute;left:12px;top:12px;width:20px;height:20px;border-radius:50%;background:" + (i === 3 ? "#2dd4a0" : "var(--lime)") + ";color:#06100a;font:800 11px/20px var(--mono);text-align:center'>" + (i + 1) + "</span><b style='display:block;font-size:14px'></b><span style='font-size:12.5px;color:var(--muted)'></span>"; d.children[1].textContent = s[0]; d.children[2].textContent = s[1]; ol.appendChild(d); });
    w.appendChild(ol);
  }

  function snipe(w) {
    head(w, "Anti-snipe tax", "Tax on buys in the first 5 seconds: 99 % × ((5 − t) / 5)⁶.");
    var W = 640, H = 200, P = { l: 44, r: 14, t: 12, b: 30 }, svg = el("svg", { viewBox: "0 0 " + W + " " + H }, w);
    var X = function (t) { return P.l + (t / 5) * (W - P.l - P.r); }, Y = function (v) { return H - P.b - (v / 100) * (H - P.t - P.b); };
    var tax = function (t) { return t >= 5 ? 0 : 99 * Math.pow((5 - t) / 5, 6); };
    [0, 50, 100].forEach(function (v) { el("line", { x1: P.l, x2: W - P.r, y1: Y(v), y2: Y(v), stroke: "rgba(150,170,155,.18)" }, svg); var t = el("text", { x: P.l - 6, y: Y(v) + 4, "text-anchor": "end", "font-size": 11, fill: css("--muted") }, svg); t.textContent = v + "%"; });
    for (var s = 0; s <= 5; s++) { var t = el("text", { x: X(s), y: H - 10, "text-anchor": "middle", "font-size": 11, fill: css("--muted") }, svg); t.textContent = s + "s"; }
    var d = ""; for (var i = 0; i <= 100; i++) { var tt = (5 * i) / 100; d += (i ? "L" : "M") + X(tt).toFixed(1) + "," + Y(tax(tt)).toFixed(1); }
    el("path", { d: d, fill: "none", stroke: "#f87171", "stroke-width": 3 }, svg);
    var dot = el("circle", { r: 6, fill: "#f87171" }, svg);
    var row = document.createElement("div"); row.className = "wrow"; row.innerHTML = "<label>Seconds after launch</label><input type='range' min='0' max='500' value='100'><b style='min-width:150px;text-align:right'></b>"; w.appendChild(row);
    function upd() { var t = +row.children[1].value / 100, v = tax(t); dot.setAttribute("cx", X(t)); dot.setAttribute("cy", Y(v)); row.children[2].textContent = t.toFixed(2) + " s → " + (v >= 1 ? v.toFixed(1) : v.toFixed(3)) + " % tax"; }
    row.children[1].oninput = upd; upd();
  }

  var W = { curve: curve, fees: fees, modes: modes, timeline: timeline, snipe: snipe };
  $$(".widget[data-widget]").forEach(function (w) { var f = W[w.dataset.widget]; if (f) try { f(w); } catch (e) { w.textContent = ""; } });

  // live HYPE price for the curve's "≈ HYPE" (real, from the app's price API)
  fetch("/api/stocks").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    ((j && j.stocks) || []).forEach(function (s) { if (s.sym === "WHYPE" && s.priceUsd > 0) HYPE = s.priceUsd; });
    $$(".widget[data-widget=curve]").forEach(function (w) { if (w._upd) w._upd(); });
  }).catch(function () {});
})();
