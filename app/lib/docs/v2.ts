// COUR docs v2 — content as Markdown (the same text feeds the page, "Copy for AI" and /llms.txt).
// Every number is traceable: see docs/DOCS_SOURCES.md (contract constants, live config read on
// Elysium 12 Dec 2026, deployments/99901.json). No Robinhood content in public docs (owner, 12 Dec).
// Custom blocks (rendered as interactive widgets by /docs-app.js):
//   ::metrics a=label|b=label…   ::curve   ::fees   ::modes   ::timeline   ::snipe
import deployment from "@/lib/chain/deployment-99901.json";
import { pairAssets } from "@/lib/chains/registry";

export type DocGroup = "For everyone" | "For builders" | "Legal";
export interface Doc2 { slug: string; title: string; group: DocGroup; desc: string; md: string }

const d = deployment as unknown as Record<string, string>;
const EXP = "https://elysium.kinetiq.xyz/explorer";
const OWNER = "0xBfD4F1E813A0287918517e2f8F2B57884bD7c488";
const a = (x: string) => `[\`${x}\`](${EXP}/address/${x})`;
const CRYPTO = new Set(["WHYPE", "KNTQ"]);
const pairs = pairAssets(99901);
const cryptoRows = pairs.filter((p) => CRYPTO.has(p.symbol)).map((p) => `| ${p.symbol === "WHYPE" ? "HYPE (WHYPE)" : p.symbol} | ${a(p.address)} | ${p.decimals} | ${p.price.kind === "v4-recorded" ? p.price.quote : "—"} |`).join("\n");
const stockRows = pairs.filter((p) => !CRYPTO.has(p.symbol)).map((p) => `| ${p.symbol} | ${a(p.address)} | ${p.decimals} | ${p.price.kind === "v4-recorded" ? p.price.quote : "—"} |`).join("\n");

export const FACTS = {
  supply: 1_000_000_000, startMc: 4000, gradMc: 60000, q: 15,
  vT0: 1_071_428_571.43, vTStop: 276_641_667.59, soldAtGrad: 0.7948,
  feeMin: 1, feeMax: 10, creatorShare: 80, platformShare: 20,
  maxInitialBuy: 50, snipeWindow: 5, snipeStart: 99, minRefLiq: 5000, crossCheck: 3, minBuyback: 50,
};

