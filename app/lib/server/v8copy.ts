/**
 * Copy fixes for public/v8/doc.html (copied verbatim from the design by scripts/extract-v8-doc.mjs, so it is never
 * edited by hand). Applied by /v8doc when it serves the page — server-side, so crawlers and inline scripts (chatbot
 * answers, modals) get the same text. Every anchor must exist in doc.html: test/v8copy.test.ts fails if the design file
 * changes under a fix. Rules: docs/v2/PUBLIC_COPY.md (LP "locked forever in the COUR hook", contract numbers only,
 * buybacks not automatic, no Stock Reserve).
 */

/** Oink chat (v8): the design's answers described features that do not exist (limit orders, LP earnings, a fixed
 *  stock list, "$60K", burned LP). Replaced by answers that read the page's live data (window.__V8DATA__). */
const TOPICS_START = "    var TOPICS={";
const TOPICS_END = "\n    var cur='main', QA=TOPICS.main;";
const TOPICS = String.raw`    var TOPICS=(function(){
      var D=window.__V8DATA__||{};
      var usd=(D.pairs||[]).filter(function(p){ return (D.launchQuotes||[]).indexOf(String(p.address).toLowerCase())>=0; }).map(function(p){ return p.symbol==='WHYPE'?'HYPE':p.symbol; });
      var LAUNCH=D.launchesPaused===true?"\n\nLaunches are paused right now.":D.launchesPaused===false?"\n\nLaunching is open to everyone.":"";
      var PAIR="Any ERC-20 token can be a pair — for example HYPE, KNTQ or a stock token."+(usd.length?"\n\nPairs with a USD price on COUR (start at a $4,000 market cap): "+usd.join(", ")+".":"")+"\n\nFor any other pair you set the starting market cap in that asset, and the token shows \"USD unavailable\".";
      var CA=D.officialCour?"The official $COUR contract is:\n"+D.officialCour+"\n\nOnly this address is the official $COUR. On COUR it carries the gold Official badge.":"The official COUR token isn't live yet.\n\nWhen it launches, we'll post the contract address here and on our official X account. Any \"COUR\" token you see before that is fake.";
      return {
      main:[
        {q:"What is COUR?",
         a:"COUR is a launchpad on Elysium where you create a token paired with a crypto or stock token and trade it on-chain, 24/7, straight from your wallet. Every token trades in its own Uniswap v4 pool: first on a bonding curve, then — once the curve sells out — on liquidity locked forever in the COUR hook."},
        {q:"Buy & trade", go:"trade"},
        {q:"Launch a token", go:"launch"},
        {q:"Liquidity (LP)", go:"lp"},
        {q:"Oink Collection",
         a:"Oink skins are collectible profile characters in rarities from Common all the way to Genesis, with fancier effects the rarer they get.\n\nThe collection is coming soon!"},
        {q:"Roadmap",
         a:"What we're planning next — none of it is live yet and plans can change:\n\n- Lend & Borrow\n- DCA (buy on a schedule)\n- COUR staking\n- Referrals, copy trading, price alerts and a watchlist"},
        {q:"Official links", go:"official"},
        {q:"Talk to the team",
         a:"Can't find what you need? Message our support team and a real human will get back to you.\n\nWe'll never ask for your seed phrase or private key, ever.",
         links:['support','email']}
      ],
      trade:[
        {q:"How do I buy?",
         a:"Connect your wallet (top right), open a token and pick what to pay with: HYPE or the token's pair asset. COUR routes the trade and shows the total fee before you confirm."},
        {q:"Which coins can I pay with?",
         a:"HYPE or the token's pair asset. Paying with HYPE adds a step (a wrap, or a swap into the pair asset) before the buy."},
        {q:"What are stock tokens?",
         a:"A stock token gives on-chain price exposure to a stock. It sits in your wallet and trades 24/7; its price comes from on-chain pools.\n\nHeads up: it's not a share. No ownership, dividends or voting rights, and it might not be available in every country."},
        {q:"Trading hours",
         a:"Tokens trade 24/7. Stock-token prices follow the underlying market, so outside US market hours they can move differently from the stock."},
        {q:"What fees do I pay?",
         a:"Network gas, plus the creator fee of the token you're trading (1% to 10%, set at launch). Right after a launch, buys also pay an anti-snipe tax for a few seconds. You always see the total before you confirm."},
        {q:"Can I set a limit order?",
         a:"Not yet — market orders only for now."},
        {q:"Other questions", go:"main", back:true}
      ],
      launch:[
        {q:"How do I launch a token?",
         a:"Tap + then Launch a token.\n\n1. Add a name, ticker, short description and image.\n2. Pick the pair asset, your creator fee, a fee mode and an optional first buy.\n3. Hit Launch token.\n\nFee and mode are permanent after launch."+LAUNCH},
        {q:"What does it cost?",
         a:"Launching is free. You only pay network gas, plus your first buy if you decide to make one."},
        {q:"What can I pair with?",
         a:PAIR},
        {q:"What is the creator fee?",
         a:"A fee on every trade of your token, between 1% and 10%, set at launch and locked forever. 80% goes to the creator side and 20% to COUR. The fee mode you pick decides the creator side: you, your holders, buybacks, or buybacks & burn. Buybacks are not automatic: the fee recipient triggers them, within on-chain limits."},
        {q:"What happens when my token grows?",
         a:"A new token trades on a bonding curve in its own Uniswap v4 pool; the price rises about 15x from launch to graduation. When the curve sells out (79.46% of the supply sold), the COUR hook adds full-range liquidity in the same pool. That liquidity is locked forever in the COUR hook, so nobody can pull it out."},
        {q:"Is there anti-snipe protection?",
         a:"Yes. Buys are blocked in the first second after launch, then taxed 25.95%, 4.61% and 0.40% in seconds 1, 2 and 3 — 0 from second 4. The tax goes 100% to the COUR treasury. Your own first buy is part of the launch and pays no tax."},
        {q:"Other questions", go:"main", back:true}
      ],
      official:[
        {q:"Official accounts",
         a:"These are the only official COUR accounts. Anything else using the COUR name isn't us.",
         links:['x','telegram','discord','docs']},
        {q:"Contract address",
         a:CA},
        {q:"Stay safe",
         a:"The COUR team will never:\n- DM you first\n- ask for your seed phrase or private key\n- ask you to send funds to \"verify\" your wallet\n\nOnly connect your wallet on this site. If someone asks for any of this, it's a scam. Block and report them."},
        {q:"Other questions", go:"main", back:true}
      ],
      lp:[
        {q:"Can I provide liquidity?",
         a:"Not through COUR. COUR pools charge no LP fee, and the graduation liquidity is locked forever in the COUR hook, so there's nothing to earn by adding liquidity today."},
        {q:"Other questions", go:"main", back:true}
      ]
      };
    })();`;

