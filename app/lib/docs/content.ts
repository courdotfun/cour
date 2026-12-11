// COUR docs (/docs/*). Every number here is read from the contracts (src/libraries/Constants.sol,
// LaunchTax.sol, COURFeeVault.sol, GraduationImpl.sol) or the deployment (lib/chain/deployment.json).
// No claims about legal form of stock tokens, no "1:1", no "tracks the real share price".
import deployment from "@/lib/chain/deployment.json";
import { CHAINS } from "@/lib/chains/registry";

export interface DocPage {
  slug: string;
  title: string;
  group: "Start" | "Learn" | "Build";
  html: string;
}

const d = deployment as Record<string, any>;
const ex = (a: string) => `<a href="https://robin.etherscan.io/address/${a}#code" target="_blank" rel="noopener"><code>${a}</code></a>`;

const pairRows = CHAINS.map((c) => {
  const assets = c.pairAssets.map((p) => `${p.symbol}${p.launchable ? "" : " (not launchable yet)"}`).join(", ") || "—";
  return `<tr><td>${c.name} <small>(chain ${c.id})</small></td><td>${c.active && c.contracts ? "Live" : "Not live yet"}</td><td>${assets}</td></tr>`;
}).join("");

export const DOCS: DocPage[] = [
  {
    slug: "how-cour-works",
    title: "How COUR works",
    group: "Start",
    html: `
<p>COUR is a launchpad. Anyone can launch a token. Every token is paired with a <b>pair asset</b> (on Robinhood Chain today: a stock token) and has a fixed supply of <b>1,000,000,000</b>, all minted once to its bonding curve.</p>
<h2>1. Bonding curve</h2>
<p>A new token starts trading on its own bonding curve at a market cap of about <b>$4,000</b>. Buying moves the price up, selling moves it down. The curve is built so the price is exactly <b>15×</b> higher when it sells out, at about <b>$60,000</b> market cap. Rounding always favours the curve.</p>
<h2>2. Graduation</h2>
<p>When the curve sells out, the token graduates: the raised pair asset and the remaining tokens go into a <b>Uniswap v4</b> pool (full range, pool fee 0, tick spacing 60) that runs the <b>COUR hook</b>. The liquidity position NFT is minted to <code>0x000000000000000000000000000000000000dEaD</code>, so nobody can ever remove that liquidity. Anything left over is swept: tokens to the dead address, pair asset to the platform.</p>
<h2>3. Fees on every trade</h2>
<p>Each trade pays the token's creator fee (1–10%, set at launch). It is split <b>80% creator side / 20% platform</b>. The creator side is used according to the token's mode: see <a href="/docs/holder-rewards">Holder rewards</a>.</p>
<h2>4. Prices</h2>
<p>Prices come only from the chain. The USD value of a pair asset is a time-weighted average (TWAP, 30 minutes) of its Uniswap v3 reference pool, read by <code>COURPriceReader</code>. The app shows the native coin's USD price from its on-chain v3 pool. There is no off-chain price feed.</p>`,
  },
  {
    slug: "launching",
    title: "Launching a token",
    group: "Learn",
    html: `
<ul>
<li><b>Launch fee: 0.</b> You only pay gas.</li>
<li><b>Creator fee:</b> pick 1% to 10% per trade. 80% goes to the creator side, 20% to the platform.</li>
<li><b>Initial buy:</b> optional, in the same transaction, up to <b>50% of supply</b>. The creator's launch buy pays the creator fee but no launch tax.</li>
<li><b>Anti-snipe:</b> for the first <b>5 seconds</b> after launch, other buyers pay a launch tax: 99% in the launch second, then about 26%, 4.6%, 0.41% and 0.006%, and 0 from second 5. Sells are never taxed. The tax goes into the fee vault with the creator fee and is split the same way.</li>
<li><b>Pair asset:</b> one of the pair assets the factory accepts on that chain (list below). The factory refuses a pair asset whose reference pool has less than $50,000 of liquidity.</li>
<li><b>Mode:</b> creator, holders, buyback or buyback &amp; burn (see <a href="/docs/holder-rewards">Holder rewards</a>).</li>
</ul>
<p>Launching may be invite-only while COUR opens up; the Create page reads this from the factory.</p>
<h2>Pair assets per chain</h2>
<table><tr><th>Chain</th><th>COUR</th><th>Pair assets</th></tr>${pairRows}</table>`,
  },
  {
    slug: "fees",
    title: "Fees explained",
    group: "Learn",
    html: `
<table>
<tr><th>What</th><th>Amount</th><th>Where it goes</th></tr>
<tr><td>Launch fee</td><td>0</td><td>—</td></tr>
<tr><td>Creator fee (every buy and sell, curve and pool)</td><td>1%–10%, fixed per token at launch</td><td>80% creator side, 20% platform</td></tr>
<tr><td>Launch tax (buys in the first 5 s, not the creator's launch buy)</td><td>99% → 0 over 5 s</td><td>added to the fee, same 80/20 split</td></tr>
<tr><td>Uniswap v4 pool fee after graduation</td><td>0</td><td>the COUR hook charges the creator fee instead</td></tr>
<tr><td>Network gas</td><td>set by the chain</td><td>the chain</td></tr>
</table>
<p>Fees are paid in the token's pair asset and held in <code>COURFeeVault</code> until claimed or used.</p>`,
  },
  {
    slug: "holder-rewards",
    title: "Holder rewards",
    group: "Learn",
    html: `
<p>The creator picks one of four modes at launch. It decides what happens to the 80% creator side of every fee.</p>
<table>
<tr><th>Mode</th><th>What happens</th><th>Who acts</th></tr>
<tr><td>Creator</td><td>Fees accrue to the fee recipient.</td><td>The fee recipient calls <code>claim(token)</code>.</td></tr>
<tr><td>Holders</td><td>Fees are shared with token holders pro rata to their balance (burned and excluded addresses don't earn).</td><td>Each holder calls <code>claimHolder(token)</code> for their own share.</td></tr>
<tr id="buyback"><td>Buyback</td><td>Fees are used to buy the token back; bought tokens go to the fee recipient.</td><td>The fee recipient calls <code>executeBuyback</code>.</td></tr>
<tr><td>Buyback &amp; burn</td><td>Same, but bought tokens go to <code>0x…dEaD</code> (burned).</td><td>The fee recipient calls <code>executeBuyback</code>.</td></tr>
</table>
<p>Buyback guards: at least $50 per call; after graduation at most 2% of the pool's pair-asset liquidity per call, within 3% of the 5-minute pool TWAP, and only once that TWAP window is full.</p>`,
  },
  {
    slug: "stock-tokens",
    title: "Stock tokens",
    group: "Learn",
    html: `
<p>Stock tokens are on-chain tokens that give price exposure to a stock. <b>They are not shares:</b> no ownership, no dividends and no voting rights. They are issued by a third party, not by COUR, and availability depends on the issuer and on your country.</p>
<p>On COUR, stock tokens are used as pair assets for launches and can be bought and sold against the native coin through Uniswap v3 pools. Their USD price in COUR comes only from on-chain pools (v3 TWAP).</p>`,
  },
  {
    slug: "robinhood-chain",
    title: "Getting on Robinhood Chain",
    group: "Learn",
    html: `
<table>
<tr><td>Chain ID</td><td>4663</td></tr>
<tr><td>Gas coin</td><td>ETH</td></tr>
<tr><td>RPC</td><td><code>https://rpc.mainnet.chain.robinhood.com</code></td></tr>
<tr><td>Explorer</td><td><a href="https://robin.etherscan.io" target="_blank" rel="noopener">robin.etherscan.io</a></td></tr>
</table>
<ol><li>Open cour.fun and tap <b>Connect</b>. COUR asks your wallet to add or switch to Robinhood Chain.</li>
<li>Approve the free connection signature (no gas, not a transaction).</li>
<li>You need ETH on Robinhood Chain for gas and to buy. Move it with a bridge you trust; check the network's official documentation for supported bridges.</li></ol>`,
  },
  {
    slug: "elysium",
    title: "Getting on Elysium",
    group: "Learn",
    html: `
<p><b>COUR is not live on Elysium yet.</b> You can already select Elysium in the network menu to see your HYPE balance; launching and trading on COUR there open once the contracts are deployed.</p>
<table>
<tr><td>Chain ID</td><td>99901</td></tr>
<tr><td>Gas coin</td><td>HYPE</td></tr>
<tr><td>RPC</td><td><code>https://rpc.elysium.kinetiq.xyz</code></td></tr>
<tr><td>Explorer</td><td><a href="https://elysium.kinetiq.xyz/explorer" target="_blank" rel="noopener">elysium.kinetiq.xyz/explorer</a></td></tr>
</table>`,
  },
  {
    slug: "cour",
    title: "$COUR",
    group: "Learn",
    html: `
<p><b>Launching on Elysium via cour.fun — 14 Dec 2026.</b></p>
<p>The contract address and parameters will be published here once it is live. Until then, any token that claims to be $COUR is not ours. Official announcements are made only on cour.fun and COUR's official channels.</p>`,
  },
  {
    slug: "contracts",
    title: "Contracts",
    group: "Build",
    html: `
<p>Robinhood Chain (4663), deployment <code>${d.deployedTag}</code>, solc ${d.compiler?.solc}. All verified on the explorer. Owner: Safe multisig ${ex(d.owner)}.</p>
<table>
<tr><th>Contract</th><th>Address</th></tr>
<tr><td>COURFactory</td><td>${ex(d.factory)}</td></tr>
<tr><td>COURRouter</td><td>${ex(d.router)}</td></tr>
<tr><td>COURFeeVault</td><td>${ex(d.feeVault)}</td></tr>
<tr><td>COURHook (Uniswap v4)</td><td>${ex(d.hook)}</td></tr>
<tr><td>COURPriceReader</td><td>${ex(d.priceReader)}</td></tr>
<tr><td>COURCurve (implementation; each token's curve is a minimal proxy to it)</td><td>${ex(d.curveImpl)}</td></tr>
<tr><td>GraduationImpl</td><td>${ex(d.graduationImpl)}</td></tr>
<tr><td>Uniswap v4 PoolManager</td><td>${ex(d.poolManager)}</td></tr>
<tr><td>Uniswap v4 PositionManager</td><td>${ex(d.positionManager)}</td></tr>
</table>
<p>Elysium (99901): not deployed.</p>`,
  },
  {
    slug: "api",
    title: "Public API",
    group: "Build",
    html: `
<p>Read-only JSON on the cour.fun origin. No key. Please cache; limits are per IP and may change.</p>
<table>
<tr><th>Endpoint</th><th>What</th><th>Limit</th></tr>
<tr><td><code>GET /api/ix/tokens?filter=new|trending|graduated&amp;limit=</code></td><td>token lists</td><td rowspan="8">edge-cached 5 s</td></tr>
<tr><td><code>GET /api/ix/token/{address}</code></td><td>one token</td></tr>
<tr><td><code>GET /api/ix/trades?token=&amp;limit=</code></td><td>trades</td></tr>
<tr><td><code>GET /api/ix/candles?token=&amp;interval=5m|1h|1d&amp;limit=</code></td><td>USD candles</td></tr>
<tr><td><code>GET /api/ix/holders?token=</code></td><td>holders</td></tr>
<tr><td><code>GET /api/ix/portfolio/{address}</code></td><td>positions of a wallet</td></tr>
<tr><td><code>GET /api/ix/top-users?window=24h</code></td><td>leaderboard</td></tr>
<tr><td><code>GET /api/ix/stats</code></td><td>totals</td></tr>
<tr><td><code>GET /api/stocks</code></td><td>stock tokens: on-chain price + 24h</td><td>cached 60 s</td></tr>
<tr><td><code>GET /api/v8/token?address=</code></td><td>token page bundle</td><td>240 / min</td></tr>
<tr><td><code>GET /api/balances?address=&amp;chain=</code></td><td>on-chain balances</td><td>120 / min</td></tr>
<tr><td><code>GET /api/launch-status</code>, <code>/api/indexer-status</code>, <code>/api/version</code></td><td>status</td><td>—</td></tr>
<tr><td><code>POST /api/rpc?chain=</code></td><td>JSON-RPC read proxy (no signing methods)</td><td>600 calls / min</td></tr>
</table>`,
  },
  {
    slug: "keeper",
    title: "Run a keeper",
    group: "Build",
    html: `
<p><b>There are no open keeper jobs on COUR today.</b> Every fee action is called by the person it belongs to:</p>
<table>
<tr><th>Call (COURFeeVault)</th><th>Who can call it</th><th>When</th></tr>
<tr><td><code>claim(address token)</code></td><td>the token's fee recipient</td><td>Creator mode; anytime there is a balance</td></tr>
<tr><td><code>claimHolder(address token)</code></td><td>any holder, for themselves</td><td>Holders mode; see <code>pendingHolder(token, holder)</code></td></tr>
<tr><td><code>executeBuyback(address token, uint256 maxStockIn, uint256 minTokensOut)</code></td><td>the token's fee recipient</td><td>Buyback modes; ≥ $50; after graduation ≤ 2% of pool liquidity, within 3% of the 5-min TWAP</td></tr>
</table>
<p>A creator can automate their own buybacks with a bot that holds the fee-recipient key. Do not give that key to anyone else.</p>`,
  },
];

export const DOCS_BY_SLUG = Object.fromEntries(DOCS.map((p) => [p.slug, p]));