export const DOCS2: Doc2[] = [
  // ───────────────────────────── FOR EVERYONE
  {
    slug: "overview", title: "Overview", group: "For everyone",
    desc: "What COUR is and how a token moves from launch to its own Uniswap v4 pool.",
    md: `COUR is a launchpad on **Elysium**. Anyone can launch a token in one transaction and pair it with a **crypto asset** (HYPE, KNTQ) or a **stock token** (EQX, xStocks). Every token starts on a bonding curve and graduates to its own Uniswap v4 pool.

::metrics 0=Launch fee|1B=Fixed supply|$4K → $60K=Curve market cap|80 / 20=Fee split creator / protocol

## How it works
1. **Launch.** Pick a name, ticker, logo, pair asset and a creator fee (1–10 %). The whole supply is minted once to the token's bonding curve.
2. **Trade on the curve.** Buyers pay the pair asset, the curve sells tokens; sellers get the pair asset back. The price follows a constant-product curve from $4K to $60K market cap.
3. **Graduate.** When 79.5 % of the supply has been sold, the curve closes and its liquidity seeds a Uniswap v4 pool.
4. **Trade on the pool.** The LP position is sent to \`0x…dEaD\`, so the liquidity can never be removed. The same creator fee keeps applying through the COUR hook.

::timeline

## Who earns what
Every trade pays the token's creator fee. **80 %** goes to the creator side (the creator, the holders, or buybacks — the creator picks the mode at launch) and **20 %** to the COUR protocol. See [Fees](/docs/fees).

## What COUR is not
COUR does not custody funds, cannot pause trading and cannot move anyone's tokens. Stock tokens on COUR are third-party tokens that give **price exposure only** — not shares. Read [Risks](/docs/risks) before trading.`,
  },
  {
    slug: "getting-on-elysium", title: "Getting on Elysium", group: "For everyone",
    desc: "Add the network, get HYPE for gas, and wrap HYPE when needed.",
    md: `Elysium is an EVM network. Its gas token is **HYPE**.

| Setting | Value |
|---|---|
| Network name | Elysium |
| Chain ID | 99901 |
| Currency | HYPE (18 decimals) |
| RPC | \`https://rpc.elysium.kinetiq.xyz\` |
| Explorer | [elysium.kinetiq.xyz/explorer](${EXP}) |

cour.fun adds the network for you the first time you connect (your wallet asks to approve it).

## Getting HYPE
Bridge or buy HYPE through the official Elysium / Kinetiq channels, then send it to your wallet on Elysium. Keep a little HYPE for gas — transactions cost cents.

## HYPE and WHYPE
Contracts handle ERC-20 tokens, so HYPE is wrapped 1:1 into **WHYPE** when a contract needs it. COUR does this for you: when you pay with HYPE, the first step of the trade wraps it; when you sell for HYPE, the last step unwraps it. Wrapping and unwrapping have **no fee** (gas only).

## Signing in
On first connect you sign one free message (Sign-In with Ethereum) for this network. It is not a transaction and cannot move funds.`,
  },
  {
    slug: "launching", title: "Launching a token", group: "For everyone",
    desc: "Steps, parameters and limits for a launch.",
    md: `::metrics 0=Launch fee|1–10 %=Creator fee (fixed forever)|≤ 50 %=Initial buy (of supply)|5 s=Anti-snipe window

## Steps
1. **Create** → name, ticker, logo, description and links (stored on IPFS).
2. **Pair asset** → Crypto (HYPE, KNTQ) or a stock token. HYPE is the default.
3. **Creator fee** → 1 % to 10 %. It can never be changed after launch.
4. **Initial buy (optional)** → up to 50 % of the supply, paid in the pair asset, inside the launch transaction.
5. **Launch.** Your wallet shows up to three steps, numbered on screen: *wrap or swap HYPE into the pair asset* → *approve* → *create*.

## Rules the contract enforces
| Rule | Value |
|---|---|
| Launch fee | 0 (gas only) |
| Supply | 1,000,000,000, minted once to the curve |
| Creator fee | 100–1000 bps, immutable |
| Initial buy | ≤ 500,000,000 tokens, cannot graduate the curve in the launch transaction |
| Initial buy charges | the creator fee applies; the anti-snipe tax does **not** (same transaction) |
| Pair asset | must be enabled by the protocol and have ≥ $5,000 of pool depth |
| Fee mode | Creator (default on cour.fun) — see [Fee modes](/docs/fee-modes) |

## After launch
Your token page is live immediately. The first **5 seconds** carry a falling anti-snipe tax ([Anti-snipe](/docs/anti-snipe)). Creator fees accrue in the FeeVault; claim them from your profile.`,
  },
  {
    slug: "pair-assets", title: "Pair assets", group: "For everyone",
    desc: "What a token can be paired with, and how their prices are read — including the risks.",
    md: `A COUR token is always quoted in its **pair asset**: buyers pay it, sellers receive it, and fees are paid in it.

## Crypto
| Asset | Contract | Decimals | Priced against |
|---|---|---|---|
${cryptoRows}

## Stock tokens
EQX and xStocks tokens issued by third parties. Price exposure only — see [Stock tokens](/docs/stock-tokens).

| Asset | Contract | Decimals | Priced against |
|---|---|---|---|
${stockRows}

## How prices are read
The price reader reads the **spot price** of each asset's deepest Uniswap v4 pool on Elysium (against HYPE or USDC; HYPE itself against USDC). COUR runs no keeper and no off-chain oracle. Prices are used for two things only: checking a launch (start market cap in USD) and the minimum size of a buyback. Trading itself never uses them.

Safeguards:
| Guard | Value | What it does |
|---|---|---|
| Minimum depth | $5,000 | launches on an asset whose pool is thinner revert |
| Cross-check | 3 % | for assets with a second pool, both prices must agree within 3 % or the read reverts |
| Freeze | per asset | the owner can freeze an asset's price; launches and buybacks that need it revert |
| External slot | per asset | a future adapter (e.g. a HyperCore price) can replace the pool read |

**Risk, stated plainly:** a spot price can be moved inside a single transaction. Someone moving a thin pool could make a launch's USD start value wrong, or let a buyback pass the $50 minimum. The guards above reduce this; they do not remove it. Trading on COUR curves is not affected, because curves price in the pair asset, not in USD.`,
  },
  {
    slug: "trading", title: "Trading & the bonding curve", group: "For everyone",
    desc: "How the curve prices a token, what slippage is, and how multi-step routes work.",
    md: `Each token has its own constant-product curve with **virtual reserves**: \`vS × vT = k\`. The price is \`vS / vT\`. Buying moves tokens out and the pair asset in, so the price rises; selling does the reverse.

::curve

## Numbers for every token
| | Value |
|---|---|
| Start market cap | $4,000 |
| Graduation market cap | $60,000 (price × 15) |
| Tokens sold at graduation | 794,786,904 (79.5 %) |
| Pair value paid in at graduation | ≈ $12,313 (before fees, at launch prices) |

## Slippage
cour.fun quotes your trade from the contract, then sends it with a 1 % minimum-out. If the price moves more than that before your transaction lands, it reverts and nothing is spent but gas.

## Routes
You can pay with HYPE, KNTQ or the token's pair asset, and receive any of them. Each leg is its own wallet step, numbered on screen:
- HYPE → WHYPE is a wrap (no fee).
- HYPE → KNTQ or a stock token is a Uniswap v4 swap (pool fee).
- The COUR buy or sell itself pays the creator fee.

Selling back to HYPE works the same way in reverse. The first swap from a token back to HYPE also asks for the standard Uniswap **Permit2** approval (one time per asset).`,
  },
  {
    slug: "graduation", title: "Graduation & the pool", group: "For everyone",
    desc: "When a curve closes, what happens to its liquidity, and why it can't be pulled.",
    md: `A curve graduates in the trade that buys its last tokens (79.5 % of supply sold, $60K market cap). That trade is capped at what is left and refunds the rest.

## What happens in that transaction
1. The curve stops trading forever.
2. Its pair-asset reserve and the unsold tokens seed a **full-range Uniswap v4 pool** (tick spacing 60, LP fee 0).
3. The LP position NFT is minted to **\`0x000000000000000000000000000000000000dEaD\`** — nobody, including COUR, can remove the liquidity.
4. Any pair-asset dust left over goes to the protocol.

## After graduation
Trading continues on the pool. The **COUR hook** charges the same creator fee on every swap (buys: from the amount in; sells: from the amount out), split 80 / 20 like before. The pool itself charges no LP fee.

::timeline`,
  },
  {
    slug: "fees", title: "Fees", group: "For everyone",
    desc: "What a trade costs and where every cent goes — with a calculator.",
    md: `::fees

## The rule
Every trade — curve or pool — pays the token's **creator fee** (1–10 %, set at launch, never changes), in the pair asset:
- **80 %** → creator side (creator, holders or buybacks — the token's [fee mode](/docs/fee-modes))
- **20 %** → COUR protocol

There is no other COUR fee: launch fee 0, no transfer tax on tokens, pool LP fee 0.

## Where it is charged
| Phase | Buy | Sell |
|---|---|---|
| Curve | on the pair amount you pay | on the pair amount you receive |
| Pool (after graduation) | COUR hook, on the amount in | COUR hook, on the amount out |

## Other costs
- **Anti-snipe tax** in the first 5 seconds after a launch (falls from 99 % to 0). It is added to the fee and split the same way. See [Anti-snipe](/docs/anti-snipe).
- **Uniswap pool fees** on the extra legs of a route (e.g. HYPE → KNTQ). Wrap / unwrap is free.
- **Gas** in HYPE (cents).

## Where fees wait
Fees accumulate in the **FeeVault** until claimed: the creator side per token, the protocol side per pair asset (\`claimPlatform\` sends it to the protocol treasury).`,
  },
  {
    slug: "fee-modes", title: "Fee modes & holder rewards", group: "For everyone",
    desc: "The four ways a token can route its 80 % creator side, and how each is claimed.",
    md: `The creator picks one mode at launch. It never changes.

::modes

| Mode | Where the 80 % goes | How it is paid out |
|---|---|---|
| **Creator** | the fee recipient (the creator by default) | \`FeeVault.claim(token)\` — "Claim" on your profile |
| **Holders** | every holder, pro rata to balance | \`FeeVault.claimHolder(token)\` — each holder claims |
| **Buyback** | a buyback budget | the fee recipient calls \`executeBuyback\`; bought tokens go to the fee recipient |
| **Buyback & burn** | a buyback budget | same, but bought tokens go to \`0x…dEaD\` |

Notes:
- Holders mode: the curve, the Uniswap PoolManager, the Router, the vault and \`0x…dEaD\` are not eligible. Before the first eligible holder exists, the share falls back to the fee recipient.
- Buybacks have a **$50** minimum per call and pay no fee and no tax.
- The fee recipient can hand over the role in two steps (\`setFeeRecipient\` → \`acceptFeeRecipient\`).
- All payouts are in the token's pair asset.`,
  },
  {
    slug: "anti-snipe", title: "Anti-snipe", group: "For everyone",
    desc: "A falling tax in the first five seconds after launch.",
    md: `Bots try to buy in the same block as a launch. COUR charges a tax on buys in the first **5 seconds**: 99 % at launch, falling as \`99 % × ((5 − t) / 5)⁶\`.

::snipe

| Seconds after launch | Tax |
|---|---|
| 0 | 99 % |
| 1 | 25.95 % |
| 2 | 4.62 % |
| 3 | 0.41 % |
| 4 | 0.006 % |
| 5+ | 0 |

The creator's initial buy, made inside the launch transaction, does not pay it. Collected tax is split like a fee (80 % creator side, 20 % protocol). It applies on the curve and, if a token graduates that fast, on the pool hook too.`,
  },
  {
    slug: "stock-tokens", title: "Stock tokens", group: "For everyone",
    desc: "What a stock token is on COUR — and what it is not.",
    md: `Stock tokens (EQX, xStocks) are ERC-20 tokens **issued by third parties** that aim to give price exposure to a listed stock or fund. COUR does not issue them and has no relationship with their issuers.

## What you get — and don't
- **Price exposure only.** No ownership, no dividends, no voting rights, no claim on the company.
- Their price on Elysium comes from on-chain pools; it can differ from the stock's market price.
- Underlying markets have hours (US market). Outside them, prices on-chain can move more or less than the stock will at the open.
- **Issuer risk:** the issuer may pause, freeze, redeem or change the token. That would affect every COUR token paired with it.
- **Regional limits:** stock tokens are not available to residents of some countries, including the United States. You are responsible for using them only where allowed.

Crypto pair assets (HYPE, KNTQ) are not stock tokens; see [Pair assets](/docs/pair-assets).`,
  },
  {
    slug: "risks", title: "Risks", group: "For everyone",
    desc: "Read this before you trade.",
    md: `- **You can lose everything.** Community tokens usually go to zero. Nothing on COUR is investment advice.
- **Anyone can launch.** COUR does not review tokens, names or logos. A token can copy another project's name.
- **Price impact.** Curves and young pools are thin; large trades move the price a lot. Check the quote.
- **Smart-contract risk.** The contracts had an **internal review only — no independent audit yet**. Bugs can lose funds; transactions cannot be reversed.
- **Price-reader risk.** USD values used at launch and for buybacks come from on-chain spot prices that can be manipulated within a transaction (see [Pair assets](/docs/pair-assets)). Trading prices are not affected.
- **Pair-asset risk.** If HYPE, KNTQ or a stock token loses value, is paused or depegs, every COUR token paired with it is affected.
- **Stock tokens** are third-party, not shares, and restricted in some regions ([Stock tokens](/docs/stock-tokens)).
- **Network risk.** Elysium is a young network; RPC outages or reorgs can delay or fail transactions.
- **Admin powers.** The owner can pause new launches, disable a pair asset and freeze an asset's price. The owner **cannot** pause trading, change a token's fee, or move user funds ([Contracts](/docs/contracts)).
- **Irreversible.** Graduated liquidity is burned on purpose; nobody can recover it.`,
  },
  {
    slug: "cour", title: "$COUR", group: "For everyone",
    desc: "COUR's own token: buyback & burn, airdrops in $COUR, staking in Q1 2027.",
    md: `**$COUR is live on Elysium.** It launched on cour.fun on Monday 14 December 2026 with the same contracts and rules as every other token: no presale, no private allocation.

::metrics 20 %=Of trading volume → buyback & burn|$COUR=Airdrops, paid with vesting|Q1 2027=Staking $COUR|1B=Fixed supply

| $COUR | |
|---|---|
| Contract | ${a("0xe1f86f20eb53bc08044c9c9fff7ac307cb78bbbe")} |
| Network | Elysium |
| Pair asset | KNTQ |
| Supply | 1,000,000,000 $COUR (18 decimals) |

Only this address is the official $COUR. On cour.fun it carries a gold **Official** badge; any other token named COUR is shown as "Not the official COUR".

## Buyback & burn

**20 % of trading volume** is used to buy $COUR on the market and burn it: the bought $COUR is sent to \`0x…dEaD\`, where nobody can move it. The supply only goes down.

Every buyback is an on-chain transaction anyone can check, and the totals are listed in the weekly report on [X](https://x.com/courdotfun).

## Airdrops

Airdrops are **paid in $COUR**, with **vesting**: each allocation unlocks over time instead of all at once. Allocations come from seasonal points (trading, creating and launching on cour.fun); the schedule for each season is published before it starts. See the [Roadmap](/roadmap).

## Staking (Q1 2027)

Stake $COUR to earn from the platform. **20 % of platform revenue** goes to staking rewards and to buybacks of $KNTQ. Staking is audited before it goes live.

## Good to know

- Buyback & burn, airdrops and staking are run by the COUR team. They are commitments, not rules written into the $COUR contract, and they can change; any change is announced first.
- $COUR can lose value like any token. Nothing here is investment advice. See [Risks](/docs/risks).`,
  },
  {
    slug: "faq", title: "FAQ & Glossary", group: "For everyone",
    desc: "Short answers and the words used in these docs.",
    md: `## FAQ
**Why do I sign a message when I connect?** It proves you own the wallet (Sign-In with Ethereum). It is free and cannot move funds.

**Why several wallet pop-ups for one trade?** Each leg is a transaction: wrap or swap HYPE, approve, then trade. The screen shows "Step i of n".

**Can a token be rugged by pulling liquidity?** Before graduation the liquidity is the curve itself; after graduation the LP NFT is at \`0x…dEaD\`. Nobody can pull it. A creator can still sell the tokens they bought.

**Can COUR freeze my tokens?** No. Tokens have no owner, blacklist or pause.

**Where are my fees?** Creator fees: profile → Claim. Holder rewards (Holders mode): the token page.

## Glossary
| Term | Meaning |
|---|---|
| Pair asset | what a token is bought and sold for (HYPE, KNTQ, a stock token) |
| Bonding curve | the token's own automatic market before graduation |
| Graduation | the moment a curve closes and its liquidity moves to Uniswap v4 |
| Creator fee | the token's fee, 1–10 %, split 80 / 20 |
| WHYPE | wrapped HYPE, 1:1 |
| Permit2 | Uniswap's standard approval contract used for swaps back to HYPE |`,
  },
  // ───────────────────────────── FOR BUILDERS
  {
    slug: "contracts", title: "Contracts", group: "For builders",
    desc: "Every COUR contract on Elysium, who owns it, and what the owner can do.",
    md: `Elysium (chain 99901), final set, verified on the explorer. Deployment block 22714785.

| Contract | Address |
|---|---|
| Factory | ${a(d.factory)} |
| Router | ${a(d.router)} |
| FeeVault | ${a(d.feeVault)} |
| PriceReaderV4 | ${a(d.priceReader)} |
| Hook (Uniswap v4) | ${a(d.hook)} |
| Curve implementation | ${a(d.curveImpl)} |
| Graduation implementation | ${a(d.graduationImpl)} |

Third-party: Uniswap v4 PoolManager ${a("0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1")}, Universal Router ${a("0xa13f7611115752deb2b13813bdde16a5073e4b45")}, Permit2 ${a("0x000000000022D473030F116dDEE9F6B43aC78BA3")}, WHYPE ${a("0xba876237b0f021a6c6d852d6c26e107997cc5e81")}.

## Owner
Factory, Router, FeeVault and PriceReaderV4 are owned by the EOA ${a(OWNER)} (Ownable2Step). It is also the protocol treasury.

| The owner can | Function |
|---|---|
| Pause / resume new launches | \`Factory.setLaunchesPaused\` |
| Enable / disable a pair asset for new launches | \`Factory.setStock\` |
| Turn the launch allowlist on / off | \`Factory.setLaunchAllowlistEnabled\` |
| Freeze an asset's price, toggle cross-check, set an external price source | \`PriceReaderV4.setFrozen / setCrossCheck / setExternalSource\` |
| Change the treasury, the minimum buyback | \`FeeVault.setTreasury / setMinBuybackUsd\` |

| The owner cannot | |
|---|---|
| Pause trading on curves or pools | no such function |
| Change a token's fee, mode or supply | immutable per token |
| Move user tokens or fees owed to creators / holders | no such function |
| Remove graduated liquidity | LP NFT is at \`0x…dEaD\` |`,
  },
  {
    slug: "api", title: "Public API", group: "For builders",
    desc: "Read-only HTTP endpoints served by cour.fun.",
    md: `All endpoints are \`GET\`, read-only, JSON, CORS same-origin. Responses are cached for a few seconds at the edge; please poll no faster than every 2 s.

| Endpoint | Returns |
|---|---|
| \`/api/ix/tokens?filter=new\\|trending\\|graduated&limit=\` | token list |
| \`/api/ix/token/<address>\` | one token (curve state, volume, trade count) |
| \`/api/ix/trades?token=<address>&trader=<address>&limit=\` | trades, newest first |
| \`/api/ix/candles?token=<address>&interval=1m\\|1h\\|1d&limit=\` | OHLC in pair asset and USD |
| \`/api/ix/holders?token=<address>&limit=\` | holders by balance |
| \`/api/ix/portfolio/<wallet>\` | positions + volume of a wallet |
| \`/api/ix/top-users?window=24h\` | 24 h leaderboard |
| \`/api/stocks\` | pair assets with USD price |
| \`/api/token-image/<address>\` | the token's logo (from its metadata) |
| \`/api/launch-status\` | launch allowlist state |
| \`/llms.txt\` | these docs as plain Markdown |

Example:
\`\`\`
GET /api/ix/trades?token=0x564b3e6736c62ba584ebdbe640d599d65310c1a3&limit=1
{"token":"0x564b…c1a3","limit":1,"offset":0,"trades":[{"side":"sell","trader":"0xbfd4…c488",
 "stockAmount":"19400000000000000","tokenAmount":"289341255855038444812454","priceUsd":0.0000039996,
 "txHash":"0xb50e2b9d…7609","ts":1797041264, …}]}
\`\`\`
Amounts are raw integers (token: 18 decimals; pair asset: its own decimals).`,
  },
  {
    slug: "integrating", title: "Integrating", group: "For builders",
    desc: "Quote and trade a COUR token from your own code.",
    md: `Trades go through the **Router** ${a(d.router)}. It works before and after graduation.

\`\`\`ts
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
const ROUTER = "${d.router}";
const abi = parseAbi([
  "function quoteBuy(address token, uint256 stockIn) view returns (uint256 tokensOut)",
  "function quoteSell(address token, uint256 tokensIn) view returns (uint256 stockOut)",
  "function buy(address token, uint256 stockIn, uint256 minOut, uint256 deadline) returns (uint256)",
  "function sell(address token, uint256 tokensIn, uint256 minOut, uint256 deadline) returns (uint256)",
]);
// 1. approve the pair asset (buy) or the token (sell) to ROUTER
// 2. quote, then send with a 1 % minimum and a deadline
const out = await pc.readContract({ address: ROUTER, abi, functionName: "quoteBuy", args: [token, stockIn] });
await wc.writeContract({ address: ROUTER, abi, functionName: "buy",
  args: [token, stockIn, (out * 99n) / 100n, BigInt(Math.floor(Date.now() / 1000) + 600)] });
\`\`\`

Find a token's curve with \`Factory.curveOf(token)\`; \`curve.graduated()\` tells you which phase it is in. Pair-asset decimals vary (EQX tokens use 8) — always read \`decimals()\`.`,
  },
  {
    slug: "events", title: "Events & ABIs", group: "For builders",
    desc: "What the contracts emit.",
    md: `| Event | Emitted by | When |
|---|---|---|
| \`TokenLaunched\` | Factory | a token is created |
| \`CurveTrade(token, trader, isBuy, stockAmount, tokenAmount, fee, tax, vS, vT)\` | Curve | every curve trade |
| \`Graduated\` | Factory / curve | a curve graduates (positionId is 0: the LP NFT is at \`0x…dEaD\`) |
| \`FeeTaken(token, payer, fee, creatorSide, platformSide)\` | Hook | every pool swap fee |
| \`FeeClaimed\` / \`HolderClaimed\` / \`PlatformClaimed\` | FeeVault | claims |
| \`BuybackExecuted(token, stockIn, tokensOut, burned)\` | FeeVault | buybacks |
| \`FeeRecipientChanged\` | FeeVault | recipient handover |
| \`StockSet\`, \`LaunchParamsSet\`, \`LaunchesPausedSet\`, \`TreasurySet\` | Factory / FeeVault | admin changes |

Verified sources and ABIs are on the explorer pages listed in [Contracts](/docs/contracts).`,
  },
  {
    slug: "security", title: "Security", group: "For builders",
    desc: "Review status and how to report a bug.",
    md: `**Status: internal review only. No independent audit has been done yet.** We will publish one here when it exists.

What has been done: unit, fuzz and invariant tests; fork tests against Elysium mainnet (all 17 pair assets: launch, buy, sell, graduation); static analysis (Slither); an internal review of the price reader. Token contracts have no owner, mint, blacklist, pause or transfer tax.

**Report a bug:** message the team privately on [Discord](https://discord.gg/xun9eKAC5) or [X](https://x.com/courdotfun). Please don't disclose publicly before we reply.`,
  },
  {
    slug: "changelog", title: "Changelog", group: "For builders",
    desc: "What changed and when.",
    md: `| Date | Change |
|---|---|
| 14 Dec 2026 | $COUR launch (planned) |
| 13 Dec 2026 | cour.fun moves to Elysium |
| 12 Dec 2026 | Elysium contract set live (PriceReaderV4 spot pricing, owner handover, 17 pair assets) |`,
  },
  // ───────────────────────────── LEGAL
  {
    slug: "terms", title: "Terms", group: "Legal",
    desc: "Terms of use.",
    md: `cour.fun is an interface to public smart contracts on Elysium. Using it does not create an account with COUR or any custody of your assets. You are responsible for your wallet, your keys and your transactions, and for complying with the laws that apply to you. Stock tokens are not available everywhere, including to US persons. The interface is provided as is, without warranties. Tokens listed are created by users; COUR does not endorse them.`,
  },
  {
    slug: "privacy", title: "Privacy", group: "Legal",
    desc: "What we store.",
    md: `cour.fun stores: your wallet address and a session after you sign in; profile data you choose to add (name, bio, avatar, X handle); follows. On-chain activity is public by nature. We do not sell personal data. Standard server logs (IP address, user agent) are kept for security and rate limiting.`,
  },
  {
    slug: "risk-disclosure", title: "Risk disclosure", group: "Legal",
    desc: "Summary of risks.",
    md: `Trading tokens is risky and you can lose what you put in. Stock tokens are not shares: price exposure only, no ownership, dividends or voting rights, and they may be restricted where you live. Smart contracts have had an internal review only. Nothing on COUR is financial advice. Full list: [Risks](/docs/risks).`,
  },
];

export const DOCS2_BY_SLUG: Record<string, Doc2> = Object.fromEntries(DOCS2.map((x) => [x.slug, x]));