/** Plain string fixes [anchor in doc.html, replacement]. */
export const V8_COPY_FIXES: [string, string][] = [
  // ── No LP-fee / provide-liquidity claims until that feature is live (owner, 19 Dec 2026). COUR pools have LP fee 0
  // and the graduation liquidity is locked forever in the COUR hook; COUR offers no way to add liquidity today.
  // Home promo slide 2 → launch slide
  [
    `<div class="promo-tag">POOLS</div>
          <h2>Earn fees on every swap.</h2>
          <p class="promo-sub">Add liquidity to any token&#47;stock pair and earn trading fees.</p>
          <button class="promo-btn" onclick="showView('pools')">Provide liquidity</button>`,
    `<div class="promo-tag">LAUNCH</div>
          <h2>Launch on Elysium.</h2>
          <p class="promo-sub">Open market from launch: every token trades in its own Uniswap v4 pool.</p>
          <button class="promo-btn" onclick="showView('create')">Launch a token</button>`,
  ],
  // Pools page
  [
    `<div class="pl-sub">Every token on COUR trades against a real stock. Provide liquidity to a pair and earn a share of every swap fee.</div>`,
    `<div class="pl-sub">Graduated COUR tokens trade in their own Uniswap v4 pool. Their liquidity is locked forever in the COUR hook. Adding liquidity on COUR is not available yet.</div>`,
  ],
  [
    `<div>The quote side is a stock, so your position moves with the stock too. If the stock falls while the token rises, you end up with more shares but less dollar value. Check the simulator inside any pool before you deposit.</div>`,
    `<div>Pools appear here when a token graduates from its bonding curve. Nothing on this page earns fees.</div>`,
  ],
  // bottom-nav menu + wallet action + footer link
  [`<span class="am-txt"><b>Provide liquidity</b><small>Add LP &amp; earn swap fees</small></span>`, `<span class="am-txt"><b>View pools</b><small>Graduated pools · LP locked forever</small></span>`],
  [`'Provide liquidity','Pair idle stocks with a token and earn swap fees'`, `'View pools','Graduated pools · LP locked forever in the COUR hook'`],
  [`<a href="/pools" data-cfv="pools">Earn / Pools</a>`, `<a href="/pools" data-cfv="pools">Pools</a>`],
  // order panel: range orders are not live — hide the "earn fees while you wait" option
  [
    `<label class="ord-earn" id="ordEarnWrap"><input type="checkbox" id="ordEarn"><span><b>Earn fees while you wait</b>`,
    `<label class="ord-earn" id="ordEarnWrap" style="display:none!important"><input type="checkbox" id="ordEarn"><span><b>Range order (not available)</b>`,
  ],
  // Oink chat: LP topic greeting (inside a single-quoted JS string — no apostrophes)
  [
    `'Hey! Providing liquidity (LP) means putting your coins in a pool so others can trade against them. You earn fees, but there\\'s risk too. What do you want to know?'`,
    `'Hey! On COUR, graduated tokens trade in their own Uniswap v4 pool, with liquidity locked forever in the COUR hook. Adding liquidity is not available yet. What do you want to know?'`,
  ],
  // wallet (not connected) pillars
  [`<div><b>Earn</b><span>Add idle shares to pools and earn swap fees.</span></div>`, `<div><b>Trade</b><span>Buy and sell any COUR token in its own pool.</span></div>`],
  // achievements: the LP badge cannot be earned yet
  [`['lp','LP provider','Add liquidity',`, `['lp','LP provider','Coming soon',`],
  // SEO meta (also rewritten by ogBlock at serve time; fixed here so the file never carries it)
  ["Bonding curve → Uniswap v4, LP burned at graduation.", "Bonding curve → Uniswap v4, LP locked forever in the COUR hook."],
  // footer
  [`<span class="cf-left">COUR · Uniswap v4 · LP burned at graduation</span>`, `<span class="cf-left">COUR · Uniswap v4 · LP locked forever in the COUR hook</span>`],
  // "Before you launch" modal (inside a single-quoted JS string: no single quotes in the replacement)
  [
    `<li>Liquidity is <b>burned</b> when the token graduates, so it cannot be withdrawn.</li>`,
    `<li>The <b>fee mode is locked</b> too: fee and mode are permanent after launch.</li><li>Liquidity is <b>locked forever in the COUR hook</b> when the token graduates, so it cannot be withdrawn.</li>`,
  ],
  // create form: the amount is HYPE (wrapped / swapped into the pair asset); bridge.js adds the pair to the label
  [`<label>Initial buy (ETH)</label>`, `<label>Initial buy (HYPE)</label>`],
  // Stock Reserve: not part of the contracts. Its code is unreachable (RES_SHARE=0, the card returns early) — the
  // remaining user-visible strings are neutralised too, so nothing can ever show it.
  [`rt.innerHTML=routeHTML(s.r)+(resPct?'<div class="rt-res">'+resPct.toFixed(2)+'% of this trade goes to the $'+t.tick+' Stock Reserve</div>':'');`, `rt.innerHTML=routeHTML(s.r);`],
  [`Swap $'+tk+' for its share of the Stock Reserve. Redeemed tokens are burned, so everyone else keeps the same floor.`, `Not available.`],
  [`sub:'from Stock Reserve'`, `sub:''`],
  [`<h3 class="tk-h3">Stock Reserve</h3>`, `<h3 class="tk-h3"></h3>`],
];

export function applyV8Copy(html: string): { html: string; missing: string[] } {
  const missing: string[] = [];
  let out = html;
  const a = out.indexOf(TOPICS_START), b = out.indexOf(TOPICS_END, a);
  if (a < 0 || b < 0) missing.push("TOPICS block");
  else out = out.slice(0, a) + TOPICS + out.slice(b);
  for (const [from, to] of V8_COPY_FIXES) {
    if (!out.includes(from)) { missing.push(from.slice(0, 60)); continue; }
    out = out.split(from).join(to);
  }
  return { html: out, missing };
}
