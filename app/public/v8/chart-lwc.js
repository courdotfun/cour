/*
 * COUR token / stock chart on TradingView Lightweight Charts™ (v5.4.0, Apache-2.0, /v8/vendor/).
 * Takes over v9's SVG chart: v9's renderChart() calls courLwc.draw() first (seam "lwc-render" in
 * scripts/extract-v8-doc.mjs) and only draws its own SVG when this returns false (library not loaded yet).
 *
 * Rules kept from the owner (14 Dec): candles ONLY where trades happened (the bridge builds them, no
 * filler), default 5M, no indicators / drawing. Colours come from COUR's theme variables at runtime
 * (dark + light). Attribution: TradingView logo on the chart (attributionLogo) + a credit line under it.
 */
(function () {
  "use strict";
  var UP = "#4ade80", DN = "#f87171";
  /** COUR candle colours: v9's green / red on dark; darker ones on the light (beige) theme for contrast */
  function palette() { var light = document.body.classList.contains("theme-light"); UP = light ? "#15803d" : "#4ade80"; DN = light ? "#dc2626" : "#f87171"; }
  var S = { chart: null, series: null, kind: null, key: null, data: [], host: null, legend: null, empty: null, theme: "", tf: null };
  var OFF = -new Date().getTimezoneOffset() * 60; // the library shows UTC: shift so the axis reads local time

  function cssVar(n) { return (getComputedStyle(document.body).getPropertyValue(n) || "").trim(); }
  function fmtP(p) { if (!(p > 0)) return "$0"; return "$" + (window.tkFmtP ? window.tkFmtP(p) : (+p).toPrecision(4)); }
  function fade(hex, a) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return "rgba(128,128,128," + a + ")";
    var n = parseInt(m[1], 16); return "rgba(" + (n >> 16) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  function themeKey() { return document.body.className + "|" + cssVar("--muted") + cssVar("--border"); }
  function priceH() { return (window.tkPriceH ? window.tkPriceH() : 300) + 30; }

  function colourOptions() {
    var muted = cssVar("--muted") || "#8b968e", border = cssVar("--border") || "rgba(255,255,255,.08)";
    return {
      layout: { textColor: muted, fontFamily: cssVar("--mono") || "ui-monospace, monospace" },
      grid: { vertLines: { color: border }, horzLines: { color: border } },
      crosshair: { vertLine: { color: muted, labelBackgroundColor: cssVar("--surface-2") || "#141b16" }, horzLine: { color: muted, labelBackgroundColor: cssVar("--surface-2") || "#141b16" } },
    };
  }
  function chartOptions() {
    var muted = cssVar("--muted") || "#8b968e", border = cssVar("--border") || "rgba(255,255,255,.08)";
    return {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, textColor: muted, fontFamily: cssVar("--mono") || "ui-monospace, monospace", fontSize: 11, attributionLogo: true },
      grid: { vertLines: { color: border }, horzLines: { color: border } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.14, bottom: 0.08 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4, barSpacing: 12, minBarSpacing: 0.5, lockVisibleTimeRangeOnResize: true, shiftVisibleRangeOnNewBar: true, rightBarStaysOnScroll: true },
      crosshair: { mode: 1, vertLine: { color: muted, labelBackgroundColor: cssVar("--surface-2") || "#141b16" }, horzLine: { color: muted, labelBackgroundColor: cssVar("--surface-2") || "#141b16" } },
      localization: { priceFormatter: fmtP },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }, // vertical swipe scrolls the page
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
    };
  }
  function seriesOptions(kind, up) {
    var pf = { type: "custom", formatter: fmtP, minMove: 1e-12 };
    // a flat stretch (no trade for a while) would give a zero-height scale with the same label repeated:
    // keep at least ±0.2 % around the price
    var asp = function (orig) {
      var r = orig(); if (!r || !r.priceRange) return r;
      var lo = r.priceRange.minValue, hi = r.priceRange.maxValue, mid = (lo + hi) / 2, half = Math.abs(mid) * 0.002;
      if (hi - lo < 2 * half) { r.priceRange.minValue = mid - half; r.priceRange.maxValue = mid + half; }
      return r;
    };
    if (kind === "line") {
      var col = up ? UP : DN;
      return { lineColor: col, topColor: fade(col, 0.28), bottomColor: fade(col, 0), lineWidth: 2, priceFormat: pf, priceLineStyle: 2, lastValueVisible: true, autoscaleInfoProvider: asp };
    }
    return { upColor: UP, downColor: DN, borderVisible: false, wickUpColor: UP, wickDownColor: DN, priceFormat: pf, priceLineStyle: 2, lastValueVisible: true, autoscaleInfoProvider: asp };
  }

  function ensure() {
    var LW = window.LightweightCharts, wrap = document.getElementById("tkChartWrap");
    if (!LW || !wrap) return false;
    if (S.host && S.host.isConnected) return true;
    var host = document.createElement("div"); host.id = "tkLwc"; host.className = "tk-lwc"; host.style.height = priceH() + "px";
    wrap.parentNode.insertBefore(host, wrap);
    var credit = document.createElement("div"); credit.className = "tk-lwc-credit";
    credit.innerHTML = 'Chart by <a href="https://www.tradingview.com/" target="_blank" rel="noopener">TradingView</a> Lightweight Charts™';
    host.parentNode.insertBefore(credit, wrap);
    var tv = document.getElementById("token"); if (tv) tv.classList.add("lwc-on");
    S.host = host;
    palette();
    S.chart = LW.createChart(host, chartOptions());
    S.theme = themeKey();
    S.legend = document.createElement("div"); S.legend.className = "tk-lwc-legend"; host.appendChild(S.legend);
    S.empty = document.createElement("div"); S.empty.className = "tk-lwc-empty"; S.empty.textContent = "No trades yet. The chart appears after the first trade."; host.appendChild(S.empty);
    S.chart.subscribeCrosshairMove(function (p) { var d = p && p.seriesData && S.series ? p.seriesData.get(S.series) : null; S.hover = !!d; showLegend(d); });
    window.addEventListener("resize", function () { if (S.host) S.host.style.height = priceH() + "px"; });
    if (window.ResizeObserver) new ResizeObserver(function () { if (S.needFrame) frame(); }).observe(host);
    // theme switch (dark ↔ light / cartoon): re-read COUR's colours
    new MutationObserver(function () {
      var k = themeKey(); if (k === S.theme || !S.chart) return; S.theme = k;
      palette(); S.chart.applyOptions(colourOptions()); if (S.series) S.series.applyOptions(seriesOptions(S.kind, S.up)); showLegend(null);
    }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return true;
  }

  /** OHLC legend (top-left): the hovered bar, else the latest one (TradingView style) */
  function showLegend(d) {
    if (!S.legend) return;
    if (!d) d = S.data[S.data.length - 1];
    if (!d) { S.legend.style.display = "none"; return; }
    var html;
    if (d.open != null) {
      var c = d.close >= d.open ? UP : DN, f = function (k, v) { return '<span class="m">' + k + '</span> <b style="color:' + c + '">' + fmtP(v) + "</b>"; };
      html = f("O", d.open) + " " + f("H", d.high) + " " + f("L", d.low) + " " + f("C", d.close);
    } else html = '<span class="m">Price</span> <b>' + fmtP(d.value) + "</b>";
    S.legend.innerHTML = html; S.legend.style.display = "block";
  }
  /** v9 candles → library bars (local-time axis, strictly ascending, the eased open candle at its target) */
  function toBars(cs, kind) {
    var out = [], last = -Infinity;
    for (var i = 0; i < cs.length; i++) {
      var k = cs[i]; if (!k || k.t == null) continue;
      var t = k.t + OFF; if (t <= last) continue; last = t;
      var c = k.tgt !== undefined ? k.tgt : k.c;
      if (!(c > 0)) continue;
      if (kind === "line") { out.push({ time: t, value: c }); continue; }
      var o = k.o > 0 ? k.o : c, h = Math.max(k.h || c, k.th || 0, o, c), l = Math.min(k.l > 0 ? k.l : c, k.tl > 0 ? k.tl : c, o, c);
      out.push({ time: t, open: o, high: h, low: l, close: c });
    }
    return out;
  }
  /** v9's framing: room for the newest 30–54 bars, latest at the right edge. Needs the real width: while the
   *  token view is still hidden (width 0) it waits for the ResizeObserver to call it again. */
  function frame() {
    var w = S.host ? S.host.clientWidth : 0;
    if (!w) { S.needFrame = true; return; }
    S.needFrame = false;
    var vis = Math.min(54, Math.max(30, S.data.length));
    S.chart.timeScale().applyOptions({ barSpacing: Math.max(2, (w - 70) / (vis + 4)) });
    S.chart.timeScale().scrollToRealTime();
  }
  function same(a, b) { return a.time === b.time && a.open === b.open && a.high === b.high && a.low === b.low && a.close === b.close && a.value === b.value; }

  function draw() {
    if (!ensure()) return false;
    var tok = window._tkTok, tf = window._tkTf, kind = window._tkMode === "line" ? "line" : "candle";
    var up = !tok || !(tok.chg < 0);
    var bars = toBars(window._tkCandles || [], kind);
    if (!S.series || S.kind !== kind) {
      if (S.series) S.chart.removeSeries(S.series);
      S.series = S.chart.addSeries(kind === "line" ? LightweightCharts.AreaSeries : LightweightCharts.CandlestickSeries, seriesOptions(kind, up));
      S.kind = kind; S.up = up; S.key = null;
    } else if (kind === "line" && S.up !== up) { S.series.applyOptions(seriesOptions(kind, up)); S.up = up; }
    S.empty.style.display = bars.length ? "none" : "flex";
    var key = (tok ? tok.address || tok.tick : "") + "|" + tf + "|" + kind;
    if (key !== S.key) {
      // new token / timeframe / chart type: full data, then v9's framing: the newest 30–54 bars, latest at the right
      // (a young token's few candles sit on the right with room on the left)
      S.chart.applyOptions({ timeScale: { secondsVisible: tf === "1S" || tf === "5S" } });
      S.series.setData(bars); S.data = bars; S.key = key; S.tf = tf;
      frame(); showLegend(null);
      return true;
    }
    // same series: only what changed (live price of the open candle, a new trade's candle)
    // align old and new by time: the realtime window slides (oldest bar drops off, a new one arrives every
    // bucket) → only the changed / new bars go through update(); anything else = full setData
    var prev = S.data, n0 = prev.length, n1 = bars.length, i, k = -1, ok = false;
    if (n0 && n1) for (i = 0; i < n0; i++) if (prev[i].time === bars[0].time) { k = i; break; }
    if (k >= 0) {
      var overlap = n0 - k; ok = overlap <= n1;
      for (i = 0; ok && i < overlap - 1; i++) if (!same(prev[k + i], bars[i])) ok = false;
      if (ok) for (i = overlap - 1; i < n1; i++) if (i >= overlap || !same(prev[k + i], bars[i])) S.series.update(bars[i]);
    }
    if (!ok) { var r = S.chart.timeScale().getVisibleLogicalRange(); S.series.setData(bars); if (r) S.chart.timeScale().setVisibleLogicalRange(r); }
    S.data = bars; if (!S.hover) showLegend(null);
    return true;
  }

  window.courLwc = {
    draw: function () { try { return draw(); } catch (e) { try { console.warn("[cour] chart", e && e.message); } catch (x) {} return false; } },
    /** tests: visible logical range + bar count */
    view: function () { if (!S.chart) return null; var r = S.chart.timeScale().getVisibleLogicalRange(); return { from: r && r.from, to: r && r.to, bars: S.data.length, kind: S.kind, tf: S.tf }; },
  };
  // loaded with defer: the old chart was kept invisible meanwhile (html.lwc-pending) — release it either way
  document.documentElement.classList.remove("lwc-pending");
  // the library may load after v9 already drew the open token (deep link): take over now
  if (window._tkTok && typeof window.renderChart === "function") try { window.renderChart(null); } catch (e) {}
})();
