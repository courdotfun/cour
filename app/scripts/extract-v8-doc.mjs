// Copy design/cour-v9.html (v9 replaced v8 on 2026-12-11; docs/V9_CHANGES.md) into app/public/v8/doc.html VERBATIM, except for the named SEAMS
// below (docs/V8_PORT_MAP.md). Each seam must match exactly once or the script fails, so a
// v8 update can never silently drop a seam. Next serves this document (app/v8doc/route.ts);
// only fake data is swapped for real data (public/v8/bridge.js + window.__V8DATA__).
// Run: node scripts/extract-v8-doc.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const src = join(root, "..", "design", "cour-v9.html");
const outDir = join(root, "public", "v8");
let html = readFileSync(src, "utf8").replace(/\r\n/g, "\n"); // seams are written with LF
// v9 was saved through a previewer that wrapped the real document in a second skeleton
// (<!doctype html><html><head>…</head><body> … </body></html>). Strip that wrapper only.
{
  const start = html.indexOf("<!DOCTYPE html>");
  const last = html.lastIndexOf("</html>");
  const end = start > 0 ? html.lastIndexOf("</html>", last - 1) : last;
  if (start < 0 || end < 0) { console.error("v9: real document not found"); process.exit(1); }
  html = html.slice(start, end + "</html>".length);
}

