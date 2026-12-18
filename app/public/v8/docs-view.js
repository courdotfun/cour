/* COUR docs INSIDE the v9 app (owner 12 Dec): /docs/<slug> renders as a v9 view — same header,
 * bottom nav, footer, Oink, theme toggle, fonts (var(--sans)/var(--mono)) and colours (v9 CSS
 * variables only). Components reuse v9 classes: .tk-card panels, .wl-tab chips, .wl-mini buttons.
 * Diagrams follow the v9 token chart: dashed grid, up #4ade80 / down #f87171, gradient wash, pulsing
 * dot, numbers in var(--mono). Content arrives server-rendered in __V8DATA__.docs (lib/docs/v2.ts).
 * Contract parameters (deployed set, read on mainnet): supply 1e9 · curve = 794,608,618.81 tokens (79.46 %) over
 * 27,060 ticks = price ×14.967 · start $4,000 when the pair has a USD price · fee 1–10 % split 80/20 · anti-snipe
 * (whole seconds, bps): t0 buys revert · 2595 · 461 · 40 · 0 from t4, 100 % to the treasury · LP locked forever in
 * the COUR hook. The curve is a concentrated position = a virtual constant-product: vT0 = c / (1 − 1/√r),
 * vTStop = vT0 − c (c = curve tokens, r = 14.967253415487). */
