// Copy design/cour-v8.html into app/public/v8/doc.html VERBATIM, except for the named SEAMS
// below (docs/V8_PORT_MAP.md). Each seam must match exactly once or the script fails, so a
// v8 update can never silently drop a seam. Next serves this document (app/v8doc/route.ts);
// only fake data is swapped for real data (public/v8/bridge.js + window.__V8DATA__).
// Run: node scripts/extract-v8-doc.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const src = join(root, "..", "design", "cour-v8.html");
const outDir = join(root, "public", "v8");
let html = readFileSync(src, "utf8").replace(/\r\n/g, "\n"); // seams are written with LF

/** [name, find, replace] — find is an exact string (or RegExp with a single match). */
const SEAMS = [
  // server-injected real data + the bridge, before any v8 script runs
  ["inject-head", `<head><script>window.__initHash=location.hash||"";</script>`,
    `<head><script>window.__initHash=location.hash||"";</script>\n<!--V8DATA-->\n<script src="/v8/bridge.js"></script>`],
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
  ["top-users-empty", `var host=document.getElementById('topUsers'); if(!host) return;
      var top=U[0].v;`, `var host=document.getElementById('topUsers'); if(!host) return;
      if(!U.length){ host.innerHTML='<div class="row-head"><h2>Top users <span class="rh-count">24h</span></h2></div><div class="pf-empty">No trades in the last 24h yet.</div>'; return; }
      var top=U[0].v;`],
  // ---- live toasts: v8's random POOL ticker → real indexer events (bridge.onLiveEvent) ----
  ["toast-random", `setTimeout(function tick(){ if(live) show(); setTimeout(tick, 2600+Math.random()*1800); }, 1400);`,
    `window.__V8BRIDGE__.onLiveEvent(function(e){ if(live) show(e); });`],
  // ---- news: no real feed yet → v8's list stays, empty with an honest line (no fake headlines) ----
  ["news-seed", `    for(var i=0;i<14;i++){ pushNews(false); }`,
    `    if(!NEWS_POOL.length) list.innerHTML='<div class="news-empty" style="font:12px/1.5 var(--mono);color:var(--muted);padding:14px 2px">No live news yet. Headlines will appear here once a real news feed is connected.</div>';
    else for(var i=0;i<14;i++){ pushNews(false); }`],
  ["news-pool", /var NEWS_POOL=\[\n[\s\S]*?\n    \];/, `var NEWS_POOL=window.__V8BRIDGE__.news();`],
  ["news-tick", `    setInterval(function(){ pushNews(true); },5000);`, `    if(NEWS_POOL.length) setInterval(function(){ pushNews(true); },5000);`],
  // ---- top movers: real stock prices + 24h change; no random jitter ----
  ["movers-data", /var data=\[\n      \{t:"NVDA",p:142\.30,c:8\.2\}[\s\S]*?\n    \];/, `var data=window.__V8BRIDGE__.movers();`],
  ["movers-jitter", `var i=Math.floor(Math.random()*data.length), d=data[i], dp=(Math.random()-0.5)*0.5;
      d.p=Math.max(1,d.p*(1+dp/100)); d.c=d.c+dp;`,
    `if(!data.length) return;
      var i=Math.floor(Math.random()*data.length), d=data[i], nx=window.__V8BRIDGE__.stockPx()[d.t], nc=window.__V8BRIDGE__.stockChg()[d.t];
      var dp=nx&&d.p?(nx/d.p-1)*100:0; if(nx) d.p=nx; if(nc!=null) d.c=nc;`],
  // ---- wallet: v8's demo wallet starts EMPTY; v8's own adapter gets real bodies (bridge.wallet) ----
  ["w-demo-addr", `addr:'0x7Af3c91e0b2D5a64E8f1C3b9A0d4E6f8215c24b0',`, `addr:'',`],
  ["w-demo-cash", `cash:{ETH:60/3200},   // ~$60 of ETH (at $3,200)`, `cash:{ETH:0},`],
  ["w-demo-log", /log:\[\n      \{type:'in',title:'Received 5 NVDA'[\s\S]*?\n    \]\n  \};/, `log:[]\n  };`],
  ["eon-wallet", /var EON_WALLET=\{\n    connect:function\(via\)[\s\S]*?\n  \};\n  window\.EON_WALLET=EON_WALLET;/,
    `var EON_WALLET=window.__V8BRIDGE__.wallet;\n  window.EON_WALLET=EON_WALLET;`],
  // connect failure: v8 had no .catch (demo never failed) → restore the list + show a friendly line
  ["connect-catch", `        if(W.pending){ var f=W.pending; W.pending=null; setTimeout(f,150); }
      });`, `        if(W.pending){ var f=W.pending; W.pending=null; setTimeout(f,150); }
      }).catch(function(e){
        document.getElementById('cwWaitT').textContent=window.__V8BRIDGE__.friendly(e,'Connecting');
        setTimeout(function(){ document.getElementById('cwWait').classList.remove('on'); document.getElementById('cwList').style.display=''; },2200);
      });`],
  // forbidden claims (docs/V8_PORT_MAP.md "Copy changes")
  ["stock-backing-stat", `['Type','Stock token'],['Backing','1:1 share'],`, `['Type','Stock token'],`],
  ["stock-desc", `is a tokenized debt security on '+courNet()+'. It tracks the price of the stock 1:1. It is not a share: no ownership`,
    `is a stock token on '+courNet()+'. It is not a share: price exposure only, no ownership`],
  ["stock-backing-about", `['Pair','ETH / '+s],['Backing','1:1 share'],`, `['Pair','ETH / '+s],`],
  ["profile-licensed", `<li>Stock tokens are issued by licensed partners and track the real share price.</li>`,
    `<li>Stock tokens are not shares: price exposure only, no ownership or voting rights.</li>`],
  ["chat-what-is-cour", `trade tokens and stock tokens 24/7 with no broker, and earn fees by adding liquidity."`,
    `trade tokens and stock tokens 24/7 on-chain, straight from your wallet. New tokens trade on a bonding curve until they graduate to a Uniswap v4 pool."`],
  ["chat-stock-token", `a:"A stock token tracks the price of a real stock, like NVDA or TSLA, 1:1. It sits in your wallet, trades 24/7, and you can grab a small amount, no broker account needed. The price comes from on-chain pools.`,
    `a:"A stock token gives on-chain price exposure to a stock, like NVDA. It sits in your wallet, trades 24/7, and you can grab a small amount. The price comes from on-chain pools.`],
  ["token-desc-generic", /document\.getElementById\('tkDesc'\)\.textContent=t\.name\+' \(\$'\+t\.tick\+'\) is a tokenized asset trading 24\/7 on '\+courNet\(\)\+' \\u2014 no broker, no market hours, settled fully on-chain\.';/,
    // the creator's own description (launch metadata) or nothing — never generic copy
    `document.getElementById('tkDesc').textContent=(t.desc||'');`],
  ["stock-card-1to1", `:'Tokenized · 1:1 share')`, `:'Stock token')`],
  ["stock-row-note", `<b>Stock tokens are not shares.</b> They are tokenized debt securities issued by a third party: price exposure only, no ownership or voting rights.`,
    `<b>Stock tokens are not shares.</b> Price exposure only: no ownership, dividends or voting rights.`],
  ["risk-debt-securities", `They are tokenized debt securities issued by a third party. You get price exposure only: no ownership, no voting rights. Redemption and availability depend on the issuer.`,
    `You get price exposure only: no ownership, dividends or voting rights. Availability depends on the issuer and your country.`],
];

const applied = [];
for (const [name, find, rep] of SEAMS) {
  let n = 0;
  if (find instanceof RegExp) {
    const g = new RegExp(find.source, find.flags.includes("g") ? find.flags : find.flags + "g");
    n = (html.match(g) || []).length;
    if (n === 1) html = html.replace(find, rep);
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

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "doc.html"), html);
console.log(`v8 doc: ${(html.length / 1024).toFixed(0)} KB, seams: ${applied.join(", ")}`);