/** [name, find, replace] — find is an exact string (or RegExp with a single match). */
const SEAMS = [
  // server-injected real data + the bridge, before any v8 script runs
  ["inject-head", `<head><script>window.__initHash=location.hash||"";</script>`,
    `<head><script>window.__initHash=location.hash||"";</script>\n<!--V8DATA-->\n<script src="/v8/bridge.js"></script>\n<script src="/v8/cour-chain.js" defer></script>
<script src="/v8/ux.js" defer></script>
<script src="/v8/docs-view.js" defer></script>`],
  // token list: 20 hard-coded tokens → real tokens from the indexer / chain
  ["tokens", /const tokens = \[\r?\n[\s\S]*?\r?\n  \];\r?\n/, `const tokens = window.__V8BRIDGE__.tokens();\r\n`],
  // ---- stocks: real on-chain stock tokens, real prices / 24h / history (no random walk) ----
  ["stock-pairs-fallback", `var PAIRS_FALLBACK=["NVDA","TSLA","AAPL","META","MSFT","AMZN","GOOGL","COIN"];`,
    `var PAIRS_FALLBACK=window.__V8BRIDGE__.stockSyms();`],
  ["stock-px", /var STOCK_PX=\{NVDA:142\.30,[^}]*\};/, `var STOCK_PX=window.__V8BRIDGE__.stockPx();`],
  ["eth-px", `var ETH_PX=3200;`, `var ETH_PX=window.__V8BRIDGE__.nativeUsd();`],
  ["stock-name", /var STOCK_NAME=\{NVDA:'NVIDIA',[^}]*\};/, `var STOCK_NAME=window.__V8BRIDGE__.stockNames();`],
  ["stock-chg", /var STOCK_CHG=\{NVDA:2\.4,[^}]*\};/, `var STOCK_CHG=window.__V8BRIDGE__.stockChg();`],
  ["ex-syms", `var EX_SYMS=['NVDA','TSLA','AAPL','META','MSFT','AMZN','GOOGL','COIN'];`, `var EX_SYMS=window.__V8BRIDGE__.stockSyms();`],
  ["ex-hist", `for(var i=0;i<140;i++){ p*=1+(Math.random()-0.5)*0.006+((STOCK_CHG[s]||0)/100)/140; h.push(p); }
    var k=(STOCK_PX[s]||100)/h[h.length-1]; EX.hist[s]=h.map(function(v){return v*k;});`,
    `EX.hist[s]=window.__V8BRIDGE__.stockHist(s); void p; void h;`],
  ["stock-chg-fn", `function chg(s){ var h=EX.hist[s]; return (h[h.length-1]/h[0]-1)*100; }`,
    `function chg(s){ var c=window.__V8BRIDGE__.stockChg()[s]; if(c!=null) return c; var h=EX.hist[s]; return (h[h.length-1]/h[0]-1)*100; }`],
  ["stock-tick", `EX_SYMS.forEach(function(s){ var h=EX.hist[s]; h.push(h[h.length-1]*(1+(Math.random()-0.5)*0.0035)); h.shift(); });`,
    `EX_SYMS.forEach(function(s){ var h=EX.hist[s], p=window.__V8BRIDGE__.stockPx()[s]; if(p&&p!==h[h.length-1]){ h.push(p); h.shift(); } });`],
  // ---- top users: real 24h leaderboard from the indexer; no demo users, no fake verified badges ----
  ["top-users", /var U=\[\['0x7a3f51e08c2d94b7a6310fd8e2c45b9a7d139c21'[\s\S]*?U\.forEach\(function\(u,i\)\{ var n=NM\[i\];[^\n]*\n    \}\)\(\);/,
    `var U=window.__V8BRIDGE__.topUsers();`],
  ["fake-verified", `[0,1,2,4,8,13,22,40].forEach(function(r){ if(U[r]) U[r].ver=true; });`, `/* verified badges: granted by COUR backend only (none yet) */`],
  // Top users (owner 12 Dec, reference "index (2).html"): podium #2 | #1 | #3 always complete, list 4-10 always
  // 7 rows; empty places are grey Oink placeholders with "—" (never invented users). Name = profile name or
  // 0xabcd…1234 (with 0x); second line = short address (reference) or the trade count when the name IS the address.
  ["top-users-draw", /    function draw\(\)\{\n      var host=document\.getElementById\('topUsers'\); if\(!host\) return;\n      var top=U\[0\]\.v;[\s\S]*?See top 100 <span aria-hidden="true">.<\/span><\/button>';\n    \}/,
`    function draw(){
      var host=document.getElementById('topUsers'); if(!host) return;
      var top=U.length?U[0].v:1;
      function ghost(){ return '<div class="tu-ava tu-ghost">'+headSvg(NAMES[0])+'</div>'; }
      function sub(u){ return u.n===u.a?(u.t+' trade'+(u.t===1?'':'s')):u.a; }
      var h='<div class="row-head"><h2>Top users <span class="rh-count">24h</span></h2></div><div class="tu-pod">';
      [1,0,2].forEach(function(i){
        var u=U[i], badge=(i===0?CROWN:'<div class="tu-medal">'+(i+1)+'</div>');
        if(!u){ h+='<div class="tu-pc p'+(i+1)+' tu-empty" aria-hidden="true">'+badge+ghost()+'<div class="tu-nm">—</div><div class="tu-v">—</div><div class="tu-sb">—</div></div>'; return; }
        h+='<div class="tu-pc p'+(i+1)+'" data-ua="'+u.full+'" role="button" tabindex="0" title="Open profile '+u.full+'" aria-label="Open profile '+u.a+'">'+badge
          +'<div class="tu-ava">'+headSvg(NAMES[i%NAMES.length])+'</div>'
          +'<div class="tu-nm">'+esc(u.n)+vchk(u)+'</div><div class="tu-v">'+money(u.v)+'</div><div class="tu-sb">'+sub(u)+'</div></div>';
      });
      h+='</div><div class="tu-list">';
      for(var i=3;i<10;i++){
        var u=U[i];
        if(!u){ h+='<div class="tu-row tu-empty" aria-hidden="true"><div class="tu-rk">'+(i+1)+'</div>'+ghost()+'<div class="tu-in"><div class="tu-nm">—</div><div class="tu-sb">—</div></div><div class="tu-v">—</div></div>'; continue; }
        h+='<div class="tu-row r'+(i+1)+'" data-ua="'+u.full+'" role="button" tabindex="0" title="Open profile '+u.full+'" aria-label="Open profile '+u.a+'" style="--w:'+Math.round(u.v/top*100)+'"><div class="tu-rk">'+(i+1)+'</div><div class="tu-ava">'+headSvg(NAMES[i%NAMES.length])+'</div>'
          +'<div class="tu-in"><div class="tu-nm">'+esc(u.n)+vchk(u)+'</div><div class="tu-sb">'+sub(u)+'</div></div><div class="tu-v">'+money(u.v)+'</div></div>';
      }
      host.innerHTML=h+'</div><button class="tu-all" data-tuall>See top 100 <span aria-hidden="true">›</span></button>';
    }`],
  // E2: networks hidden by the server (Robinhood while NEXT_PUBLIC_ENABLE_ROBINHOOD is off) are not listed
  ["net-menu-visible", `Object.keys(NETS).map(function(k){ var n=NETS[k];`,
    `Object.keys(NETS).filter(function(k){ return window.__V8BRIDGE__.netVisible(k); }).map(function(k){ var n=NETS[k];`],
  // E9: creator fees are REAL — FeeVault.creatorOwed / feeRecipient, Claim = FeeVault.claim (bridge.cf*)
  ["cf-is", `function cfIs(t){ return !!t&&(t.mine||t.tick==='NOVA'||t.tick==='DEEP'); }`, `function cfIs(t){ return !!t&&!!t.mine; }`],
  ["cf-list", `window.cfList=function(){ var a=tokens.filter(function(t){ return t.mine; }); [tokByTick('NOVA'),tokByTick('DEEP')].forEach(function(t){ if(t&&a.indexOf(t)<0) a.push(t); }); return a; };`,
    `window.cfList=function(){ return window.__V8BRIDGE__.cfList(tokens); };`],
  ["cf-accrue", /window\.cfAccrue=function\(t,px,dt\)\{\n    if\(!cfIs\(t\)\) return;\n    if\(t\.cfAcc==null\)[^\n]*\n    t\.cfAcc\+=[^\n]*\n  \};/,
    `window.cfAccrue=function(t,px,dt){ /* real owed amounts come from FeeVault (bridge) */ };`],
  ["cf-claim", /window\.cfClaim=function\(tick,all\)\{\n[\s\S]*?\n    wRefresh\(\); if\(window\.pfRefresh\) pfRefresh\(\);\n  \};/,
    `window.cfClaim=function(tick,all){ window.__V8BRIDGE__.cfClaim(tick,all,tokens); };`],
  ["cf-live-text", `el.textContent=qty(v/ETH_PX,5)+' ETH · '+usd(v);`, `el.textContent=window.__V8BRIDGE__.cfText(t);`],
  // E2/Elysium: no ETH cash row on Elysium (native = HYPE); the open token's pair asset is always
  // listed (a sale pays out in it, even when the wallet holds none of it yet)
  ["assets-no-eth-on-elysium", `    out.push({key:'C:ETH',sym:'ETH',name:'Ether',kind:'cash',`,
    `    if(!(window.courCur&&window.courCur()==='elysium')) out.push({key:'C:ETH',sym:'ETH',name:'Ether',kind:'cash',`],
  ["assets-pair-always", `    Object.keys(W.stocks).forEach(function(s){ if(W.stocks[s]>0) out.push(`,
    `    Object.keys(W.stocks).forEach(function(s){ if(W.stocks[s]>0||(window._tkTok&&!window._tkTok.stock&&window._tkTok.pair===s)) out.push(`],
  // every pair asset gets its own logo (bridge.logoMap; "@KEY" = reuse a v9 company logo)
  // v9 chart, realtime timeframes (bridge builds every candle from real trades / v4 swaps)
  ["chart-tfs", `var tfs=['5M','1H','6H','1D','ALL'];`, `var tfs=window.__V8BRIDGE__.chartTfs();`],
  ["chart-tf-on", `(fr==='1H'?' on':'')`, `(fr==='5M'?' on':'')`],
  ["chart-tf-default", `    tkSetTf('1H');`, `    tkSetTf('5M');`], // 5M: a fresh token shows real candles, not one flat line
  // Home card sparkline: ONE colour = the 24 h change (green up / red down), like the fill (was per-segment)
  // chart: no MA / Vol / RSI and no drawing tools (owner 14 Dec) — toolbars hidden, indicators off;
  // the markup stays because v9's tool code still reads those buttons
  ["chart-no-inds", `_tkInd={ma:true,rsi:false,vol:true}`, `_tkInd={ma:false,rsi:false,vol:false}`],
  ["chart-no-tools-css", `  .tk-draws button:hover{color:var(--text)}`, `  .tk-draws button:hover{color:var(--text)}
  .tk-draws,.tk-inds{display:none!important}`],
  // ZOOM OUT: wheel / pinch up to 600 slots, also past the number of candles (a young token: its few
  // candles stay right-aligned with room on the left, like TradingView); v9 stopped at min(260, candles)
  ["chart-zoom-wheel", `var nc=Math.max(20,Math.min(260,Math.min(_tkCandles.length,_tkVc+d)));`, `var nc=Math.max(20,Math.min(600,_tkVc+d));`],
  ["chart-zoom-pinch", `var nc=Math.max(20,Math.min(260,Math.min(_tkCandles.length,Math.round(_tkPinch.vc*(_tkPinch.d/d)))));`, `var nc=Math.max(20,Math.min(600,Math.round(_tkPinch.vc*(_tkPinch.d/d))));`],
  ["chart-right-align", `var vsF=Math.max(0,Math.min(full.length-vc,_tkVs));var vsInt=Math.floor(vsF);`, `var vsF=full.length<vc?full.length-vc:Math.max(0,Math.min(full.length-vc,_tkVs));var vsInt=Math.max(0,Math.floor(vsF));`],
  ["chart-cross-align", `var gI=Math.round(_tkVs+(x/scale-4-IW/2)/IW);`, `var _vs=_tkCandles.length<_tkVc?_tkCandles.length-_tkVc:_tkVs;var gI=Math.round(_vs+(x/scale-4-IW/2)/IW);`],
  ["chart-cross-align2", `var cx=(4+(gI-_tkVs)*IW+IW/2)*scale;`, `var cx=(4+(gI-_vs)*IW+IW/2)*scale;`],
  // a fresh token opens with ≥ 30 slots (not 2 giant candles)
  ["chart-min-slots", `_tkVc=Math.min(54,_tkCandles.length);_tkVs=_tkCandles.length-_tkVc;`, `_tkVc=Math.min(54,Math.max(30,_tkCandles.length));_tkVs=Math.max(0,_tkCandles.length-_tkVc);`],
  // view switch: fade from 60 % (v9 faded from 0 → a black blink on every page change, "like a refresh")
  ["view-fade-soft", `@keyframes fade{from{opacity:0;transform:translateY(6px)}`, `@keyframes fade{from{opacity:.6;transform:translateY(3px)}`],
  ["spark-24h-colour", 'stroke="${v>=data[i-1]?"#4ade80":"#f87171"}"', 'stroke="${col}"'],
  // the open candle eases to the REAL price (no random wiggle on top)
  ["chart-ease-real", `k.c=k.c+(k.tgt-k.c)*0.35+(Math.random()-0.5)*span*0.3;`, `k.c=Math.abs(k.tgt-k.c)<span*0.002?k.tgt:k.c+(k.tgt-k.c)*0.35; void span;`],
  // per-second hand-off from the bridge: keep the view pinned right, animate the open candle
  ["chart-live", `  window.tkCloseLive=tkCloseLive;`, `  window.tkCloseLive=tkCloseLive;
  window.tkLiveCandles=function(arr){
    if(!_tkTok||!arr||arr.length<2) return;
    var old=_tkCandles||[], atR=!old.length||(_tkVs+_tkVc>=old.length-0.01), ol=old[old.length-1], nl=arr[arr.length-1];
    if(ol&&nl&&ol.t===nl.t&&_tkMode==='candle'){ var oc=(ol.tgt!==undefined?ol.c:ol.c); if(oc!==nl.c){ nl.tgt=nl.c; nl.th=nl.h; nl.tl=nl.l; nl.c=oc; nl.h=Math.max(nl.o,oc,Math.min(nl.h,Math.max(ol.h,oc))); nl.l=Math.min(nl.o,oc,Math.max(nl.l,Math.min(ol.l,oc))); } }
    var grew=old.length&&arr.length>old.length, newBar=ol&&nl&&ol.t!==nl.t;
    _tkCandles=arr; _tkPts=arr.map(function(k){return k.tgt!==undefined?k.tgt:k.c;});
    if(_tkVc<2) _tkVc=Math.min(54,Math.max(30,arr.length)); else if(old.length<=_tkVc+0.01&&arr.length>old.length) _tkVc=Math.max(_tkVc,Math.min(54,arr.length)); // whole series on screen: let it grow to v9's 54, never undo a zoom-out
    if(atR) _tkVs=Math.max(0,arr.length-_tkVc); else if(newBar&&!grew) _tkVs=Math.max(0,_tkVs-1);
    _tkAth=0; for(var i=0;i<arr.length;i++){ if(arr[i].h>_tkAth)_tkAth=arr[i].h; }
    _tkYlock=null; tkComputeCache(); renderChart(null);
  };`],
  // Elysium: the native coin is HYPE (route chip, stock pair, market note)
  ["route-native-label", `r.path.map(function(s){return '<b>'+s+'</b>';})`, `r.path.map(function(s){ if(s==='ETH'&&window.courCur&&window.courCur()==='elysium') s='HYPE'; return '<b>'+s+'</b>';})`],
  ["stock-note-elysium", `$('stkNote2').textContent=(mo?'US market open. ':'US market closed, the price may jump at the open. ')+'Pay with any asset in your wallet. Stock tokens are not shares.';`, `$('stkNote2').textContent=((window.courCur&&window.courCur()==='elysium')?'Trades 24/7 on Uniswap v4. Pay with HYPE. ':(mo?'US market open. ':'US market closed, the price may jump at the open. ')+'Pay with any asset in your wallet. ')+'Stock tokens are not shares.';`],
  // the "Community token" note belongs to COUR tokens only, never the stock-token page
  ["community-note-not-stock", `var host=ab.parentNode; if(!host||host.querySelector('.lg-note')) return;`, `var host=ab.parentNode; if(!host) return; var _isStk=!!(window._tkTok&&window._tkTok.stock), _old=host.querySelector('.lg-note'); if(_old){ _old.style.display=_isStk?'none':''; return; } if(_isStk) return;`],
  // desktop: the chart uses the room it has (not too small, not too tall); phone keeps v9's 196/300
  ["chart-h-candle", `pL=4,pR=56,priceH=196`, `pL=4,pR=56,priceH=window.tkPriceH()`],
  ["chart-h-line", `w=((document.getElementById("tkChart")||{}).clientWidth)||800,h=300`, `w=((document.getElementById("tkChart")||{}).clientWidth)||800,h=window.tkPriceH()+104`],
  ["chart-h-line-css", `style="width:100%;height:300px;display:block;overflow:visible">`, `style="width:100%;height:'+(window.tkPriceH()+104)+'px;display:block;overflow:visible">`],
  ["ex-global", `var EX={sym:'NVDA',side:'long',lev:3,hist:{}};`, `var EX={sym:'NVDA',side:'long',lev:3,hist:{}}; window.EX=EX;`],
  // HYPE / KNTQ are crypto pair assets, not stocks
  ["crypto-badge", `badge:'Stock',addr:'Tokenized stock'`, `badge:(window.__V8BRIDGE__.isCrypto(s)?'Token':'Stock'),addr:(window.__V8BRIDGE__.isCrypto(s)?'Crypto token':'Tokenized stock')`],
  ["crypto-badge2", `var bd=$('tkBadge'); if(bd){ bd.textContent='Stock'; bd.className='tk-badge b-grad'; }`, `var bd=$('tkBadge'); if(bd){ bd.textContent=window.__V8BRIDGE__.isCrypto(s)?'Token':'Stock'; bd.className='tk-badge b-grad'; }`],
  ["crypto-addr", `$('tkAddr'); if(addr) addr.textContent='Tokenized stock';`, `$('tkAddr'); if(addr) addr.textContent=window.__V8BRIDGE__.isCrypto(s)?'Crypto token':'Tokenized stock';`],
  // ---- NO DEMO DATA (owner bug #1): profile activity / stats / followers / user pages are real ----
  ["demo-activity-seed", /\[\['buy','NOVA',1\.8,'2h ago'\][^\n]*\n/, ``],
  ["pf-activity-real", /function pfActivity\(\)\{[\s\S]*?\n  \}\n/, `function pfActivity(){ return window.__V8BRIDGE__.activityHTML(); }\n`],
  ["pf-stats-real", /function pfStatData\(\)\{[\s\S]*?\n  \}\n/, `function pfStatData(){ return window.__V8BRIDGE__.profileStats(Object.keys(_holdings).length); }\n`],
  ["pf-hold-val", `var val=h.eth*3200;`, `var val=h.eth*window.__V8BRIDGE__.nativeUsd();`],
  ["pf-port-val", `v=h.eth*3200;`, `v=h.eth*window.__V8BRIDGE__.nativeUsd();`],
  ["order-local-activity", `_activityLog.unshift({side:_ordSide,tick:_tkTok.tick,qtyK:(qty/1000).toFixed(2),eth:amt.toFixed(4),when:'just now'});`, ``],
  ["saved-activity", `if(d.activity){ _activityLog.length=0; d.activity.forEach(function(a){ _activityLog.push(a); }); }`, ``],
  ["pf-followers-0", `<b id="pfFlr">128</b>`, `<b id="pfFlr">0</b>`],
  ["fol-count", `function fCount(u,i){ return Math.round(u.v/55+30+(100-i)*3)+(isFol(u.full)?1:0); }`, `function fCount(u,i){ window.__V8BRIDGE__.folLoad(u.full); var c=window.__V8BRIDGE__.folGet(u.full); return c?c.followers:0; }
    window.addEventListener('cour-fol',function(){ try{ draw(); }catch(e){} });`],
  ["fol-following", `function gCount(u,i){ return 14+(i*7)%83; }`, `function gCount(u,i){ var c=window.__V8BRIDGE__.folGet(u.full); return c?c.following:0; }`],
  ["fol-is", `function isFol(a){ return !!FOL[a]; }`, `function isFol(a){ var c=window.__V8BRIDGE__.folGet(a); return !!(c&&c.isFollowing); }`],
  ["fol-set", `function setFol(a,on){ if(on) FOL[a]=1; else delete FOL[a]; try{ localStorage.setItem(FKEY,JSON.stringify(FOL)); }catch(e){} }`, `function setFol(a,on){ window.__V8BRIDGE__.folSet(a,on); }`],
  ["user-real", `var i=find(a); if(i<0) return; var u=U[i], ti=tierI(u.port), t=TI[ti];`, `var i=find(a); if(i<0) return; var u=U[i]; var _UP=window.__V8BRIDGE__.userPage(u.full,function(){ try{ var pg=document.getElementById('user'); if(pg&&pg.classList.contains('active')) window.showUserPage(a); else if(document.querySelector('.show .up-card')) window.openUserProfile(a); }catch(e){} }); u.port=_UP.port; var ti=tierI(u.port), t=TI[ti];`, "all"],
  ["user-hold-card", `var hold=(typeof tokens!=='undefined'&&tokens.length)?[0,1,2].map(function(k){ return tokens[(i*3+k)%tokens.length]; }):[], shares=[46,32,22];`, `var hold=_UP.hold.slice(0,3), shares=_UP.shares;`],
  ["user-hold-page", `var hold=(typeof tokens!=='undefined'&&tokens.length)?[0,1,2,3].map(function(k){ return tokens[(i*3+k)%tokens.length]; }):[], shares=[38,27,21,14];`, `var hold=_UP.hold, shares=_UP.shares;`],
  ["user-act-page", /var act=\[0,1,2,3,4\]\.map\([\s\S]*?\}\)\.join\(''\);/, `var act=_UP.actHTML;`],
  ["user-pnl", `<div><small>30d PnL</small><b class="'+(u.pnl>=0?'pos':'neg')+'">'+(u.pnl>=0?'+':'')+u.pnl+'%</b></div>`, `<div><small>Launches</small><b>'+_UP.launches+'</b></div>`, "all"],
  ["user-joined-card", `
        +'<div class="up-note">Joined '+esc(u.joined)+'</div>';`, `;`],
  ["user-joined", `<span>Joined '+esc(u.joined)+'</span>`, ``],
  // small prices keep 4 significant digits (the display layer turns 0.000004123 into 0.0₅4123)
  ["price-sig", `function tkFmtP(p){return p>=1?p.toFixed(2):p>=0.01?p.toFixed(4):p.toFixed(6);}`, `function tkFmtP(p){p=+p||0;if(p>=1)return p.toFixed(2);if(p>=0.01)return p.toFixed(4);if(!(p>0))return '0.00';var z=Math.max(0,-Math.floor(Math.log10(p))-1);return p.toFixed(Math.min(20,z+4));}`],
  // real hop fee pair-asset → native (Elysium: wrap 0%, v4 pool fees), v9's stock fee elsewhere
  ["route-fee-stock", `if(a.kind==='stock') return [{s:a.sym,f:stockFee()},{s:'ETH'}];`, `if(a.kind==='stock') return [{s:a.sym,f:window.__V8BRIDGE__.hopFee(a.sym,stockFee())},{s:'ETH'}];`],
  ["route-fee-pair", `return [{s:a.sym,f:tokFee(t),tok:a.sym},{s:P,f:stockFee()},{s:'ETH'}];`, `return [{s:a.sym,f:tokFee(t),tok:a.sym},{s:P,f:window.__V8BRIDGE__.hopFee(P,stockFee())},{s:'ETH'}];`],
  // ---- #7 HYPE / WHYPE / KNTQ are crypto (Cash tab, cash value), never "stocks"; no invented prices or APY ----
  ["cls-totals", `a.forEach(function(x){ var v=x.bal*x.px; t[x.kind]+=v; t.total+=v; t.chgW+=v*x.chg; });`, `a.forEach(function(x){ var v=x.bal*x.px; t[(x.kind==='stock'&&window.__V8BRIDGE__.isCrypto(x.sym))?'cash':x.kind]+=v; t.total+=v; t.chgW+=v*(x.chg||0); });`],
  ["cls-tabs", `var S=a.filter(function(x){return x.kind==='stock';}), T=a.filter(function(x){return x.kind==='token';}), C=a.filter(function(x){return x.kind==='cash';});`, `var _cr=function(x){return x.kind==='stock'&&window.__V8BRIDGE__.isCrypto(x.sym);}, S=a.filter(function(x){return x.kind==='stock'&&!_cr(x);}), T=a.filter(function(x){return x.kind==='token';}), C=a.filter(function(x){return x.kind==='cash'||_cr(x);});`],
  ["cls-units", `(a.kind==='stock'?'shares':esc(a.sym))`, `(a.kind==='stock'&&!window.__V8BRIDGE__.isCrypto(a.sym)?'shares':esc(a.sym))`],
  ["no-fake-px", `px:STOCK_PX[s]||100`, `px:STOCK_PX[s]||0`, "all"],
  ["earn-no-apy", `+'<div class="wl-earn-n"><div><span>Idle stock value</span><b>'+usd(t.stock)+'</b></div><div><span>Est. yearly fees</span><b class="up">~'+usd(t.stock*0.18)+'</b></div></div>'`, `+'<div class="wl-earn-n"><div><span>Idle stock value</span><b>'+usd(t.stock)+'</b></div></div>'`],
  ["earn-no-apy-note", `+'<div class="wl-earn-note">Fee estimate is based on recent pool volume and changes with it. Pool positions can lose value if prices move apart.</div>';`, `+'<div class="wl-earn-note">Pool positions can lose value if prices move apart.</div>';`],
  // ---- #9 wallet activity = the same on-chain trades as Profile → Activity ----
  ["wallet-act-real", /      var ic=\{in:'↓',out:'↑',swap:'⇄',lp:'●'\};\n      var orders=_activityLog\.map[\s\S]*?:'<div class="wl-none">No activity yet\.<\/div>';\n/, `      h=window.__V8BRIDGE__.walletActHTML();\n`],
  // ---- owner decision: HYPE first, KNTQ second, then the token's pair asset (Elysium) ----
  ["pay-order", `    return assets().filter(function(a){ return a.key!==own; });`, `    var l=assets().filter(function(a){ return a.key!==own; });
    if(window.courCur&&window.courCur()==='elysium'){
      ['KNTQ',_tkTok&&!_tkTok.stock?_tkTok.pair:null].forEach(function(s){ if(s&&('S:'+s)!==own&&!l.some(function(a){return a.key==='S:'+s;})){ var u=findAsset('S:'+s); if(u) l.push(u); } });
      l=window.__V8BRIDGE__.orderPay(l,_tkTok);
    }
    return l;`],
  ["pay-label", `+'>'+a.sym+(a.kind==='cash'?'':' · '+(a.kind==='stock'?'stock token':'COUR token'))`, `+'>'+a.sym+(a.kind==='cash'?'':' · '+(a.kind==='stock'?(window.__V8BRIDGE__.isCrypto(a.sym)?'crypto':'stock token'):'COUR token'))`],
  ["pay-default", `var ordPayKey='C:ETH';`, `var ordPayKey=(window.courCur&&window.courCur()==='elysium')?'C:HYPE':'C:ETH';`],
  ["ct-summary-pair", `+'<div class="pm-row">Paired with<b>'+g('ctPair').value+'</b></div>'`, `+'<div class="pm-row">Paired with<b>'+window.__V8BRIDGE__.dispSym(g('ctPair').value)+'</b></div>'`],
  ["pf-spark-none", `var sp=document.getElementById('pfSpark');if(sp)sp.innerHTML=pfSparkSVG();`, `var sp=document.getElementById('pfSpark');if(sp)sp.innerHTML=''; // no portfolio history yet: no invented line`],
  // ---- Pools: only REAL pools (a token's Uniswap v4 pool exists once it graduates); v9's simulated
  //      TVL / volume / APY / "earn per day" are hidden, never shown as if real ----
  ["pools-real-only", `    _pools=tokens.map(function(t,i){`, `    _pools=tokens.filter(function(t){ return !!(t.graduated||t.cat==='graduated'); }).map(function(t,i){`],
  // flat (no-trade) candles have 0 volume: never divide by a 0 max (SVG NaN)
  ["vol-nan", `var vh=Math.max(1,full[g].v/vmax*(volH-4));`, `var vh=Math.max(1,(full[g].v||0)/(vmax||1)*(volH-4));`],
  // flat chart (no trades yet): a ±1% band around the real price, never a $1 range (axis "$0.00")
  ["chart-flat-band", `if(full[g].l<lo)lo=full[g].l;}}var rg=(hi-lo)||1;`, `if(full[g].l<lo)lo=full[g].l;}}if(!(hi>lo)&&hi>0&&!_tkYlock){hi=hi*1.01;lo=lo*0.99;}var rg=(hi-lo)||1;`],
  // ---- wallet modal Swap / Send are real: comma or dot input, errors under the button, button resets ----
  ["wm-swap-amt", `var f=F(), t=T2(), amt=parseFloat(document.getElementById('wmAmt').value), rr=routeOf(f,t), out=amt*f.px*(1-rr.fee)/t.px, btn=this;`, `var f=F(), t=T2(), amt=parseFloat(String(document.getElementById('wmAmt').value).replace(',','.')), rr=routeOf(f,t), out=amt*f.px*(1-rr.fee)/t.px, btn=this; btn._t0=btn.textContent;`],
  ["wm-send-amt", `var a=A(), amt=parseFloat(document.getElementById('wmAmt').value), to=document.getElementById('wmTo').value.trim(), btn=this;`, `var a=A(), amt=parseFloat(String(document.getElementById('wmAmt').value).replace(',','.')), to=document.getElementById('wmTo').value.trim(), btn=this; btn._t0=btn.textContent;`],
  ["wm-catch", `          refreshAll(); setTimeout(closeWModal,1700);
        });`, `          refreshAll(); setTimeout(closeWModal,1700);
        }).catch(function(e){ window.__V8BRIDGE__.showErr(btn,e,'Transaction'); btn.disabled=false; btn.textContent=btn._t0||'Confirm'; });`, "all"],
  ["wm-mkt-stock-only", `stockSide=(f.kind==='stock'||t.kind==='stock');`, `stockSide=((f.kind==='stock'&&!window.__V8BRIDGE__.isCrypto(f.sym))||(t.kind==='stock'&&!window.__V8BRIDGE__.isCrypto(t.sym)));`],
  ["wm-toast-honest", `okTx.pending(k==='swap'?'Confirming swap…':'Sending…','Step 2 of 3 · waiting for the chain');`, `okTx.pending(k==='swap'?'Confirming swap…':'Sending…','Confirm in your wallet, then the chain confirms it');`],
  ["stock-count-real", `document.getElementById("tokCount").textContent=tokens.length+" tokens \\u00b7 8 stocks";`, `(function(){ var B=window.__V8BRIDGE__, all=B.stockSyms(), c=all.filter(function(x){return B.isCrypto(x);}).length, n=all.length-c; document.getElementById("tokCount").textContent=tokens.length+(tokens.length===1?" token":" tokens")+" \\u00b7 "+c+" crypto \\u00b7 "+n+(n===1?" stock token":" stock tokens"); })();`],
  // tier "rewards" are Oink's outfit inside the app (no physical merchandise): say so
  ["tier-outfit-next", `' more to <b>'+nx.n+'</b> ('+nx.w+')</div>'`, `' more to <b>'+nx.n+'</b> (Oink outfit in the app: '+nx.w.replace(/^an? /,'')+')</div>'`],
  ["tier-outfit-up", `Your balance passed '+money(b.min)+'. Oink now wears '+b.w+'.</div>'`, `Your balance passed '+money(b.min)+'. New Oink outfit in the app: '+b.w.replace(/^an? /,'')+'. It is a look for your in-app mascot, not merchandise.</div>'`],
  // ---- Crypto != stock tokens (owner 12 Dec): own home section above "Stock tokens", own detail page ----
  ["crypto-section", `  function stockSection(){
    var qq=(typeof q==='string'?q:'').toLowerCase();
    var list=EX_SYMS.filter(function(s){ return !qq||(s+' '+(STOCK_NAME[s]||'')).toLowerCase().indexOf(qq)>=0; });
    if(!list.length) return '';
    return '<div class="row-head"><h2>Stocks <span class="rh-count">'+list.length+'</span></h2><div class="row-tools">'
      +'<button class="sc-btn" data-dir="-1" aria-label="Scroll left"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg></button>'
      +'<button class="sc-btn" data-dir="1" aria-label="Scroll right"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></button>'
      +'</div></div><div class="hscroll" id="stkRow">'+list.map(stockCard).join('')+'</div>';
  }
`, `  function stockSection(){
    var qq=(typeof q==='string'?q:'').toLowerCase(), B=window.__V8BRIDGE__;
    var all=EX_SYMS.filter(function(s){ return !qq||(s+' '+(STOCK_NAME[s]||'')).toLowerCase().indexOf(qq)>=0; });
    var cr=all.filter(function(s){ return B.isCrypto(s); }), st=all.filter(function(s){ return !B.isCrypto(s); });
    function sec(title,list,id){ if(!list.length) return '';
      return '<div class="row-head"><h2>'+title+' <span class="rh-count">'+list.length+'</span></h2><div class="row-tools">'
      +'<button class="sc-btn" data-dir="-1" aria-label="Scroll left"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg></button>'
      +'<button class="sc-btn" data-dir="1" aria-label="Scroll right"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></button>'
      +'</div></div><div class="hscroll" id="'+id+'">'+list.map(stockCard).join('')+'</div>'; }
    // Crypto (HYPE, KNTQ, later $COUR) sits ABOVE Stock tokens (EQX + xStocks) — owner decision 12 Dec
    return sec('Crypto',cr,'cryRow')+sec('Stock tokens',st,'stkRow');
  }
`],
  ["stock-ava-dark", `_av.style.background='#fff url('+LOGOS[s]+') center/66% no-repeat';`, `_av.style.background='var(--logo-bg) url('+LOGOS[s]+') center/66% no-repeat';`],
  ["crypto-detail", `    stockOrderRender(s);
  }
  function stockOrderRender(s){`, `    stockOrderRender(s);
    if(window.__V8BRIDGE__.isCrypto(s)) window.__V8BRIDGE__.cryptoFill(s,t);
  }
  function stockOrderRender(s){`],
  ["crypto-order-note", `+'<div class="stk-note">Pay with any asset in your wallet. Stock tokens are not shares.</div>';`, `+'<div class="stk-note">Pay with any asset in your wallet.'+(window.__V8BRIDGE__.isCrypto(s)?'':' Stock tokens are not shares.')+'</div>';`],
  ["search-crypto-head", `var sh=sk.length?sec('Stocks')+sk.map(function(x){`, `var sh=sk.length?sec((function(){ var B=window.__V8BRIDGE__, c=sk.filter(function(x){ return B.isCrypto(x.k); }).length; return c===sk.length?'Crypto':c?'Crypto & stock tokens':'Stock tokens'; })())+sk.map(function(x){`],
  ["wallet-tab-crypto", `<button class="wl-tab" data-t="cash">Cash<em id="wlCntC"></em></button>`, `<button class="wl-tab" data-t="cash">Crypto &amp; cash<em id="wlCntC"></em></button>`],
  // search: stock names + 24h change were hard-coded demo values (Robinhood tickers, fake %) → real data
  ["search-real-stocks", `var SNAMES={NVDA:'NVIDIA',TSLA:'Tesla',AAPL:'Apple',META:'Meta Platforms',MSFT:'Microsoft',AMZN:'Amazon',GOOGL:'Alphabet Google',COIN:'Coinbase',SPY:'S&P 500 ETF',QQQ:'Nasdaq 100 ETF'};
    var SCHG={NVDA:8.2,TSLA:-3.1,COIN:5.7,AAPL:1.4,META:2.3,AMZN:-0.9};`, `var SNAMES=window.__V8BRIDGE__.stockNames();
    var SCHG={}; (function(){ var c=window.__V8BRIDGE__.stockChg(); for(var k in c) if(c[k]!=null) SCHG[k]=+Number(c[k]).toFixed(2); })();`],
  ["legal-links-merged", `    ['home','profile'].forEach(function(id){
      var s=document.getElementById(id); if(!s||s.querySelector('.legal-links')) return;`, `    [].forEach(function(id){
      var s=document.getElementById(id); if(!s||s.querySelector('.legal-links')) return;`],
  // Top Movers: more rows (the right column fills the screen height; the list scrolls if space runs out)
  ["movers-more", `var list=EX_SYMS.slice().sort(function(a,b){return Math.abs(chg(b))-Math.abs(chg(a));}).slice(0,6);`, `var list=EX_SYMS.slice().sort(function(a,b){return Math.abs(chg(b))-Math.abs(chg(a));}).slice(0,12);`],
  // Official $COUR pinned first in every token list and in search (bridge.pinOfficial; no-op until the CA is set)
  ["pin-official-lists", `      const list=tokens.filter(t=>t.cat===sec.key && (t.name+t.tick).toLowerCase().includes(q));`, `      const list=window.__V8BRIDGE__.pinOfficial(window.__V8BRIDGE__.secList(tokens,sec.key).filter(t=>(t.name+t.tick).toLowerCase().includes(q)));`],
  ["pin-official-search", `      var res=ranked.slice(0,4).map(function(x){return x.t;});`, `      var res=window.__V8BRIDGE__.pinOfficial(ranked.map(function(x){return x.t;})).slice(0,4);`],
  // Crypto cards were never refreshed after the 7-day history loaded (flat sparkline, 0.00%): tick both rows
  ["crypto-cards-tick", `    document.querySelectorAll('#stkRow .stk-card').forEach(function(c){`, `    document.querySelectorAll('#stkRow .stk-card, #cryRow .stk-card').forEach(function(c){`],
  // Home sections (owner 12 Dec): a token may sit in several sections (bridge.secList uses server ranks);
  // + Market cap (largest first) and Graduation (closest to $60K first, with a real progress bar)
  ["sections-more", `    {key:"graduated",title:"Graduated"}`, `    {key:"mcap",title:"Market cap"},
    {key:"graduating",title:"About to graduate"},
    {key:"graduated",title:"Graduated"}`],
  ["sections-hscroll-key", 'html+=`<div class="hscroll">${list.map(card).join("")}</div>`;', 'html+=`<div class="hscroll" data-sec="${sec.key}">${list.map(card).join("")}</div>`;'],
  ["category-seclist", `    const list=tokens.filter(t=>t.cat===key);`, `    const list=window.__V8BRIDGE__.pinOfficial(window.__V8BRIDGE__.secList(tokens,key)); document.getElementById("category").dataset.sec=key;`],
  ["card-grad-bar", '      ${spark(t.h,pos)}', '      ${spark(t.h,pos)}${window.__V8BRIDGE__.gradBar(t)}'],
  // only real graduation state: "Graduated ✓" badge for graduated tokens (v9 marquee called every token with chg>=0 "graduated")
  ["card-grad-badge", '<span class="badge ${badgeClass[t.badge]}">${t.badge}</span>', '<span class="badge ${badgeClass[t.badge]}">${t.badge==="Graduated"?"Graduated ✓":t.badge}</span>'],
  ["marquee-real-grad", "const line=feed.map(t=>`<span><b>$${t.tick}</b> ${t.chg>=0?'graduated':'launched'} <span class=\"up\">+${Math.abs(t.chg)}%</span></span>`).join(\"\");",
    "const line=feed.map(t=>`<span><b>$${t.tick}</b> ${t.graduated?'graduated':window.__V8BRIDGE__.gradPct(t)+'% to graduation'} <span class=\"${t.chg>=0?'up':'down'}\">${t.chg>=0?'+':'-'}${Math.abs(t.chg)}%</span></span>`).join(\"\");"],
  ["logos-merge", `  // ---------- promo: 3D orbiting stock tokens ----------`,
    `  (function(){ var m=window.__V8BRIDGE__.logoMap(); for(var k in m){ var v=m[k]; LOGOS[k]=v.charAt(0)==='@'?LOGOS[v.slice(1)]:v; } window.__V8BRIDGE__.logoTheme(LOGOS); })();
  // ---------- promo: 3D orbiting stock tokens ----------`],
  // ---- live toasts: v8's random POOL ticker → real indexer events (bridge.onLiveEvent) ----
  ["toast-random", `setTimeout(function tick(){ if(live) show(); setTimeout(tick, 2600+Math.random()*1800); }, 1400);`,
    `window.__V8BRIDGE__.onLiveEvent(function(e){ if(live) show(e); });`],
  // live launch / graduation toasts on EVERY view (v9 hid them off Home: a launcher on Create or a
  // trader on a token page never saw "New launch")
  ["toast-all-views", `      live=(v==='home');`, `      live=true;`],
  // ---- news: no real feed yet → v8's list stays, empty with an honest line (no fake headlines) ----
  ["news-seed", `    for(var i=0;i<14;i++){ pushNews(false); }`,
    // E6: the panel is LIVE TRADES (bridge.liveTrades renders real trades into #newsList)
    `    if(!NEWS_POOL.length) list.innerHTML='<div class="news-empty" style="font:12px/1.5 var(--mono);color:var(--muted);padding:14px 2px">No trades yet. New buys and sells on every market show up here in real time.</div>';
    else for(var i=0;i<14;i++){ pushNews(false); }
    window.__V8BRIDGE__.liveTrades(list);`],
  ["news-head-live", `<span class="news-live"><span class="news-dot"></span>Live News</span>`, `<span class="news-live"><span class="news-dot"></span>Live trades</span>`],
  ["news-head-sub", `<span class="news-sub">Web3 · Stocks</span>`, `<span class="news-sub" id="ltMoving">All markets</span>`],
  ["news-pool", /var NEWS_POOL=\[\n[\s\S]*?\n    \];/, `var NEWS_POOL=window.__V8BRIDGE__.news();`],
  // ---- top movers: real stock prices + 24h change; no random jitter ----
  ["movers-data", /var data=\[\n      \{t:"NVDA",p:142\.30,c:8\.2\}[\s\S]*?\n    \];/, `var data=window.__V8BRIDGE__.movers();`],
  ["movers-jitter", `var i=Math.floor(Math.random()*data.length), d=data[i], dp=(Math.random()-0.5)*0.5;
      d.p=Math.max(1,d.p*(1+dp/100)); d.c=d.c+dp;`,
    `if(!data.length) return;
      var i=Math.floor(Math.random()*data.length), d=data[i], nx=window.__V8BRIDGE__.stockPx()[d.t], nc=window.__V8BRIDGE__.stockChg()[d.t];
      var dp=nx&&d.p?(nx/d.p-1)*100:0; if(nx) d.p=nx; if(nc!=null) d.c=nc;`],
  // ---- wallet: v8's demo wallet starts EMPTY; v8's own adapter gets real bodies (bridge.wallet) ----
  ["w-demo-addr", `addr:'0x7Af3c91e0b2D5a64E8f1C3b9A0d4E6f8215c24b0',`, `addr:'',`],
  ["w-demo-cash", /cash:\{ETH:60\/3200,HYPE:60\/35\}, +\/\/ ~\$60 of ETH[^\n]*/, `cash:{ETH:0,HYPE:0},`],
  // ---- v9 Elysium: HYPE price/24h = real (WHYPE/USDC v3 pool on Elysium), balance via the bridge ----
  ["hype-px", `var HYPE_PX=35;`, `var HYPE_PX=window.__V8BRIDGE__.hypeUsd();`],
  ["hype-row", `bal:W.cash.HYPE||0,px:HYPE_PX,chg:2.1,`, `bal:W.cash.HYPE||0,px:window.__V8BRIDGE__.hypeUsd(),chg:null,`],
  ["eth-row-chg", `bal:W.cash.ETH,px:ETH_PX,chg:1.2,`, `bal:W.cash.ETH,px:window.__V8BRIDGE__.nativeUsd(),chg:null,`],
  // 24h change unknown (no fake number) → "—" in v9's own cell
  ["wl-row-chg", `+'<div class="wl-num hide-m '+(up?'up':'down')+'">'+(up?'+':'')+a.chg.toFixed(1)+'%</div>'`,
    `+(a.chg==null?'<div class="wl-num hide-m">\\u2014</div>':'<div class="wl-num hide-m '+(up?'up':'down')+'">'+(up?'+':'')+a.chg.toFixed(1)+'%</div>')`],
  // ---- v9 network switcher: exact UI; default Robinhood until COUR is live on Elysium, then the
  //      user's saved choice; a pick switches the wallet's chain + asks the approval signature ----
  ["net-default", `var cur='elysium'; try{ var v=localStorage.getItem(KEY); if(NETS[v]) cur=v; }catch(e){}`,
    `var cur=window.__V8BRIDGE__.defaultNet(); try{ var v=localStorage.getItem(KEY); if(NETS[v]&&window.__V8BRIDGE__.netSelectable(v)) cur=v; }catch(e){}`],
  ["net-pick", `if(o){ cur=o.getAttribute('data-k'); try{ localStorage.setItem(KEY,cur); }catch(x){} apply(); close(); try{ if(window.wRefresh) wRefresh(); }catch(x){} return; }`,
    `if(o){ cur=o.getAttribute('data-k'); try{ localStorage.setItem(KEY,cur); }catch(x){} apply(); close(); try{ if(window.wRefresh) wRefresh(); }catch(x){} window.__V8BRIDGE__.onNetChange(cur); return; }`],
  // ---- v9 Oink packs: no pack contract yet → no demo inventory, no fake creator pack, Buy = Soon ----
  ["packs-demo-inv", `INV.starter=2; INV.surge=1;`, `/* COUR: inventory comes from the pack contract once it ships (none yet) */`],
  ["packs-fake-creator", /,\n      \{id:'crewdeg',name:"Hari's Degen Pack"[^\n]*\}/, ``],
  ["packs-buy-soon", `<button class="oc-btn" data-buypack="'+p.id+'">Buy</button>`, `<button class="oc-btn" disabled>Soon</button>`],
  ["packs-publish-soon", `      PACKS.push(pack); PACKBY[pack.id]=pack; INV[pack.id]=0;`,
    `      err.textContent='Publishing packs is coming soon.'; void pack; return;`],
  ["w-demo-log", /log:\[\n      \{type:'in',title:'Received 5 NVDA'[\s\S]*?\n    \]\n  \};/, `log:[]\n  };`],
  ["eon-wallet", /var EON_WALLET=\{\n    connect:function\(via\)[\s\S]*?\n  \};\n  window\.EON_WALLET=EON_WALLET;/,
    `var EON_WALLET=window.__V8BRIDGE__.wallet;\n  window.EON_WALLET=EON_WALLET;`],
  // connect failure: v8 had no .catch (demo never failed) → restore the list + show a friendly line
  ["connect-catch", `        if(W.pending){ var f=W.pending; W.pending=null; setTimeout(f,150); }
      });`, `        if(W.pending){ var f=W.pending; W.pending=null; setTimeout(f,150); }
      }).catch(function(e){
        // failure: spinner STOPS, the error replaces the hint, then "Try again" / "Use another wallet"
        var wt=document.getElementById('cwWait'), sp=wt.querySelector('.cw-spin'), hint=wt.querySelector('span');
        if(sp) sp.style.display='none';
        document.getElementById('cwWaitT').textContent=window.__V8BRIDGE__.friendly(e,'Connecting');
        if(hint) hint.textContent='';
        var acts=document.getElementById('cwFailActs'); if(!acts){ acts=document.createElement('div'); acts.id='cwFailActs'; acts.style.cssText='display:flex;flex-direction:column;gap:10px;width:100%;max-width:280px'; wt.appendChild(acts); }
        acts.innerHTML='<button type="button" class="btn-connect" style="width:100%" data-cwretry>Try again</button><button type="button" style="background:none;border:0;color:var(--muted);font:600 13.5px var(--sans);cursor:pointer;text-decoration:underline" data-cwother>Use another wallet</button>';
        acts.querySelector('[data-cwretry]').onclick=function(){ b.click(); };
        acts.querySelector('[data-cwother]').onclick=function(){ wt.classList.remove('on'); document.getElementById('cwList').style.display=''; };
      });`],
  // every new attempt / reopen starts clean: spinner on, hint back, failure buttons gone
  ["connect-reset", `      document.getElementById('cwWaitT').textContent=via==='Smart wallet'?'Signing you in…':'Connecting to '+via+'…';`,
    `      document.getElementById('cwWaitT').textContent=via==='Smart wallet'?'Signing you in…':'Connecting to '+via+'…';
      (function(){ var wt=document.getElementById('cwWait'), sp=wt.querySelector('.cw-spin'), hint=wt.querySelector('span'), a=document.getElementById('cwFailActs'); if(sp) sp.style.display=''; if(hint) hint.textContent='Approve the request in your wallet, then sign the free approval'; if(a) a.remove(); })();`],
  // ---- token page: real price / stats / about / candles / trades / holders ----
  ["tok-price", `var up=t.chg>=0, mcNum=parseFloat(t.mc)*1e6, price=mcNum/1e9; _tkPrice=price;
    var holders=Math.floor(600+Math.random()*8000);
    var vol=(mcNum*(0.2+Math.random()*0.6)/1e6).toFixed(2)+'M';
    var liq=(mcNum*(0.05+Math.random()*0.15)/1e6).toFixed(2)+'M';`,
    `var up=t.chg>=0, price=window.__V8BRIDGE__.tokenPx(t); _tkPrice=price;
    var _D=window.__V8BRIDGE__.tokenDetail(t), _F=window.__V8BRIDGE__.fmtK;
    var holders=_D?_D.holders:null;
    var vol=_D&&_D.vol24!=null?_F(_D.vol24):'\\u2014';
    var liq=_D&&_D.liq!=null?_F(_D.liq):'\\u2014';`],
  ["tok-stats-holders", `['Holders',holders.toLocaleString()]`, `['Holders',holders==null?'\\u2014':holders.toLocaleString()]`],
  ["tok-stats-dollar", `['24h Volume','$'+vol]`, `['24h Volume',vol==='\\u2014'?vol:'$'+vol]`],
  ["tok-stats-liq", `['Liquidity','$'+liq]`, `['Liquidity',liq==='\\u2014'?liq:'$'+liq]`],
  ["tok-about", `[['Creator',t.addr],['Contract',t.addr],['Total supply','1,000,000,000'],['Pair','ETH / '+t.tick],['Launched',t.age+' ago'],['Creator fee',((t.creatorFee>0?t.creatorFee:1)).toFixed(2)+'%']]`,
    `[['Creator',_D?_D.creator.slice(0,6)+'\\u2026'+_D.creator.slice(-4):'\\u2014'],['Contract',t.addr],['Total supply','1,000,000,000'],['Pair',window.__V8BRIDGE__.dispSym(_D?_D.pair:t.pair)+' / '+t.tick],['Launched',t.age==='now'?'just now':t.age+' ago'],['Creator fee',_D?(_D.feeBps/100).toFixed(2)+'%':'\\u2014']]`],
  ["tok-candles", `_tkPts=tkPoints(cfg[0],_tkUp,cfg[1]);
    _tkCandles=tkGenCandles(cfg[2],_tkUp,cfg[1]*1.3);`,
    `_tkCandles=window.__V8BRIDGE__.tokenCandles(_tkTok,tf); _tkPts=_tkCandles.map(function(k){return k.c;}); void cfg;`],
  ["tok-chart-empty", `function renderChart(burst){var host=document.getElementById("tkChart");if(!host)return;`,
    `function renderChart(burst){var host=document.getElementById("tkChart");if(!host)return;if(!_tkCandles||!_tkCandles.length){var _eh=_tkMode==="candle"?window.tkPriceH()+(_tkInd.vol?56:0)+(_tkInd.rsi?68:0):300;host.innerHTML='<svg viewBox="0 0 800 '+_eh+'" preserveAspectRatio="none" style="width:100%;height:'+_eh+'px;display:block;overflow:visible"></svg><div style="position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;color:var(--muted);font:500 13px var(--sans);pointer-events:none">No trades yet. The chart appears after the first trade.</div>';host.style.position='relative';return;}`],
  ["tok-trades-tab", `which==='holders'?tkGenHolders(_tkTok.tick,12):tkGenTrades(_tkTok.tick,12);`,
    `which==='holders'?window.__V8BRIDGE__.holdersHTML(_tkTok):window.__V8BRIDGE__.tradesHTML(_tkTok);`],
  // ---- price engine: EON_PX = real prices only (no random walk, no catch-up simulation) ----
  ["px-init", `tokens.forEach(function(t){ EON_PX[t.tick]=parseFloat(t.mc)*(/K/i.test(t.mc)?1e3:1e6)/SUPPLY; });`,
    `tokens.forEach(function(t){ EON_PX[t.tick]=window.__V8BRIDGE__.tokenPx(t); });`],
  ["px-new-token", `if(!EON_PX[t.tick]) EON_PX[t.tick]=parseFloat(t.mc)*(/K/i.test(t.mc)?1e3:1e6)/SUPPLY||0.0001;`,
    `if(!EON_PX[t.tick]) EON_PX[t.tick]=window.__V8BRIDGE__.tokenPx(t);`],
  ["px-step", `else if(window.EON_SIM&&EON_SIM.dt) pxStep(t,dt);`, `else { var _rp=window.__V8BRIDGE__.tokenPx(t); if(_rp) EON_PX[t.tick]=_rp; }`],
  ["px-catchup", `gap=Math.min(gap||0,30*86400); if(!(gap>60)) return null;`, `return null; /* COUR: no simulated catch-up */`],
  // ---- order modal Confirm: real transaction (bridge.trade) instead of crediting fake balances ----
  ["ord-confirm", /    var s=ordState\(\), t=s\.t, msg, sub;\n    if\(s\.waiting\)\{[\s\S]*?renderTokOrders\(\); \},1400\);\n  \};/,
    `    var s=ordState(), t=s.t, msg, sub, go=document.getElementById('ocGo');
    if(go.disabled) return;
    // COUR: limit / range orders have no on-chain backend yet → no fake order is placed
    if(s.waiting){ var g0=go.textContent; go.textContent='Limit and range orders are coming soon'; go.disabled=true; setTimeout(function(){ go.disabled=false; go.textContent=g0; },2600); return; }
    var go0=go.textContent; go.disabled=true;
    window.__V8BRIDGE__.trade({tok:t,side:s.sell?'sell':'buy',payKey:s.a.key,amount:s.amt,tokens:s.tq,onPhase:function(p){ go.textContent=window.__V8BRIDGE__.phaseText(p); }}).then(function(r){
      go.disabled=false; go.textContent=go0;
      W.vol+=s.usd;
      log({type:s.sell?'out':'in',title:(s.sell?'Sold ':'Bought ')+ordQtyFmt(s.tq)+' '+TL(t),sub:(s.sell?'for ':'with ')+qty(s.amt,4)+' '+s.a.sym,amt:(s.sell?'+':'-')+qty(s.amt,4)+' '+s.a.sym});
      msg=(s.sell?'Sold ':'Bought ')+ordQtyFmt(s.tq)+' '+TL(t); sub=(s.sell?'received ':'paid ')+qty(s.amt,4)+' '+s.a.sym+' · '+usd(s.usd);
      document.getElementById('ocBody').style.display='none';
      if(window.eonSfx) eonSfx('ok');
      document.getElementById('ocSmsg').textContent=msg; document.getElementById('ocSsub').textContent=sub;
      document.getElementById('ocSuccess').classList.add('on');
      clearTimeout(window._ordCloseT); window._ordCloseT=setTimeout(function(){ closeOrdModal(); document.getElementById('ordAmt').value=''; refreshAll(); ordCalc(); renderTokOrders(); },1400);
    }).catch(function(e){ window.__V8BRIDGE__.showErr(go,e,s.sell?'Sell':'Buy'); go.disabled=false; go.textContent=go0; });
  };`],
  // fake "live" trade rows every 2.3 s → none (real new trades re-render the list via the bridge poll)
  ["tok-fake-live-trades", `var list=document.getElementById('tkTradeList');if(!list)return;var buy=Math.random()>0.45;`,
    `var list=document.getElementById('tkTradeList');if(!list||window.__V8BRIDGE__)return;var buy=Math.random()>0.45;`],
  // sell after a % button: "tokens sold" = the exact amount it filled (public/v8/ux.js B.exactTokens),
  // so realtime price ticks can't turn a 100% sell into "Not enough"
  ["ord-exact-tq", `var short=W.connected&&(sell?tq>have+1e-9:amt>a.bal+1e-9);`,
    `var exq=sell&&window.__V8BRIDGE__.exactTokens?window.__V8BRIDGE__.exactTokens(t):null; if(exq!=null) tq=exq;\n    var short=W.connected&&(sell?tq>have+1e-9:amt>a.bal+1e-9);`],
  // the Home token array, so the bridge's chain feed can add a just-launched token (no reload, no indexer)
  ["tokens-live", `const tokens = window.__V8BRIDGE__.tokens();`, `const tokens = window.__V8BRIDGE__.tokens(); window.__courTokens = tokens;`],
  // dead v9 demo widgets (their #pvList / #llList hosts are not in the page, so they never ran):
  // removed so no demo names or random numbers ship in the bundle (go-live 13 Dec)
  ["mock-pair-volume", /\n  \/\/ ---------- pair volume by quote asset \(mock; swap for indexer\) ----------\n  \(function\(\)\{[\s\S]*?\n  \}\)\(\);\n/, `\n`],
  ["mock-live-launches", /\n  \/\/ ---------- live launches feed \(mock; swap for factory events\) ----------\n  \(function\(\)\{[\s\S]*?\n  \}\)\(\);\n/, `\n`],
  // favicon (v8 had none → browsers request /favicon.ico → 404)
  // wallet connect popups (Bitget, MetaMask…) read these: name + a real PNG icon (#12)
  ["favicon", `<title>COUR Launchpad</title>`, `<title>COUR — Launch tokens paired with stocks &amp; crypto on Elysium</title>
<meta name="application-name" content="COUR">
<meta name="apple-mobile-web-app-title" content="COUR">
<!--OG-->
<meta name="description" content="Launch tokens paired with stocks &amp; crypto. Bonding curve → Uniswap v4, LP burned at graduation.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="COUR">
<meta property="og:url" content="https://cour.fun/">
<meta property="og:title" content="COUR — Token launchpad on Elysium">
<meta property="og:description" content="Launch tokens paired with stocks &amp; crypto. Bonding curve → Uniswap v4, LP burned at graduation.">
<meta property="og:image" content="https://cour.fun/og/cour-og.png?v=2">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="COUR — launch tokens paired with stocks &amp; crypto on Elysium">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@courdotfun">
<meta name="twitter:title" content="COUR — Token launchpad on Elysium">
<meta name="twitter:description" content="Launch tokens paired with stocks &amp; crypto. Bonding curve → Uniswap v4, LP burned at graduation.">
<meta name="twitter:image" content="https://cour.fun/og/cour-og.png?v=2">
<meta name="twitter:image:alt" content="COUR — launch tokens paired with stocks &amp; crypto on Elysium">
<!--/OG-->
<meta name="theme-color" content="#060907">
<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">
<link rel="icon" href="/cour-mark.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
<link rel="manifest" href="/manifest.webmanifest">`],
  // route fee label: v8's simulated dynamic fee → the token's real creator fee (bps from the indexer)
  ["tok-fee-real", `function tokFee(t){ var f=t.creatorFee>0?t.creatorFee/100:(t.cat==='new'?0.01:(t.cat==='trending'?0.006:0.003)); return f*(1+dynX(t.tick))+(marketOpen().open?0:CLOSED_EXTRA); }`,
    `function tokFee(t){ return (t.creatorFee>0?t.creatorFee:0)/100; }`],
  // ---- K5 risk popup: v8's own gate, with the 3 eligibility attestations (no geo-blocking) ----
  ["risk-key", `var KEY='cour-risk-ok-v1';`, `var KEY='cour-risk-ok-v2'; // v2: attestations (decision K5) — everyone re-attests`],
  ["risk-attest", `    var chk=document.createElement('label'); chk.className='lg-chk'; chk.innerHTML='<input type="checkbox" id="lgChk"><span>I understand the risks, I am of legal age, and I will only use COUR where it is allowed for me.</span>';
    var go=btn('Continue',null,function(){ try{ localStorage.setItem(KEY,'1'); }catch(e){} OV.dataset.lock=''; close(); }); go.disabled=true;
    chk.querySelector('input').onchange=function(){ go.disabled=!this.checked; };`,
    `    var ATTEST=['I am not a citizen or resident of the United States, and I will not buy stock tokens as one.','I am not located in, or a resident of, a sanctioned country or region.','I understand the risks, I am of legal age, and I am responsible for following the laws of my country.'];
    var chks=ATTEST.map(function(txt,i){ var l=document.createElement('label'); l.className='lg-chk'; l.innerHTML='<input type="checkbox" id="lgChk'+(i||'')+'"><span>'+txt+'</span>'; return l; });
    var go=btn('Continue',null,function(){ try{ localStorage.setItem(KEY,'1'); }catch(e){} OV.dataset.lock=''; close(); }); go.disabled=true;
    chks.forEach(function(l){ l.querySelector('input').onchange=function(){ go.disabled=!chks.every(function(x){ return x.querySelector('input').checked; }); }; });
    var chk=document.createDocumentFragment(); chks.forEach(function(l){ chk.appendChild(l); });`],
  // ---- create: real launch (IPFS → optional ETH→pair swap → factory.createToken) ----
  // pairs = the factory's launchable pair assets on this chain (not a fixed list of 9 stocks)
  ["ct-pairs", `    ['ctPair','ctFee','ctLinkWeb','ctLinkX','ctLinkTg','ctLinkDc'].forEach(function(id){`,
    `    window.__V8BRIDGE__.fillPairs(document.getElementById('ctPair'));
    ['ctPair','ctFee','ctLinkWeb','ctLinkX','ctLinkTg','ctLinkDc'].forEach(function(id){`],
  // honest step label: at launch the token opens on its bonding curve; the pool (and LP burn) comes at graduation
  ["ct-step-label", `<b></b>Creating pool and burning liquidity</div>`, `<b></b>Opening the bonding curve</div>`],
  ["ct-deploy", /      fakeDeploy\(function\(\)\{\n[\s\S]*?\n      \}\);\n    \};\n    document\.getElementById\('ctView'\)\.onclick/,
    `      var btn0=btn.textContent, fee=parseFloat(document.getElementById('ctFee').value)||1;
      var links=(function(){ var o={},m={web:'ctLinkWeb',x:'ctLinkX',tg:'ctLinkTg',dc:'ctLinkDc'}; for(var k in m){ var v=(document.getElementById(m[k]).value||'').trim(); if(v){ o[k]=/^https?:\\/\\//i.test(v)?v:'https://'+v; } } return o; })();
      steps.classList.add('on'); btn.disabled=true; btn.textContent='Deploying\\u2026';
      window.__V8BRIDGE__.launch({name:name,tick:tick,pair:pair,buyEth:buy,desc:desc,logo:logo,feePct:fee,links:links,stepAnchor:btn},function(i,cls){ stepState(i,cls); }).then(function(r){
        var tk=r.tok;
        tokens.unshift(tk); render(); lastTick=tick; if(window.eonSfx) eonSfx('launch');
        if(window.pushToast) window.pushToast({cat:'newtoken',tick:tick,logo:logo,msg:'New launch: <b>$'+tick+'</b>'});
        form.style.display='none'; done.classList.add('on'); btn.disabled=false; btn.textContent=btn0;
        document.getElementById('ctDoneImg').src=logo;
        document.getElementById('ctDoneName').textContent=name+' ($'+tick+') is live';
        document.getElementById('ctDoneSub').textContent='Paired with '+window.__V8BRIDGE__.dispSym(pair)+' \\u00b7 '+tk.addr;
        document.getElementById('ctDoneChips').innerHTML='<span>Creator fee '+tk.creatorFee+'%</span><span>'+Object.keys(tk.links).length+' link'+(Object.keys(tk.links).length===1?'':'s')+'</span>';
      }).catch(function(e){
        if(window.eonSfx) eonSfx('fail');
        steps.classList.remove('on'); [0,1,2,3].forEach(function(i){ stepState(i,null); });
        window.__V8BRIDGE__.showErr(btn,e,'Launch'); btn.disabled=false; btn.textContent=btn0;
      });
    };
    document.getElementById('ctView').onclick`],
  // ---- footer (owner request 2026-12-11; v9 has none): 4 columns in v9's own tokens/type ----
  ["footer", `\n</main>\n`, `\n<footer class="cf" id="courFoot">
  <div class="cf-cols">
    <div class="cf-col"><b>COUR</b>
      <a href="/" data-cfv="home">Explore</a><a href="/create" data-cfv="create">Launch a token</a><a href="/" data-cfswap>Swap</a><a href="/profile" data-cfv="profile">Portfolio</a><a href="/docs/fees">Fees</a><a href="/docs/holder-rewards#buyback">Buyback</a><a href="/roadmap">Roadmap</a></div>
    <div class="cf-col"><b>Products</b>
      <a href="/docs/how-cour-works">COUR tokens</a><a href="/docs/stock-tokens">Stock tokens</a><a href="/pools" data-cfv="pools">Earn / Pools</a></div>
    <div class="cf-col"><b>Learn</b>
      <a href="/docs/how-cour-works">How COUR works</a><a href="/docs/robinhood-chain" data-rh>Getting on Robinhood Chain</a><a href="/docs/elysium">Getting on Elysium</a><a href="/docs/launching">Launching a token</a><a href="/docs/fees">Fees explained</a><a href="/docs/holder-rewards">Holder rewards</a><a href="/docs/cour">$COUR</a></div>
    <div class="cf-col"><b>Build</b>
      <a href="/docs/api">Public API</a><a href="/docs/contracts">Contracts</a><span class="cf-soon">Builder programme <i>Soon</i></span></div>
  </div>
  <div class="cf-bar"><span class="cf-left">COUR · Uniswap v4 · LP burned at graduation</span><span class="cf-right"><span>© 2026 COUR</span><span class="cf-social" id="cfSocial"></span><span class="cf-legal"><a href="#" data-lg="terms">Terms</a><i>·</i><a href="#" data-lg="privacy">Privacy</a><i>·</i><a href="#" data-lg="risk">Risk</a></span><a class="cf-mail" href="mailto:courdotfun@gmail.com">courdotfun@gmail.com</a></span></div>
  <p class="cf-note">Trading tokens is risky and you can lose what you put in. Stock tokens are not shares: price exposure only, no ownership, dividends or voting rights. Nothing here is financial advice.</p>
</footer>
<style id="cour-foot-css">
.cf{margin:56px auto 0;max-width:1240px;padding:28px 24px 120px;border-top:1px solid var(--border);color:var(--muted);font:500 13.5px/1.5 var(--sans)}
.cf-cols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px}
.cf-col{display:flex;flex-direction:column;gap:9px;min-width:0}
.cf-col b{color:var(--text);font:800 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;margin-bottom:4px}
.cf a{color:var(--muted);text-decoration:none;transition:color .15s}.cf a:hover{color:var(--lime)}
.cf-soon i{font-style:normal;font:700 10px var(--mono);color:var(--lime);border:1px solid var(--lime);border-radius:999px;padding:1px 7px;margin-left:6px}
.cf-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 22px;justify-content:space-between;margin-top:28px;padding:16px 0 0;border:0;border-top:1px solid var(--border);border-radius:0;background:none;font:600 13px var(--sans)}
.cf-right{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}.cf-legal{display:inline-flex;gap:6px;align-items:center}.cf-legal i{font-style:normal;opacity:.6}.cf-social{display:inline-flex;gap:12px;align-items:center}.cf-social a{display:inline-grid;place-items:center}
.cf-social{display:flex;gap:14px}
.cf-note{margin:12px 0 0;font-size:13px;line-height:1.5;opacity:.85;max-width:none}
body.theme-light .cf a:hover{color:var(--text);text-decoration:underline}
body.theme-cartoon .cf{border-top:2.5px solid var(--ink,#14161a)}
#vfCard,.cw-opt[data-w="Smart wallet"]{display:none!important}
.pl-apy,.pl-stats,.pl-earn,#plHours{display:none!important}
#plGrid:empty::after{content:"No pools yet. A token gets its Uniswap v4 pool when it graduates from its bonding curve; it will be listed here.";grid-column:1/-1;display:block;padding:18px;border:1px dashed var(--border);border-radius:14px;color:var(--muted);font:500 14px/1.5 var(--sans)}
.cour-step{font:700 12px var(--mono);color:var(--lime);margin:8px 0 6px;text-align:center;letter-spacing:.02em}.cour-err{color:#f87171;font:600 12.5px/1.4 var(--sans);margin-top:8px;text-align:center}
.mv-logo,.sx-logo,.wl-logo,.pl-stock,.pl-mini,.ocoin,.card-top .ava[style*="#fff"],.ll-sub img{background:var(--logo-bg)!important;box-shadow:0 0 0 1px var(--logo-border)}
@media(min-width:1024px){.cf{max-width:none;margin:36px 22px 0;padding:30px 0 104px;font-size:15px}.cf-cols{padding:0 4px}.cf-cols{gap:32px}.cf-col{gap:12px}.cf-col b{font-size:13.5px;margin-bottom:6px}.cf-bar{font-size:13px;margin-top:32px}.cf-note{font-size:13px;max-width:none}}
@media(max-width:820px){.cf{padding:24px 18px calc(120px + env(safe-area-inset-bottom))}.cf-cols{grid-template-columns:repeat(2,minmax(0,1fr));gap:22px 16px}}
</style>
<script id="cour-foot-js">
(function(){
  var S=(window.__V8DATA__&&window.__V8DATA__.social)||{}, h=document.getElementById('cfSocial');
  var XI='<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23 22h-6.1l-4.8-6.3L6.6 22H3.5l7.3-8.3L1 2h6.2l4.4 5.8L18.9 2Zm-1.1 18h1.7L6.3 3.9H4.5L17.8 20Z"/></svg>';
  var DI='<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18 18 0 0 0-5.5 0L8.7 3a19.6 19.6 0 0 0-4.9 1.5C.7 9.1-.2 13.6.3 18a19.8 19.8 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14 14 0 0 0 11.8 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.7 19.7 0 0 0 6-3c.6-5.1-.8-9.6-3.5-13.6ZM8.1 15.3c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Zm7.8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Z"/></svg>';
  if(h){ if(S.x) h.innerHTML+='<a href="'+S.x+'" target="_blank" rel="noopener" aria-label="COUR on X">'+XI+'</a>'; if(S.discord) h.innerHTML+='<a href="'+S.discord+'" target="_blank" rel="noopener" aria-label="COUR on Discord">'+DI+'</a>'; }
  document.addEventListener('click',function(e){ var l=e.target.closest&&e.target.closest('#courFoot [data-lg]'); if(l&&window.lgDoc){ e.preventDefault(); lgDoc(l.getAttribute('data-lg')); } });
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('#courFoot a'); if(!a) return;
    if(a.hasAttribute('data-cfswap')&&window.openWModal){ e.preventDefault(); openWModal('swap'); return; }
    var v=a.getAttribute('data-cfv'); if(v&&window.showView){ e.preventDefault(); showView(v); scrollTo(0,0); }
  });
})();
</script>
</main>\n`],
  // chart pointer handlers (hover / drag / wheel) on an EMPTY real chart: v9 only checks !_tkCandles
  ["chart-empty-guard", `if(_tkMode!=='candle'||!_tkCandles)return;`, `if(_tkMode!=='candle'||!_tkCandles||_tkCandles.length<2)return;`, "all"],
  // Oink chat official links: X / Discord from server env (footer uses the same), Docs = /docs.
  // Telegram / support / email stay "soon" until the owner gives real ones.
  ["official-links", `x:{label:'X (Twitter)',url:''}, telegram:{label:'Telegram',url:''}, discord:{label:'Discord',url:''},
      docs:{label:'Docs',url:''},`, `x:{label:'X (Twitter)',url:((window.__V8DATA__||{}).social||{}).x||''}, telegram:{label:'Telegram',url:''}, discord:{label:'Discord',url:((window.__V8DATA__||{}).social||{}).discord||''},
      docs:{label:'Docs',url:'/docs'},`],
  // forbidden claims (docs/V8_PORT_MAP.md "Copy changes")
  ["stock-backing-stat", `['Type','Stock token'],['Backing','1:1 share'],`, `['Type',window.__V8BRIDGE__.isCrypto(s)?'Crypto token':'Stock token'],`],
  ["stock-desc", `is a tokenized debt security on '+courNet()+'. It tracks the price of the stock 1:1. It is not a share: no ownership`,
    `is a '+(window.__V8BRIDGE__.isCrypto(s)?'crypto token on '+courNet()+', traded on Uniswap v4. Prices move fast and you can lose what you put in. It gives no ownership':'stock token on '+courNet()+'. It is not a share: price exposure only, no ownership')+'`],
  ["stock-backing-about", `['Pair','ETH / '+s],['Backing','1:1 share'],`, `['Pair',((window.courCur&&window.courCur()==='elysium')?'HYPE':'ETH')+' / '+s],`],
  ["profile-licensed", `<li>Stock tokens are issued by licensed partners and track the real share price.</li>`,
    `<li>Stock tokens are not shares: price exposure only, no ownership or voting rights.</li>`],
  ["chat-what-is-cour", `trade tokens and stock tokens 24/7 with no broker, and earn fees by adding liquidity."`,
    `trade tokens and stock tokens 24/7 on-chain, straight from your wallet. New tokens trade on a bonding curve until they graduate to a Uniswap v4 pool."`],
  ["chat-stock-token", `a:"A stock token tracks the price of a real stock, like NVDA or TSLA, 1:1. It sits in your wallet, trades 24/7, and you can grab a small amount, no broker account needed. The price comes from on-chain pools.`,
    `a:"A stock token gives on-chain price exposure to a stock, like NVDA. It sits in your wallet, trades 24/7, and you can grab a small amount. The price comes from on-chain pools.`],
  ["token-desc-generic", /document\.getElementById\('tkDesc'\)\.textContent=t\.name\+' \(\$'\+t\.tick\+'\) is a tokenized asset trading 24\/7 on '\+courNet\(\)\+' \\u2014 no broker, no market hours, settled fully on-chain\.';/,
    // the creator's own description (launch metadata) or nothing — never generic copy
    `document.getElementById('tkDesc').textContent=(_D&&_D.desc)||'';`],
  ["stock-card-1to1", `:'Tokenized · 1:1 share')`, `:(window.__V8BRIDGE__.isCrypto(s)?'Crypto':'Stock token'))`],
  ["stock-row-note", `<b>Stock tokens are not shares.</b> They are tokenized debt securities issued by a third party: price exposure only, no ownership or voting rights.`,
    `<b>Stock tokens are not shares.</b> Price exposure only: no ownership, dividends or voting rights.`],
  ["risk-debt-securities", `They are tokenized debt securities issued by a third party. You get price exposure only: no ownership, no voting rights. Redemption and availability depend on the issuer.`,
    `You get price exposure only: no ownership, dividends or voting rights. Availability depends on the issuer and your country.`],
  // stock ticker: a symbol that arrives after load (stocks refresh every 30 s) has no EX.hist yet → build it
  // on first use instead of throwing "reading 'length'" every second
  ["ex-hist-lazy-mark", `function mark(s){ var h=EX.hist[s]; return`, `function mark(s){ var h=EX.hist[s]||(EX.hist[s]=window.__V8BRIDGE__.stockHist(s)); return`],
  ["ex-hist-lazy-chg", `if(c!=null) return c; var h=EX.hist[s];`, `if(c!=null) return c; var h=EX.hist[s]||(EX.hist[s]=window.__V8BRIDGE__.stockHist(s));`],
  ["ex-hist-lazy-spark", `function stockSpark(s){ var h=EX.hist[s], pts`, `function stockSpark(s){ var h=EX.hist[s]||(EX.hist[s]=window.__V8BRIDGE__.stockHist(s)), pts`],
  // Crypto / Stock cards: the line = 5-minute closes (bridge.spark5m, realtime); hourly history only as fallback
  ["spark-5m-stocks", `function stockSpark(s){ var h=EX.hist[s]||`, `function stockSpark(s){ var _h5=window.__V8BRIDGE__.spark5m&&window.__V8BRIDGE__.spark5m(s); if(_h5) return spark(_h5,chg(s)>=0); var h=EX.hist[s]||`],
  ["ex-hist-lazy-tick", `EX_SYMS.forEach(function(s){ var h=EX.hist[s], p=`, `EX_SYMS.forEach(function(s){ var h=EX.hist[s]||(EX.hist[s]=window.__V8BRIDGE__.stockHist(s)), p=`],
  // ---- token / stock chart on TradingView Lightweight Charts (public/v8/chart-lwc.js); v9's SVG chart
  // stays only as the fallback when the library did not load
  ["lwc-scripts", `<script src="/v8/bridge.js"></script>`, `<script src="/v8/bridge.js"></script>
<script>document.documentElement.classList.add("lwc-pending");</script>
<script src="/v8/vendor/lightweight-charts-5.4.0.js" defer onerror="document.documentElement.classList.remove('lwc-pending')"></script>
<script src="/v8/chart-lwc.js" defer></script>`], // defer: the chart library never holds the first paint (black screen on a cold load)
  ["lwc-render", `function renderChart(burst){var host=document.getElementById("tkChart");if(!host)return;`, `function renderChart(burst){if(window.courLwc&&window.courLwc.draw())return;var host=document.getElementById("tkChart");if(!host)return;`],
  ["lwc-css", `  .tk-draws,.tk-inds{display:none!important}`, `  .tk-draws,.tk-inds{display:none!important}
  #token.lwc-on #tkChartWrap{display:none}
  .lwc-pending #tkChartWrap{visibility:hidden}
  .tk-lwc{position:relative;width:100%;margin-top:6px}
  .tk-lwc-legend{position:absolute;left:8px;top:4px;z-index:3;font:600 11px var(--mono);color:var(--text);pointer-events:none;display:none;white-space:nowrap}
  .tk-lwc-legend .m{color:var(--muted);font-weight:500}
  .tk-lwc-empty{position:absolute;inset:0;display:none;align-items:center;justify-content:center;text-align:center;padding:0 16px;color:var(--muted);font:500 13px var(--sans);pointer-events:none;z-index:2}
  .tk-lwc-credit{font:500 10.5px var(--sans);color:var(--muted);text-align:right;margin:4px 2px 0}
  .tk-lwc-credit a{color:inherit;text-decoration:underline}`],
  // first paint: Home's token rows are drawn by v9's script at the end of an ~800 KB page (seconds on a slow
  // phone) — until then the area was an empty black block ("kedip hitam"). Theme-coloured card skeletons
  // sit there instead; v9's render() replaces them (#sections.innerHTML).
  ["home-skeleton", `<div id="sections"></div>`, `<div id="sections"><div class="sk-wrap" aria-hidden="true"><div class="row-head"><i class="sk sk-h"></i></div><div class="hscroll sk-row"><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div></div><div class="row-head"><i class="sk sk-h"></i></div><div class="hscroll sk-row"><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div><div class="card sk-card"><div class="sk-top"><i class="sk sk-ava"></i><div><i class="sk sk-l1"></i><i class="sk sk-l2"></i></div></div><i class="sk sk-mc"></i><i class="sk sk-sp"></i><i class="sk sk-ft"></i></div></div></div></div>`],
  ["home-skeleton-css", `  .tk-draws,.tk-inds{display:none!important}`, `  .tk-draws,.tk-inds{display:none!important}
  .sk-wrap .sk{display:block;background:var(--surface-2);border-radius:8px;opacity:.6;animation:skPulse 1.3s ease-in-out infinite}
  @keyframes skPulse{50%{opacity:.28}}
  .sk-wrap .sk-h{width:150px;height:22px}
  .sk-wrap .sk-card{min-height:190px;display:flex;flex-direction:column;gap:12px;pointer-events:none}
  .sk-wrap .sk-top{display:flex;gap:10px;align-items:center}
  .sk-wrap .sk-ava{width:44px;height:44px;border-radius:12px;flex:none}
  .sk-wrap .sk-l1{width:96px;height:13px;margin-bottom:7px}
  .sk-wrap .sk-l2{width:58px;height:10px}
  .sk-wrap .sk-mc{width:84px;height:20px;margin-top:6px}
  .sk-wrap .sk-sp{width:100%;height:40px}
  .sk-wrap .sk-ft{width:60%;height:10px}
  @media (prefers-reduced-motion:reduce){.sk-wrap .sk{animation:none}}`],
];