(function () {
  "use strict";
  var D0 = (window.__V8DATA__ || {}).docs; // set when the page was loaded on /docs/<slug>
  var UP = "#4ade80", DN = "#f87171", GRID = "rgba(255,255,255,.06)";
  var SUPPLY = 1e9, START = 4000, CURVE = 794608618.81, RATIO = 14.967253415487, VT0 = CURVE / (1 - 1 / Math.sqrt(RATIO)), VTSTOP = VT0 - CURVE, VS0 = (START / SUPPLY) * VT0, K = VS0 * VT0;
  var HYPE = 0;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmt$(v) { return v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(v >= 1e4 ? 1 : 2) + "K" : "$" + v.toFixed(v < 10 ? 2 : 0); }
  function sub(p) { if (!(p > 0)) return "0"; if (p >= 0.01) return p.toFixed(4); var z = Math.max(0, -Math.floor(Math.log10(p)) - 1), S = "₀₁₂₃₄₅₆₇₈₉"; return "0.0" + String(z).split("").map(function (c) { return S[+c]; }).join("") + Math.round(p * Math.pow(10, z + 4)); }

  // ── styles: only v9 variables; cartoon theme gets v9's thick ink borders + drop shadows ──
  var css = document.createElement("style");
  css.textContent = [
    "#docs .dv{display:grid;grid-template-columns:250px minmax(0,1fr) 220px;gap:22px;align-items:start}",
    "#docs .dv-side,#docs .dv-toc{position:sticky;top:84px;max-height:calc(100vh - 110px);overflow:auto}",
    "#docs .dv-side h6,#docs .dv-toc h6{margin:14px 0 6px;font:700 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    "#docs .dv-side h6:first-child,#docs .dv-toc h6:first-child{margin-top:0}",
    "#docs .dv-side a{display:block;padding:7px 10px;border-radius:12px;color:var(--muted);font:500 14px var(--sans);text-decoration:none}",
    "#docs .dv-side a:hover{color:var(--text);background:var(--surface-2)}",
    "#docs .dv-side a.on{color:var(--text);background:var(--surface-2);box-shadow:inset 3px 0 0 var(--lime)}",
    "#docs .dv-toc a{display:block;padding:4px 0 4px 10px;border-left:2px solid var(--border);color:var(--muted);font:500 13px var(--sans);text-decoration:none}",
    "#docs .dv-toc a.on{color:var(--text);border-left-color:var(--lime)}",
    "#docs .dv-main{min-width:0}",
    "#docs .dv-crumb{font:700 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--lime)}",
    "body.theme-light #docs .dv-crumb,body.theme-light #docs .dv-body a{color:var(--muted)}body.theme-light #docs .dv-body a{text-decoration:underline}",
    "#docs .dv-main h1{font:700 40px/1.1 var(--sans);letter-spacing:-.02em;margin:6px 0 8px;color:var(--text)}",
    "#docs .dv-lead{font:400 17px/1.55 var(--sans);color:var(--muted);margin:0 0 18px}",
    "#docs .dv-body{font:400 15.5px/1.7 var(--sans);color:var(--text)}",
    "#docs .dv-body h2{font:700 22px/1.25 var(--sans);letter-spacing:-.01em;margin:32px 0 10px;color:var(--text)}",
    "#docs .dv-body h3{font:600 17px var(--sans);margin:22px 0 8px}",
    "#docs .dv-body .anchor{display:none}",
    "#docs .dv-body p{margin:0 0 12px;color:var(--text);opacity:.92}",
    "#docs .dv-body ul,#docs .dv-body ol{margin:0 0 14px;padding-left:22px}#docs .dv-body li{margin:4px 0}",
    "#docs .dv-body a{color:var(--lime)}",
    "#docs .dv-body code{font:500 .86em var(--mono);background:var(--surface-2);border-radius:8px;padding:1px 6px;word-break:break-word}",
    "#docs .dv-body .code{position:relative;margin:14px 0}#docs .dv-body .code pre{margin:0;background:var(--surface-2);border:1px solid var(--border);border-radius:16px;padding:14px;overflow:auto;font:13px/1.55 var(--mono)}",
    "#docs .dv-body .code pre code{background:none;padding:0}#docs .copy-code{position:absolute;top:8px;right:8px}",
    "#docs .dv-body .tbl{overflow-x:auto;margin:14px 0;border:1px solid var(--border);border-radius:16px}",
    "#docs .dv-body table{width:100%;border-collapse:collapse;font-size:14px}#docs .dv-body th,#docs .dv-body td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--border);vertical-align:top}",
    "#docs .dv-body th{font:700 11px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);background:var(--surface-2)}#docs .dv-body tr:last-child td{border-bottom:0}",
    "#docs .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:18px 0 22px}",
    "#docs .metric{background:var(--surface-2);border:1px solid var(--border);border-radius:18px;padding:14px 16px}",
    "#docs .metric b{display:block;font:700 26px/1.1 var(--sans);letter-spacing:-.02em;color:var(--text)}#docs .metric span{display:block;margin-top:6px;font:500 13px var(--sans);color:var(--muted)}",
    "#docs .widget{margin:20px 0}#docs .widget h4{margin:0 0 2px;font:700 16px var(--sans)}#docs .widget .wsub{color:var(--muted);font:400 13px var(--sans);margin-bottom:10px}",
    "#docs .widget svg{display:block;width:100%;height:auto;overflow:visible}#docs .wrow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0}",
    "#docs .wrow label{font:500 13px var(--sans);color:var(--muted)}#docs .wrow input[type=range]{flex:1;min-width:160px;accent-color:var(--lime)}",
    "#docs .kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-top:10px}",
    "#docs .kv div{background:var(--surface-2);border-radius:14px;padding:10px 12px}#docs .kv b{display:block;font:700 18px var(--mono)}#docs .kv span{font:500 12px var(--sans);color:var(--muted)}",
    "#docs .dv-tools{display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap}",
    "#docs .dv-search{position:relative;flex:1;min-width:180px}",
    "#docs .dv-search input{width:100%;background:var(--surface-2);border:1px solid var(--border-strong);color:var(--text);border-radius:14px;padding:10px 12px;font:500 14px var(--sans);outline:none}",
    "body.theme-cartoon #docs .dv-search input{border:2.5px solid var(--ink);border-radius:16px;box-shadow:0 3px 0 var(--ink)}",
    "body.theme-cartoon #docs .dv-search input:focus{border-color:var(--lime);box-shadow:0 3px 0 var(--lime)}",
    "#docs .dv-res{position:absolute;top:calc(100% + 8px);left:0;right:0;z-index:30;display:none;max-height:60vh;overflow:auto}",
    "#docs .dv-res.on{display:block}#docs .dv-res a{display:block;padding:10px 12px;border-radius:12px;color:var(--text);text-decoration:none;font:600 14px var(--sans)}",
    "#docs .dv-res a small{display:block;color:var(--muted);font-weight:400}#docs .dv-res a:hover,#docs .dv-res a.hl{background:var(--surface-2)}",
    "#docs .dv-ai{position:relative}#docs .dv-ai-menu{position:absolute;right:0;top:calc(100% + 8px);z-index:30;display:none;min-width:220px}",
    "#docs .dv-ai-menu.on{display:block}#docs .dv-ai-menu button{display:block;width:100%;text-align:left;background:none;border:0;color:var(--text);padding:9px 10px;border-radius:10px;font:500 14px var(--sans);cursor:pointer}",
    "#docs .dv-ai-menu button:hover{background:var(--surface-2)}",
    "#docs .dv-pn{display:flex;gap:12px;margin-top:22px}#docs .dv-pn a{flex:1;text-decoration:none;color:var(--text);font:600 15px var(--sans)}#docs .dv-pn a small{display:block;color:var(--muted);font:500 12px var(--sans)}#docs .dv-pn a.nx{text-align:right}",
    "#docs .dv-menu,#docs .dv-tocm{display:none}",
    "#docs .dv-note{margin-top:18px;font:400 12.5px/1.5 var(--sans);color:var(--muted)}",
    "@media(max-width:1180px){#docs .dv{grid-template-columns:230px minmax(0,1fr)}#docs .dv-toc{display:none}#docs .dv-tocm{display:block}}",
    "@media(max-width:820px){#docs .dv{grid-template-columns:1fr}#docs .dv-menu{display:inline-flex}",
    " #docs .dv-side{position:fixed;top:0;left:0;bottom:0;z-index:200;width:84vw;max-width:330px;max-height:none;border-radius:0 24px 24px 0!important;transform:translateX(-105%);transition:transform .2s}",
    " #docs .dv-side.open{transform:none}#docs .dv-scrim{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:190;display:none}#docs .dv-scrim.on{display:block}",
    " #docs .dv-main h1{font-size:30px}#docs .dv-lead{font-size:16px}}",
    "#docs .dv-sk{height:14px;border-radius:8px;margin:10px 0;background:linear-gradient(90deg,var(--surface-2),var(--border-strong),var(--surface-2));background-size:200% 100%;animation:dvsk 1.1s linear infinite}@keyframes dvsk{to{background-position:-200% 0}}",
    "body[data-view=docs] .news-panel{display:none!important}@media(min-width:821px){body[data-view=docs] main{margin-right:0!important}}",
    "#docs .dv-tocm summary{cursor:pointer;font:600 14px var(--sans);list-style:none}#docs .dv-tocm a{display:block;padding:6px 0;color:var(--muted);text-decoration:none;font:500 14px var(--sans)}",
  ].join("\n");
  document.head.appendChild(css);

  // ── one router for the whole app: /docs/<slug> is a real path (no hash), every other view keeps
  //    v9's "#/view" hash on "/". Docs pages switch client-side from one prefetched JSON. ──
  var LEGACY = { "how-cour-works": "overview", "holder-rewards": "fee-modes", elysium: "getting-on-elysium", "robinhood-chain": "overview", keeper: "overview", integrating: "trade-via-contract" }; // copy-gate: allow (old URL slugs → redirects, not shown)
  var ALL = null, ALL_P = null, NAV = D0 ? D0.nav : null, INDEX = D0 ? D0.index : null, CUR = null, SEC = null;
  function slugOf(path) { var m = /^\/docs(?:\/([a-z0-9-]+))?\/?$/.exec(path || ""); if (!m) return null; var s = m[1] || "overview"; return LEGACY[s] || s; }
  function prefetch() {
    if (ALL_P) return ALL_P;
    ALL_P = fetch("/api/v8/docs").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (j) { ALL = j.pages; NAV = j.nav; } return ALL; }).catch(function () { ALL_P = null; return null; });
    return ALL_P;
  }
  function setPath(p) { if (location.pathname + location.search + location.hash !== p) history.replaceState(history.state, "", p); }
  // v9 writes "#/<view>" on every view change: keep docs URLs clean and leave /docs when another view opens
  function patchHashRouter() {
    var sh = window._setViewHash;
    if (!sh || sh.__docs) return;
    window._setViewHash = function (id) {
      var v = String(id).split("/")[0];
      if (v === "docs") { document.body.dataset.view = "docs"; if (CUR && /^\/docs/.test(location.pathname)) setPath("/docs/" + CUR.slug + location.hash); return; }
      if (v === "roadmap") { document.body.dataset.view = "roadmap"; return; } // goRoadmap owns the URL
      if (/^\/(docs|roadmap)/.test(location.pathname)) history.replaceState(null, "", "/");
      return sh.apply(this, arguments);
    };
    window._setViewHash.__docs = 1;
  }
  function ensureView() {
    if (SEC) return SEC;
    var main = document.querySelector("main"); if (!main) return null;
    var foot = document.getElementById("courFoot");
    SEC = document.createElement("section"); SEC.className = "view"; SEC.id = "docs";
    SEC.innerHTML =
      '<div class="dv-scrim" data-scrim></div><div class="dv">'
      + '<nav class="dv-side tk-card" aria-label="Docs" data-side></nav>'
      + '<div class="dv-main">'
      + '<div class="dv-tools"><button type="button" class="wl-mini dv-menu" data-menu aria-label="Docs menu">☰ Docs</button>'
      + '<div class="dv-search"><input type="search" placeholder="Search docs…" aria-label="Search docs" autocomplete="off" data-search><div class="dv-res tk-card" data-res></div></div>'
      + '<div class="dv-ai"><button type="button" class="wl-mini" data-ai>Copy for AI ▾</button><div class="dv-ai-menu tk-card" data-ai-menu>'
      + '<button type="button" data-copy="page">Copy this page (Markdown)</button><button type="button" data-copy="all">Copy all docs (Markdown)</button><button type="button" data-llms>Open /llms.txt</button></div></div></div>'
      + '<div data-page></div>'
      + '<p class="dv-note">Trading tokens is risky and you can lose what you put in. Stock tokens are not shares: price exposure only, no ownership, dividends or voting rights. Nothing here is financial advice.</p>'
      + "</div>"
      + '<aside class="dv-toc tk-card" data-tocbox></aside></div>';
    if (foot && foot.parentNode === main) main.insertBefore(SEC, foot); else main.appendChild(SEC);
    wire(SEC);
    return SEC;
  }
  function skeleton() {
    var host = $("[data-page]", SEC); if (!host) return;
    host.innerHTML = '<div class="tk-card"><div class="dv-sk" style="width:30%"></div><div class="dv-sk" style="height:34px;width:70%;margin:14px 0"></div><div class="dv-sk"></div><div class="dv-sk"></div><div class="dv-sk" style="width:80%"></div></div>';
  }
  function render(P) {
    CUR = P;
    var groups = ["For everyone", "For builders", "Legal"];
    $("[data-side]", SEC).innerHTML = groups.map(function (g) { return "<h6>" + g + "</h6>" + (NAV || []).filter(function (x) { return x.group === g; }).map(function (x) { return '<a href="/docs/' + x.slug + '"' + (x.slug === P.slug ? ' class="on" aria-current="page"' : "") + ">" + esc(x.title) + "</a>"; }).join("") + (g === "For everyone" ? '<a href="/roadmap">Roadmap</a>' : ""); }).join("");
    var toc = (P.toc || []).map(function (t) { return '<a href="#' + t.id + '" data-toc="' + t.id + '">' + esc(t.title) + "</a>"; }).join("");
    $("[data-tocbox]", SEC).innerHTML = (P.toc || []).length ? "<h6>On this page</h6>" + toc : "";
    $("[data-page]", SEC).innerHTML =
      '<div class="tk-card"><div class="dv-crumb">' + esc(P.group) + "</div><h1>" + esc(P.title) + '</h1><p class="dv-lead">' + esc(P.desc) + "</p>"
      + ((P.toc || []).length > 1 ? '<details class="dv-tocm tk-card" style="margin:0 0 16px;padding:12px 14px"><summary>On this page ▾</summary>' + toc + "</details>" : "")
      + '<div class="dv-body">' + P.html + "</div></div>"
      + '<div class="dv-pn">' + (P.prev ? '<a class="tk-card" href="/docs/' + P.prev.slug + '"><small>Previous</small>' + esc(P.prev.title) + "</a>" : "<span style='flex:1'></span>") + (P.next ? '<a class="tk-card nx" href="/docs/' + P.next.slug + '"><small>Next</small>' + esc(P.next.title) + "</a>" : "") + "</div>";
    $$(".copy-code", SEC).forEach(function (b) { b.className = "wl-mini copy-code"; b.onclick = function () { copy(b.parentNode.querySelector("code").textContent); }; });
    $$(".dv-toc a, .dv-tocm a", SEC).forEach(function (a) { a.onclick = function (e) { e.preventDefault(); var t = document.getElementById(a.getAttribute("href").slice(1)); if (t) window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 90, behavior: "smooth" }); var d = a.closest("details"); if (d) d.open = false; }; });
    $$(".widget[data-widget]", SEC).forEach(function (w) { w.classList.add("tk-card"); var f = W[w.dataset.widget]; if (f) try { f(w); } catch (e) { w.textContent = ""; } });
    document.title = P.title + " · COUR Docs";
    spy();
    $(".dv-side", SEC).classList.remove("open"); $("[data-scrim]", SEC).classList.remove("on");
  }
  /** open a docs page: instant from the prefetched JSON, skeleton in the content area otherwise */
  function go(slug, opts) {
    opts = opts || {};
    ensureView(); patchHashRouter();
    var show = function () {
      document.documentElement.classList.remove("docs-boot");
      if (!SEC.classList.contains("active") && window.showView) window.showView("docs");
      document.body.dataset.view = "docs";
    };
    var done = function (P) {
      if (!P) { location.href = "/docs/" + slug; return; } // offline / API down: real page load
      var url = "/docs/" + P.slug + (opts.hash ? "#" + opts.hash : "");
      render(P);
      if (opts.push && location.pathname + location.hash !== url) history.pushState({ docs: P.slug }, "", url);
      show(); setPath(url);
      if (opts.hash && document.getElementById(opts.hash)) setTimeout(function () { var t = document.getElementById(opts.hash); window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - 90 }); }, 30);
      else if (!opts.keepScroll) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    };
    if (ALL && ALL[slug]) return done(ALL[slug]);
    if (D0 && D0.slug === slug && !ALL) return done(D0);
    show(); skeleton();
    prefetch().then(function (a) { done(a && a[slug]); });
  }
  window.courDocsGo = go;
  // every /docs link in the app (footer, sidebar, content, prev/next, search) navigates client-side
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest("a[href]"); if (!a || a.target === "_blank") return;
    var u; try { u = new URL(a.getAttribute("href"), location.href); } catch (x) { return; }
    if (u.origin !== location.origin) return;
    if (isRoadmap(u.pathname)) { e.preventDefault(); e.stopPropagation(); goRoadmap({ push: true }); return; }
    var s = slugOf(u.pathname); if (!s) return;
    e.preventDefault(); e.stopPropagation();
    go(s, { push: true, hash: u.hash ? u.hash.slice(1) : "" });
  }, true);
  // prefetch as soon as the user points at any docs link (or right away on a docs page)
  document.addEventListener("pointerover", function (e) { var a = e.target.closest && e.target.closest('a[href^="/docs"]'); if (a) prefetch(); }, { passive: true });
  window.addEventListener("popstate", function () {
    var s = slugOf(location.pathname);
    if (isRoadmap(location.pathname)) goRoadmap({});
    else if (s) go(s, { keepScroll: false });
    else if (((SEC && SEC.classList.contains("active")) || (RSEC && RSEC.classList.contains("active"))) && window.showView) window.showView("home");
  });
  var spyHeads = [];
  function spy() {
    if (!SEC) return;
    spyHeads = $$(".dv-body h2[id]", SEC);
    var links = $$(".dv-toc a[data-toc]", SEC), cur = spyHeads.length ? spyHeads[0].id : null;
    spyHeads.forEach(function (h) { if (h.getBoundingClientRect().top < 140) cur = h.id; });
    links.forEach(function (a) { a.classList.toggle("on", a.dataset.toc === cur); });
  }
  window.addEventListener("scroll", function () { if (SEC && SEC.classList.contains("active")) spy(); }, { passive: true });

  function toast(t) { if (window.okTx && window.okTx.ok) window.okTx.ok(t, ""); }
  function copy(text) { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast("Copied"); }, function () { var ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); toast("Copied"); } catch (e) {} ta.remove(); }); }

  function wire(sec) {
    var side = $(".dv-side", sec), scrim = $("[data-scrim]", sec);
    var drawer = function (on) { side.classList.toggle("open", on); scrim.classList.toggle("on", on); };
    $("[data-menu]", sec).onclick = function () { drawer(!side.classList.contains("open")); };
    scrim.onclick = function () { drawer(false); };
    var si = $("[data-search]", sec), sr = $("[data-res]", sec), hl = -1;
    var find = function (q) {
      q = q.trim().toLowerCase(); if (q.length < 2) return [];
      var out = [], idx = INDEX || [];
      if (!idx.length && ALL) idx = Object.keys(ALL).map(function (k) { var p = ALL[k]; return { s: k, t: p.title, d: p.desc, h: (p.toc || []).map(function (t) { return [t.id, t.title]; }), x: String(p.md || "") }; });
      idx.forEach(function (p) { var sc = 0, at = null; if (p.t.toLowerCase().indexOf(q) >= 0) sc += 10; if (p.d.toLowerCase().indexOf(q) >= 0) sc += 4; p.h.forEach(function (h) { if (h[1].toLowerCase().indexOf(q) >= 0) { sc += 6; at = at || h; } }); var i = p.x.toLowerCase().indexOf(q); if (i >= 0) sc += 2; if (sc) out.push({ p: p, sc: sc, at: at, snip: i >= 0 ? p.x.slice(Math.max(0, i - 50), i + 90) : p.d }); });
      return out.sort(function (a, b) { return b.sc - a.sc; }).slice(0, 8);
    };
    si.oninput = function () {
      prefetch();
      var rs = find(si.value); hl = -1; sr.innerHTML = "";
      if (!rs.length) { sr.classList.toggle("on", si.value.trim().length >= 2); if (si.value.trim().length >= 2) sr.innerHTML = "<a><small>No results</small></a>"; return; }
      rs.forEach(function (r) { var a = document.createElement("a"); a.href = "/docs/" + r.p.s + (r.at ? "#" + r.at[0] : ""); a.textContent = r.p.t + (r.at ? " › " + r.at[1] : ""); var s = document.createElement("small"); s.textContent = "…" + r.snip + "…"; a.appendChild(s); sr.appendChild(a); });
      sr.classList.add("on");
    };
    si.onkeydown = function (e) { var as = $$("a", sr); if (!as.length) return; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hl = (hl + (e.key === "ArrowDown" ? 1 : -1) + as.length) % as.length; as.forEach(function (a, i) { a.classList.toggle("hl", i === hl); }); } if (e.key === "Enter") { var t = as[Math.max(0, hl)]; if (t) t.click(); sr.classList.remove("on"); si.blur(); } if (e.key === "Escape") sr.classList.remove("on"); };
    sr.addEventListener("click", function () { sr.classList.remove("on"); si.value = ""; });
    document.addEventListener("click", function (e) { if (!e.target.closest(".dv-search")) sr.classList.remove("on"); if (!e.target.closest(".dv-ai")) $("[data-ai-menu]", sec).classList.remove("on"); });
    $("[data-ai]", sec).onclick = function (e) { e.stopPropagation(); $("[data-ai-menu]", sec).classList.toggle("on"); };
    $$("[data-copy]", sec).forEach(function (b) { b.onclick = function () { $("[data-ai-menu]", sec).classList.remove("on"); if (b.dataset.copy === "page") return copy(CUR ? CUR.md : ""); fetch("/llms.txt").then(function (r) { return r.text(); }).then(copy); }; });
    $("[data-llms]", sec).onclick = function () { window.open("/llms.txt", "_blank", "noopener"); };
  }

  // ── v9-style charts ───────────────────────────────────────────────
  var NS = "http://www.w3.org/2000/svg";
  function el(tag, a, p) { var e = document.createElementNS(NS, tag); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function cssv(v) { return getComputedStyle(document.body).getPropertyValue(v).trim(); }
  function axisText(svg, x, y, txt, anchor) { var t = el("text", { x: x, y: y, "text-anchor": anchor || "end", "font-size": 10.5, fill: cssv("--muted"), style: "font-family:var(--mono)" }, svg); t.textContent = txt; return t; }
  function grid(svg, x1, x2, y) { el("line", { x1: x1, x2: x2, y1: y, y2: y, stroke: GRID, "stroke-dasharray": "2 5" }, svg); }
  function pulse(svg, color) { // v9 live dot: two expanding rings + core
    var g = el("g", {}, svg);
    [0, 0.8].forEach(function (b) { var c = el("circle", { r: 4, fill: "none", stroke: color, "stroke-width": 2 }, g); el("animate", { attributeName: "r", values: "4;17", dur: "1.6s", begin: b + "s", repeatCount: "indefinite" }, c); el("animate", { attributeName: "opacity", values: ".75;0", dur: "1.6s", begin: b + "s", repeatCount: "indefinite" }, c); });
    var core = el("circle", { r: 4.5, fill: color }, g); el("animate", { attributeName: "r", values: "4.5;6;4.5", dur: "1.6s", repeatCount: "indefinite" }, core);
    return g;
  }
  function head(w, t, s) { w.innerHTML = "<h4></h4><div class='wsub'></div>"; w.firstChild.textContent = t; w.children[1].textContent = s; }
  function kvs(host, rows) { host.innerHTML = ""; rows.forEach(function (a) { var x = document.createElement("div"); x.innerHTML = "<b></b><span></span>"; x.firstChild.textContent = a[0]; x.lastChild.textContent = a[1]; host.appendChild(x); }); }

  function curve(w) {
    head(w, "Bonding curve — every COUR token", "Drag to move along the curve. Shown for a pair with a USD price (start $4,000), in USD at the pair's launch price. Every curve has the same shape: ≈ 15× from launch to graduation.");
    var Wd = Math.max(300, Math.min(760, w.clientWidth - 36 || 640)), H = Wd < 480 ? 220 : 250, P = { l: 52, r: 12, t: 16, b: 28 }, maxS = VT0 - VTSTOP;
    var svg = el("svg", { viewBox: "0 0 " + Wd + " " + H, role: "img", "aria-label": "Bonding curve" }, w);
    var X = function (s) { return P.l + (s / maxS) * (Wd - P.l - P.r); };
    var mc = function (s) { var vT = VT0 - s; return (K / vT / vT) * SUPPLY; };
    var Y = function (v) { return H - P.b - (v / 64000) * (H - P.t - P.b); };
    [0, 15000, 30000, 45000, 60000].forEach(function (v) { grid(svg, P.l, Wd - P.r, Y(v)); axisText(svg, P.l - 8, Y(v) + 4, fmt$(v)); });
    (Wd < 480 ? [0, 40, 79.46] : [0, 20, 40, 60, 79.46]).forEach(function (pc) { axisText(svg, X(SUPPLY * pc / 100), H - 8, pc + "%", "middle"); });
    var gid = "dg" + Math.floor(Math.random() * 1e6), defs = el("defs", {}, svg), lg = el("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: "0", "stop-color": UP, "stop-opacity": ".30" }, lg); el("stop", { offset: "1", "stop-color": UP, "stop-opacity": ".02" }, lg);
    var d = "", pts = []; for (var i = 0; i <= 120; i++) { var s = (maxS * i) / 120; pts.push([X(s), Y(mc(s))]); }
    d = "M" + pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" L");
    el("path", { d: d + " L" + X(maxS) + "," + Y(0) + " L" + X(0) + "," + Y(0) + "Z", fill: "url(#" + gid + ")" }, svg);
    el("path", { d: d, fill: "none", stroke: UP, "stroke-width": 2.4, "stroke-linecap": "round" }, svg);
    el("line", { x1: X(maxS), x2: X(maxS), y1: P.t, y2: H - P.b, stroke: cssv("--muted"), "stroke-dasharray": "4 5" }, svg);
    axisText(svg, X(maxS) - 6, P.t + 10, "Graduation · ≈ " + fmt$(START * RATIO), "end");
    var guide = el("line", { stroke: UP, "stroke-opacity": ".5", "stroke-dasharray": "3 4" }, svg), dot = pulse(svg, UP);
    var tag = el("g", {}, svg), tr = el("rect", { rx: 4, height: 18, fill: UP }, tag), tt = el("text", { "font-size": 11, fill: "#06100a", style: "font-family:var(--mono);font-weight:700" }, tag);
    var row = document.createElement("div"); row.className = "wrow"; row.innerHTML = "<label>Supply sold</label><input type='range' min='0' max='1000' value='300' aria-label='Supply sold'>"; w.appendChild(row);
    var kv = document.createElement("div"); kv.className = "kv"; w.appendChild(kv);
    function upd() {
      var s = maxS * (+row.lastChild.value / 1000), vT = VT0 - s, vS = K / vT, m = (vS / vT) * SUPPLY, paid = vS - VS0, x = X(s), y = Y(m);
      dot.setAttribute("transform", "translate(" + x + "," + y + ")"); guide.setAttribute("x1", x); guide.setAttribute("x2", x); guide.setAttribute("y1", y); guide.setAttribute("y2", H - P.b);
      tt.textContent = fmt$(m); var tw = tt.textContent.length * 7 + 10; tr.setAttribute("width", tw); tr.setAttribute("x", Math.min(Wd - P.r - tw, x + 10)); tr.setAttribute("y", y - 24); tt.setAttribute("x", Math.min(Wd - P.r - tw, x + 10) + 5); tt.setAttribute("y", y - 11);
      kvs(kv, [[((s / SUPPLY) * 100).toFixed(1) + "%", "of supply sold"], [fmt$(m), "market cap"], ["$" + sub(m / SUPPLY), "price per token"], [fmt$(paid) + (HYPE ? " ≈ " + (paid / HYPE).toFixed(0) + " HYPE" : ""), "pair value in the curve (before fees)"]]);
    }
    row.lastChild.oninput = upd; upd(); w._upd = upd;
  }

  function fees(w) {
    head(w, "Fee calculator", "Pick a creator fee and a trade size. The same rule before and after graduation: the COUR hook takes the fee on every swap in the token's Uniswap v4 pool.");
    var st = { fee: 3, amt: 100, grad: false };
    var chips = document.createElement("div"); chips.className = "wrow"; w.appendChild(chips);
    for (var f = 1; f <= 10; f++) (function (f) { var c = document.createElement("button"); c.type = "button"; c.className = "wl-tab"; c.textContent = f + "%"; c.onclick = function () { st.fee = f; draw(); }; chips.appendChild(c); })(f);
    var r2 = document.createElement("div"); r2.className = "wrow";
    r2.innerHTML = "<label>Trade size $</label><span class='dv-search' style='flex:0 0 120px;min-width:0'><input type='text' inputmode='decimal' value='100' aria-label='Trade size'></span><span style='flex:1'></span><button type='button' class='wl-tab' data-ph='0'>Before graduation</button><button type='button' class='wl-tab' data-ph='1'>After graduation</button>";
    w.appendChild(r2);
    r2.querySelector("input").oninput = function () { st.amt = Math.max(0, +String(this.value).replace(",", ".") || 0); draw(); };
    $$("[data-ph]", r2).forEach(function (b) { b.onclick = function () { st.grad = b.dataset.ph === "1"; draw(); }; });
    var Wd = Math.max(300, Math.min(760, w.clientWidth - 36 || 640)), H = 70, svg = el("svg", { viewBox: "0 0 " + Wd + " " + H }, w);
    var kv = document.createElement("div"); kv.className = "kv"; w.appendChild(kv);
    var note = document.createElement("div"); note.className = "wsub"; note.style.marginTop = "10px"; w.appendChild(note);
    function draw() {
      $$(".wl-tab", chips).forEach(function (c, i) { c.classList.toggle("on", i + 1 === st.fee); });
      $$("[data-ph]", r2).forEach(function (b) { b.classList.toggle("on", (b.dataset.ph === "1") === st.grad); });
      var fee = st.amt * st.fee / 100, cr = fee * 0.8, pr = fee - cr;
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      // the fee, to scale: 80 % creator side · 20 % protocol
      var x0 = 0, x1 = Wd * 0.8;
      el("rect", { x: x0, y: 18, width: x1 - 2, height: 22, rx: 6, fill: UP, "fill-opacity": ".85" }, svg);
      el("rect", { x: x1, y: 18, width: Wd - x1, height: 22, rx: 6, fill: cssv("--muted"), "fill-opacity": ".55" }, svg);
      axisText(svg, 6, 12, "creator side 80 %  ·  $" + cr.toFixed(2), "start"); axisText(svg, Wd - 4, 12, "protocol 20 %  ·  $" + pr.toFixed(2), "end");
      axisText(svg, 6, 60, "of a $" + fee.toFixed(2) + " fee (" + st.fee + "% of $" + st.amt.toFixed(2) + ")", "start");
      kvs(kv, [["$" + fee.toFixed(2), "total fee (" + st.fee + "%)"], ["$" + cr.toFixed(2), "creator side · 80 %"], ["$" + pr.toFixed(2), "COUR protocol · 20 %"], ["$" + (st.amt - fee).toFixed(2), "goes into the trade"]]);
      note.textContent = st.grad ? "After graduation the curve is sold out and trades run against the locked LP in the same pool. The COUR hook still takes the fee (buy: from the amount in · sell: from the amount out). The pool's own LP fee is 0." : "Before graduation trades run against the curve, a position held by the COUR hook in the token's pool. The hook takes the fee from the amount you pay (buy) or receive (sell). Right after launch an anti-snipe tax is added on buys; it goes 100 % to the COUR treasury and is not part of this split.";
    }
    draw();
  }

  function modes(w) {
    head(w, "Where the fee goes — 4 fee modes", "Every fee lands in the FeeVault: 20 % is the protocol's, the creator picks at launch where the other 80 % goes.");
    var M = [["Creator", "Fee recipient", "The fee recipient claims it (FeeVault.claim)."], ["Holders", "All holders", "Shared by every eligible holder, pro rata; each claims (claimHolder)."], ["Buyback", "Buyback → recipient", "A buyback budget. Buybacks are not automatic: the fee recipient triggers each one (executeBuyback), within on-chain limits; bought tokens go to the fee recipient."], ["Buyback & burn", "Buyback → burned", "Same buyback, triggered by the fee recipient; bought tokens are burned (sent to 0x…dEaD, verifiable on the explorer)."]];
    var cur = 0, row = document.createElement("div"); row.className = "wrow"; w.appendChild(row);
    M.forEach(function (m, i) { var c = document.createElement("button"); c.type = "button"; c.className = "wl-tab"; c.textContent = m[0]; c.onclick = function () { cur = i; draw(); }; row.appendChild(c); });
    var Wd = 640, H = 190, svg = el("svg", { viewBox: "0 0 " + Wd + " " + H, role: "img", "aria-label": "Fee flow" }, w);
    var txt = document.createElement("div"); txt.className = "wsub"; txt.style.marginTop = "6px"; w.appendChild(txt);
    function box(x, y, bw, bh, label, strong) {
      el("rect", { x: x, y: y, width: bw, height: bh, rx: 14, fill: cssv("--surface-2"), stroke: strong ? UP : cssv("--border-strong") || "rgba(255,255,255,.18)", "stroke-width": strong ? 2 : 1 }, svg);
      var t = el("text", { x: x + bw / 2, y: y + bh / 2 + 5, "text-anchor": "middle", "font-size": 13.5, "font-weight": 600, fill: cssv("--text"), style: "font-family:var(--sans)" }, svg); t.textContent = label;
    }
    function flow(x1, y1, x2, y2, label) {
      var p = el("path", { d: "M" + x1 + "," + y1 + " C" + (x1 + 50) + "," + y1 + " " + (x2 - 50) + "," + y2 + " " + x2 + "," + y2, stroke: UP, "stroke-width": 2, fill: "none", "stroke-dasharray": "6 6" }, svg);
      el("animate", { attributeName: "stroke-dashoffset", values: "24;0", dur: "1s", repeatCount: "indefinite" }, p);
      if (label) axisText(svg, (x1 + x2) / 2, (y1 + y2) / 2 - 8, label, "middle");
    }
    function draw() {
      $$(".wl-tab", row).forEach(function (c, i) { c.classList.toggle("on", i === cur); });
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      var narrow = (w.clientWidth || 640) < 560;
      if (narrow) { // stacked: fee → vault → (protocol | creator side)
        svg.setAttribute("viewBox", "0 0 320 300");
        box(90, 6, 140, 42, "Trade fee"); flow(160, 48, 160, 92, ""); box(90, 92, 140, 42, "FeeVault", true);
        flow(130, 134, 70, 200, "20 %"); flow(190, 134, 250, 200, "80 %");
        box(4, 200, 148, 54, "COUR protocol"); box(168, 200, 148, 54, M[cur][1], true);
      } else {
        svg.setAttribute("viewBox", "0 0 640 190");
        box(6, 74, 120, 42, "Trade fee"); flow(126, 95, 196, 95, ""); box(196, 74, 120, 42, "FeeVault", true);
        flow(316, 88, 420, 38, "20 %"); box(420, 16, 214, 42, "COUR protocol treasury");
        flow(316, 102, 420, 152, "80 %"); box(420, 131, 214, 42, M[cur][1], true);
      }
      txt.textContent = M[cur][2];
    }
    draw();
  }

  function timeline(w) {
    head(w, "Life of a token", "From launch to a permanent Uniswap v4 pool.");
    var S = [["Launch", "token + its Uniswap v4 pool · launch fee 0"], ["Anti-snipe", "buys blocked in the first second, tax fades to 0 by 4s"], ["Bonding curve", "≈ 15× market cap from launch to graduation"], ["Graduation", "79.46 % of supply sold"], ["Same pool, full range", "locked LP added · COUR hook fee"], ["LP locked forever", "in the COUR hook · no withdrawal path"]];
    var g = document.createElement("div"); g.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px";
    S.forEach(function (s, i) {
      var d = document.createElement("div"); d.style.cssText = "position:relative;background:var(--surface-2);border-radius:16px;padding:12px 12px 12px 44px";
      d.innerHTML = "<span style='position:absolute;left:12px;top:12px;width:22px;height:22px;border-radius:50%;background:" + (i === 3 ? UP : "var(--lime)") + ";color:var(--bg);font:700 12px/22px var(--mono);text-align:center'></span><b style='display:block;font:600 14px var(--sans)'></b><span style='font:400 12.5px var(--sans);color:var(--muted)'></span>";
      d.children[0].textContent = String(i + 1); d.children[1].textContent = s[0]; d.children[2].textContent = s[1]; g.appendChild(d);
    });
    w.appendChild(g);
  }

  function snipe(w) {
    head(w, "Anti-snipe tax", "On buys, by whole seconds since launch (contract values). 100 % of it goes to the COUR treasury.");
    var R = [[0, 100, "blocked"], [1, 25.95, "25.95 %"], [2, 4.61, "4.61 %"], [3, 0.4, "0.40 %"], [4, 0, "0"]];
    var Wd = Math.max(300, Math.min(760, w.clientWidth - 36 || 640)), H = 200, P = { l: 46, r: 14, t: 18, b: 26 }, svg = el("svg", { viewBox: "0 0 " + Wd + " " + H, role: "img", "aria-label": "Anti-snipe tax by second" }, w);
    var bw = (Wd - P.l - P.r) / R.length, Y = function (v) { return H - P.b - (v / 100) * (H - P.t - P.b); };
    [0, 25, 50, 75, 100].forEach(function (v) { grid(svg, P.l, Wd - P.r, Y(v)); axisText(svg, P.l - 8, Y(v) + 4, v + "%"); });
    R.forEach(function (r, i) {
      var x = P.l + i * bw + 6, h = Math.max(1.5, Y(0) - Y(r[1]));
      el("rect", { x: x, y: Y(0) - h, width: bw - 12, height: h, rx: 6, fill: DN, "fill-opacity": i === 0 ? ".35" : ".85" }, svg);
      axisText(svg, x + (bw - 12) / 2, Y(0) - h - 5, r[2], "middle");
      axisText(svg, x + (bw - 12) / 2, H - 6, i === 4 ? "4 s +" : "t=" + r[0], "middle");
    });
  }



  // ── /roadmap: the public 2027 roadmap (app/config/roadmap.ts → __V8DATA__.roadmap), same shell ──
  var RMD = (window.__V8DATA__ || {}).roadmap, RMB = !!(window.__V8DATA__ || {}).rmBoot, RSEC = null;
  function isRoadmap(p) { return /^\/roadmap\/?$/.test(p || ""); }
  var rcss = document.createElement("style");
  rcss.textContent = [
    "body[data-view=roadmap] .news-panel{display:none!important}@media(min-width:821px){body[data-view=roadmap] main{margin-right:0!important}}",
    "#roadmap .rm{max-width:1240px;margin:0 auto;display:flex;flex-direction:column;gap:14px}",
    "#roadmap .rm-hero{position:relative;overflow:hidden;padding:30px 30px 26px}",
    "#roadmap .rm-hero:after{content:'';position:absolute;right:-60px;top:-80px;width:300px;height:300px;border-radius:50%;background:radial-gradient(circle,rgba(74,222,128,.16),transparent 65%);pointer-events:none}",
    "#roadmap .rm-crumb{font:700 11px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--lime)}",
    "body.theme-light #roadmap .rm-crumb{color:var(--muted)}",
    "#roadmap h1{font:700 44px/1.08 var(--sans);letter-spacing:-.025em;margin:8px 0 10px;color:var(--text)}",
    "#roadmap .rm-lead{font:400 17px/1.55 var(--sans);color:var(--muted);margin:0;max-width:720px}",
    "#roadmap .rm-legend{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;align-items:center;font:500 12.5px var(--sans);color:var(--muted)}",
    "#roadmap .rm-h{font:700 22px/1.25 var(--sans);letter-spacing:-.01em;margin:22px 0 2px;color:var(--text)}",
    "#roadmap .rm-sub{font:400 14.5px/1.5 var(--sans);color:var(--muted);margin:0 0 4px}",
    // status badges (one source: config status)
    "#roadmap .rm-b{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;padding:3px 9px;border-radius:999px;font:700 11px/1.4 var(--mono);letter-spacing:.04em;border:1px solid var(--border-strong);color:var(--muted);background:var(--surface-2)}",
    "#roadmap .rm-b:before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.9}",
    "#roadmap .rm-b.live{color:#4ade80;border-color:rgba(74,222,128,.45);background:rgba(74,222,128,.10)}",
    "#roadmap .rm-b.progress{color:#fbbf24;border-color:rgba(251,191,36,.45);background:rgba(251,191,36,.10)}",
    "body.theme-light #roadmap .rm-b.live{color:#15803d;border-color:rgba(21,128,61,.45);background:rgba(21,128,61,.08)}",
    "body.theme-light #roadmap .rm-b.progress{color:#b45309;border-color:rgba(180,83,9,.45);background:rgba(180,83,9,.08)}",
    "#roadmap .rm-ad{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font:800 11px/1.4 var(--mono);letter-spacing:.04em;color:#06100a;background:var(--lime);white-space:nowrap}",
    "body.theme-light #roadmap .rm-ad{background:#14532d;color:#ecfdf3}",
    // timeline: rail with decision gates + 4 quarter cards
    "#roadmap .rm-rail{position:relative;height:58px;margin:6px 0 0}",
    "#roadmap .rm-rail:before{content:'';position:absolute;left:0;right:0;bottom:8px;border-top:2px dashed var(--border-strong)}",
    "#roadmap .rm-gate{position:absolute;bottom:0;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;width:200px;text-align:center;font:500 12px/1.3 var(--sans);color:var(--muted)}",
    "#roadmap .rm-dia{width:14px;height:14px;transform:rotate(45deg);border:2px solid var(--lime);background:var(--bg,#0a0d0b);border-radius:3px}",
    "body.theme-light #roadmap .rm-dia{border-color:#15803d;background:#fff}",
    "#roadmap .rm-tl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}",
    "#roadmap .rm-q{display:flex;flex-direction:column;gap:10px;padding:18px}",
    "#roadmap .rm-qh{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}",
    "#roadmap .rm-qh b{display:block;font:700 19px/1.2 var(--sans);color:var(--text)}#roadmap .rm-qh small{display:block;font:500 12.5px var(--mono);color:var(--muted);margin-top:3px}",
    "#roadmap .rm-qf{font:600 14px/1.4 var(--sans);color:var(--text);padding-top:10px;border-top:1px solid var(--border)}",
    "#roadmap .rm-ql{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}",
    "#roadmap .rm-ql li{display:flex;justify-content:space-between;align-items:center;gap:8px;font:500 13.5px/1.35 var(--sans);color:var(--text)}",
    "#roadmap .rm-b,#roadmap .rm-ad{flex-shrink:0}#roadmap .rm-ql li span{min-width:0}#roadmap .rm-ql li i{font-style:normal;color:var(--muted);font:600 11px var(--mono);margin-right:6px}",
    "#roadmap .rm-goal{margin-top:auto;padding-top:10px;border-top:1px solid var(--border);font:400 12.5px/1.45 var(--sans);color:var(--muted)}#roadmap .rm-goal b{color:var(--text);font-weight:600}",
    "#roadmap .rm-gm{display:none}",
    // month cards (accordion)
    "#roadmap .rm-mq{display:flex;align-items:center;gap:10px;margin:14px 0 8px;font:700 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    "#roadmap .rm-mq:after{content:'';flex:1;border-top:1px solid var(--border)}",
    "#roadmap .rm-ms{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}",
    "#roadmap details.rm-m{padding:0;align-self:start}",
    "#roadmap .rm-m summary{list-style:none;cursor:pointer;display:flex;align-items:flex-start;gap:10px;padding:16px 16px 12px}",
    "#roadmap .rm-m summary::-webkit-details-marker{display:none}",
    "#roadmap .rm-m summary .rm-st{flex:1;min-width:0}",
    "#roadmap .rm-m summary small{display:block;font:700 11px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}",
    "#roadmap .rm-m summary b{display:block;font:700 16px/1.3 var(--sans);color:var(--text);margin-top:3px}",
    "#roadmap .rm-m .rm-tags{display:flex;flex-direction:column;align-items:flex-end;gap:6px}",
    "#roadmap .rm-m .rm-chev{transition:transform .15s;color:var(--muted);font-size:12px;margin-top:2px}#roadmap .rm-m[open] .rm-chev{transform:rotate(180deg)}",
    "#roadmap .rm-m p{margin:0;padding:0 16px 16px;font:400 14.5px/1.6 var(--sans);color:var(--text);opacity:.9}",
    // multi-chain + transparency
    "#roadmap .rm-ch{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}",
    "#roadmap .rm-c{display:flex;flex-direction:column;gap:8px;padding:16px}#roadmap .rm-c b{font:700 16px var(--sans);color:var(--text)}",
    "#roadmap .rm-c p,#roadmap .rm-r p{margin:0;font:400 13.5px/1.55 var(--sans);color:var(--muted)}",
    "#roadmap .rm-rp{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}",
    "#roadmap .rm-r{display:flex;flex-direction:column;gap:6px;padding:16px}#roadmap .rm-r b{font:700 16px var(--sans);color:var(--text)}",
    "#roadmap .rm-r .rm-when{font:600 12.5px var(--mono);color:var(--text)}#roadmap .rm-r .rm-where{font:500 12.5px var(--sans);color:var(--muted)}",
    "#roadmap .rm-note{font:400 14px/1.55 var(--sans);color:var(--muted);margin:2px 0 0}",
    "#roadmap .rm-disc{display:flex;gap:12px;align-items:flex-start;padding:16px 18px;font:500 14.5px/1.55 var(--sans);color:var(--text);border-color:rgba(251,191,36,.45)!important}",
    "#roadmap .rm-disc:before{content:'!';flex:0 0 22px;height:22px;border-radius:50%;background:#fbbf24;color:#1a1300;font:800 13px/22px var(--mono);text-align:center}",
    "#roadmap .rm-links{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}",
    "@media(max-width:1180px){#roadmap .rm-tl,#roadmap .rm-ch{grid-template-columns:repeat(2,minmax(0,1fr))}#roadmap .rm-rail{display:none}#roadmap .rm-ms{grid-template-columns:repeat(2,minmax(0,1fr))}",
    " #roadmap .rm-q .rm-gm{display:flex}}",
    "#roadmap .rm-gm{align-items:center;gap:8px;font:500 12px/1.35 var(--sans);color:var(--muted);padding-top:10px;border-top:1px dashed var(--border-strong)}#roadmap .rm-gm .rm-dia{flex:0 0 12px;width:12px;height:12px}",
    "@media(max-width:820px){#roadmap .rm-hero{padding:22px 18px 20px}#roadmap h1{font-size:32px}#roadmap .rm-lead{font-size:15.5px}",
    " #roadmap .rm-tl,#roadmap .rm-ms,#roadmap .rm-ch,#roadmap .rm-rp{grid-template-columns:minmax(0,1fr)}#roadmap .rm-h{font-size:20px;margin-top:16px}}",
  ].join("\n");
  document.head.appendChild(rcss);
  var RML = { live: "Live", progress: "In progress", planned: "Planned" };
  function badge(st) { return '<span class="rm-b ' + esc(st) + '">' + esc(RML[st] || st) + "</span>"; }
  function renderRoadmap() {
    var R = RMD; if (!R || !RSEC) return;
    var Q = R.quarters || [], wide = !window.matchMedia || window.matchMedia("(min-width: 821px)").matches;
    var gates = Q.map(function (q, i) { return q.gate ? '<div class="rm-gate" style="left:' + (((i + 1) * 100) / Q.length) + '%"><span>' + esc(q.gate) + '</span><i class="rm-dia"></i></div>' : ""; }).join("");
    var cards = Q.map(function (q) {
      return '<article class="tk-card rm-q"><div class="rm-qh"><div><b>' + esc(q.q) + "</b><small>" + esc(q.months) + '</small></div><span class="rm-ad" title="Airdrop season">Airdrop S' + q.airdrop + "</span></div>"
        + '<div class="rm-qf">' + esc(q.focus) + '</div><ul class="rm-ql">'
        + q.items.map(function (it) { return "<li><span><i>M" + it.month + "</i>" + esc(it.title) + "</span>" + badge(it.status) + "</li>"; }).join("")
        + '</ul><div class="rm-goal"><b>Goal:</b> ' + esc(q.goal) + "</div>"
        + (q.gate ? '<div class="rm-gm"><i class="rm-dia"></i><span>Gate before next quarter: ' + esc(q.gate) + "</span></div>" : "") + "</article>";
    }).join("");
    var months = Q.map(function (q) {
      return '<div class="rm-mq">' + esc(q.q) + " · " + esc(q.months) + '</div><div class="rm-ms">' + q.items.map(function (it) {
        return '<details class="tk-card rm-m" id="month-' + it.month + '"' + (wide ? " open" : "") + '><summary><div class="rm-st"><small>Month ' + it.month + "</small><b>" + esc(it.title) + '</b></div><div class="rm-tags">' + badge(it.status) + (it.airdrop ? '<span class="rm-ad">Airdrop S' + it.airdrop + "</span>" : "") + '</div><span class="rm-chev" aria-hidden="true">▾</span></summary><p>' + esc(it.text) + "</p></details>";
      }).join("") + "</div>";
    }).join("");
    var chains = (R.chains || []).map(function (c) { return '<div class="tk-card rm-c"><b>' + esc(c.name) + "</b><div>" + '<span class="rm-b ' + esc(c.tone) + '">' + esc(c.status) + "</span></div><p>" + esc(c.note) + "</p></div>"; }).join("");
    var reps = (R.reports || []).map(function (r) { return '<div class="tk-card rm-r"><b>' + esc(r.period) + '</b><span class="rm-when">' + esc(r.when) + '</span><span class="rm-where">' + esc(r.where) + "</span><p>" + esc(r.text) + "</p></div>"; }).join("");
    RSEC.innerHTML = '<div class="rm">'
      + '<div class="tk-card rm-hero"><div class="rm-crumb">Roadmap · updated ' + esc(R.updated) + "</div><h1>" + esc(R.title) + '</h1><p class="rm-lead">' + esc(R.lead) + "</p>"
      + '<div class="rm-legend">Status: ' + badge("live") + badge("progress") + badge("planned") + '<span style="margin-left:6px">Airdrop seasons:</span><span class="rm-ad">S1–S4</span></div></div>'
      + '<h2 class="rm-h" id="timeline">Timeline</h2><p class="rm-sub">Four quarters, one airdrop season each. Each quarter starts only when the previous one meets its gate.</p>'
      + '<div class="rm-rail" aria-hidden="true">' + gates + "</div>"
      + '<div class="rm-tl">' + cards + "</div>"
      + '<h2 class="rm-h" id="months">Month by month</h2>' + months
      + '<h2 class="rm-h" id="multi-chain">Multi-chain</h2><div class="rm-ch">' + chains + "</div>"
      + '<h2 class="rm-h" id="transparency">Transparency</h2><div class="rm-rp">' + reps + '</div><p class="rm-note">' + esc(R.reportsNote) + "</p>"
      + '<div class="tk-card rm-disc" role="note">' + esc(R.disclaimer) + "</div>"
      + '<div class="rm-links"><a class="wl-mini" href="/docs/cour">About $COUR</a><a class="wl-mini" href="/docs/risks">Risks</a><a class="wl-mini" href="/docs">Docs</a></div>'
      + "</div>";
  }
  function ensureRoadmap() {
    if (RSEC) return RSEC;
    var main = document.querySelector("main"); if (!main) return null;
    var foot = document.getElementById("courFoot");
    RSEC = document.createElement("section"); RSEC.className = "view"; RSEC.id = "roadmap";
    if (foot && foot.parentNode === main) main.insertBefore(RSEC, foot); else main.appendChild(RSEC);
    renderRoadmap();
    return RSEC;
  }
  function goRoadmap(opts) {
    opts = opts || {};
    if (!RMD) { location.href = "/roadmap"; return; }
    ensureRoadmap(); patchHashRouter();
    if (opts.push && location.pathname !== "/roadmap") history.pushState({ roadmap: 1 }, "", "/roadmap");
    document.documentElement.classList.remove("docs-boot");
    if (!RSEC.classList.contains("active") && window.showView) window.showView("roadmap");
    document.body.dataset.view = "roadmap";
    setPath("/roadmap");
    document.title = "Roadmap 2027 · COUR";
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }
  window.courRoadmapGo = goRoadmap;
  var W = { curve: curve, fees: fees, modes: modes, timeline: timeline, snipe: snipe };
  function loadHype() { fetch("/api/stocks").then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { ((j && j.stocks) || []).forEach(function (s) { if (s.sym === "WHYPE" && s.priceUsd > 0) HYPE = s.priceUsd; }); $$("#docs .widget[data-widget=curve]").forEach(function (w) { if (w._upd) w._upd(); }); }).catch(function () {}); }
  function boot() {
    patchHashRouter();
    if (D0) { go(D0.slug, {}); prefetch(); loadHype(); }
    else if (RMB) goRoadmap({});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(boot, 0); }); else setTimeout(boot, 0);
  // v9 finishes its own init on load (it may switch to Home and set "#/home"): re-assert the docs view
  window.addEventListener("load", function () { patchHashRouter(); if (D0 && CUR) { if (!SEC.classList.contains("active") && window.showView) window.showView("docs"); setPath("/docs/" + CUR.slug + (location.hash && !/^#\//.test(location.hash) ? location.hash : "")); }
    if (RMB && RSEC && !D0) { if (!RSEC.classList.contains("active") && window.showView) window.showView("roadmap"); document.body.dataset.view = "roadmap"; setPath("/roadmap"); } });
})();