const applied = [];
for (const [name, find, rep, mode] of SEAMS) {
  let n = 0;
  if (mode === "all") { // same line repeated in v9 (each copy gets the same fix); must exist ≥1
    n = html.split(find).length - 1;
    if (n < 1) { console.error(`seam "${name}" matched 0 times`); process.exit(1); }
    html = html.split(find).join(rep); applied.push(`${name}×${n}`); continue;
  }
  if (find instanceof RegExp) {
    const g = new RegExp(find.source, find.flags.includes("g") ? find.flags : find.flags + "g");
    n = (html.match(g) || []).length;
    if (n === 1) html = html.replace(find, () => rep); // function: no $-pattern expansion
  } else {
    n = html.split(find).length - 1;
    if (n === 1) html = html.replace(find, () => rep);
  }
  if (n !== 1) {
    console.error(`seam "${name}" matched ${n} times (must be exactly 1)`);
    process.exit(1);
  }
  applied.push(name);
}

// ---- inline images → cached files. doc.html is served no-store (real data injected per request), so
// ~580 KB of base64 images were downloaded on EVERY visit. Each one ≥ 1.5 KB becomes
// /v8/img/<sha1-16>.<ext> (immutable cache, next.config.mjs) — same bytes, same pixels. Kept inline:
// the company-logo map (LOGOS {"AAPL":"data:…"}) because bridge.onDark recolours those base64 SVGs in place.
const imgDir = join(outDir, "img");
mkdirSync(imgDir, { recursive: true });
const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/svg+xml": "svg", "image/webp": "webp", "image/gif": "gif" };
const made = new Set();
let movedKB = 0;
html = html.replace(/data:(image\/(?:png|jpeg|svg\+xml|webp|gif));base64,([A-Za-z0-9+/=]+)/g, (all, mime, b64, at) => {
  if (all.length < 1500) return all;
  if (/"[A-Z]{2,6}":"$/.test(html.slice(at - 10, at))) return all; // LOGOS map entry (onDark)
  const bytes = Buffer.from(b64, "base64");
  const name = createHash("sha1").update(bytes).digest("hex").slice(0, 16) + "." + EXT[mime];
  if (!made.has(name)) { writeFileSync(join(imgDir, name), bytes); made.add(name); }
  movedKB += all.length / 1024;
  return "/v8/img/" + name;
});
for (const f of readdirSync(imgDir)) if (!made.has(f)) rmSync(join(imgDir, f)); // stale hashes from older runs
console.log(`inline images → /v8/img: ${made.size} files, ${movedKB.toFixed(0)} KB out of doc.html`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "doc.html"), html);
console.log(`v8 doc: ${(html.length / 1024).toFixed(0)} KB, seams: ${applied.join(", ")}`);
