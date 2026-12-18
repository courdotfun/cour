// COUR docs v2 — content as Markdown (the same text feeds the page, "Copy for AI" and /llms.txt).
// Every number is traceable: see docs/DOCS_SOURCES.md (contract constants, live config read on
// Elysium 12 Dec 2026, deployments/99901.json). No Robinhood content in public docs (owner, 12 Dec).
// Custom blocks (rendered as interactive widgets by /docs-app.js):
//   ::metrics a=label|b=label…   ::curve   ::fees   ::modes   ::timeline   ::snipe
import deployment from "@/lib/chain/deployment-99901.json";
import { OFFICIAL_COUR_TOKEN, pairAssets } from "@/lib/chains/registry";
import { KIT_INTEGRATIONS_MD, KIT_TRADE_MD } from "./kit.gen";

export type DocGroup = "For everyone" | "For builders" | "Legal";
export interface Doc2 { slug: string; title: string; group: DocGroup; desc: string; md: string }

const d = deployment as unknown as Record<string, string>;
const EXP = "https://elysium.kinetiq.xyz/explorer";
const OWNER = "0xBfD4F1E813A0287918517e2f8F2B57884bD7c488";
const a = (x: string) => `[\`${x}\`](${EXP}/address/${x})`;
/** Pair assets with a USD price on COUR (PriceReader routes, set 19 Dec 2026 — docs/v2/ROUTES.md). The create form reads it live. */
const ROUTED: { symbol: string; label: string; address: string; pool: string }[] = [
  { symbol: "WHYPE", label: "HYPE (WHYPE)", address: "0xba876237b0f021a6c6d852d6c26e107997cc5e81", pool: "HYPE / USDC" },
  { symbol: "KNTQ", label: "KNTQ", address: "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0", pool: "HYPE / KNTQ, cross-checked against KNTQ / USDC (3 %)" },
  { symbol: "wNVDAx", label: "wNVDAx", address: "0x11265018bf2d5a99fb71efae73ad670203c1df44", pool: "HYPE / wNVDAx" },
  { symbol: "EQSPCX", label: "EQSPCX", address: "0x8264c91cedfe6cc078116083d5a3e198c16b1898", pool: "EQSPCX / USDC" },
];
const routedRows = ROUTED.map((r) => `| ${r.label} | ${a(r.address)} | ${r.pool} |`).join("\n");
const ROUTED_SET = new Set(ROUTED.map((r) => r.symbol));
const otherPairs = pairAssets(99901).filter((p) => p.launchable && !ROUTED_SET.has(p.symbol)).map((p) => p.symbol).join(", ");

/** Every number here is a contract constant or a mainnet read (docs/v2/PUBLIC_COPY.md, src/libraries/Constants.sol). */
export const FACTS = {
  supply: 1_000_000_000, startMcUsd: 4000, gradPriceX: 14.967, curveShare: 0.7946, raiseX: 3.08,
  feeMin: 1, feeMax: 10, creatorShare: 80, platformShare: 20, maxInitialBuy: 50,
  taxBps: [null, 2595, 461, 40, 0], minRefLiq: 5000, crossCheck: 3,
  buybackMinOfRaise: 0.4, buybackMaxOfReserve: 2, twapSeconds: 300,
};

/** official $COUR launch terms (owner, 19 Dec 2026) — fixed by the launch transaction, never changeable */
const COUR_TERMS = [
  "| Pair asset | KNTQ (USD-priced: starts at a $4,000 market cap) |",
  "| Creator fee | 3 % on every trade, fixed forever |",
  "| Fee mode | Creator — the creator side (80 % of the fee) goes to the COUR treasury |",
  "| Initial buy | none |",
].join("\n");

export const DOCS2: Doc2[] = [
  // ───────────────────────────── FOR EVERYONE
  {
    slug: "overview", title: "Overview", group: "For everyone",
    desc: "What COUR is and how a token moves from launch to graduation, in one Uniswap v4 pool.",
    md: `COUR is a launchpad on **Elysium**. Anyone can launch a token in one transaction and pair it with a **crypto asset** (HYPE, KNTQ …) or a **stock token**. Every token trades in **its own Uniswap v4 pool** with the COUR hook: first on a bonding curve, then — once the curve sells out — on locked liquidity in the same pool.

::metrics 0=Launch fee|1B=Fixed supply|≈ 15×=Market cap, launch → graduation|80 / 20=Fee split creator / protocol

## How it works
1. **Launch.** Pick a name, ticker, logo, pair asset, a creator fee (1–10 %) and a fee mode. The token and its pool are created in one transaction.
2. **Trade on the curve.** Buyers pay the pair asset and receive tokens; sellers get the pair asset back. The price rises about 15× from launch to graduation (14.97×). A pair with a USD price on COUR starts at a **$4,000** market cap, so graduation is at ≈ $59.9K at the pair's launch price.
3. **Graduate.** When the curve sells out (79.46 % of the supply sold), the COUR hook adds a full-range position in the same pool with the curve's pair asset and the rest of the supply.
4. **Keep trading.** That liquidity is **locked forever in the COUR hook** (owned by the immutable hook, no withdrawal path). The same creator fee keeps applying.

::timeline

## Who earns what
Every trade pays the token's creator fee. **80 %** goes to the creator side (the creator, the holders, or a buyback budget — the creator picks the mode at launch) and **20 %** to the COUR protocol. See [Fees](/docs/fees).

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
Bridge or buy HYPE through the official Elysium / Kinetiq channels, then send it to your wallet on Elysium. Keep a little HYPE for gas.

## HYPE and WHYPE
Contracts handle ERC-20 tokens, so HYPE is wrapped 1:1 into **WHYPE** when a contract needs it. COUR does this for you: when you pay with HYPE, the first step wraps it; when you sell for HYPE, the last step unwraps it. Wrapping and unwrapping have **no fee** (gas only).

## Signing in
On first connect you sign one free message (Sign-In with Ethereum) for this network. It is not a transaction and cannot move funds.`,
  },
  {
    slug: "launching", title: "Launching a token", group: "For everyone",
    desc: "Steps, parameters and limits for a launch.",
    md: `::metrics 0=Launch fee|1–10 %=Creator fee (fixed forever)|4=Fee modes (fixed forever)|≤ 50 %=Initial buy (of supply)

## Steps
1. **Create** → name, ticker, logo, description and links (stored on IPFS).
2. **Pair asset** → HYPE, KNTQ, a stock token, or any other ERC-20 by address. See [Pair assets](/docs/pair-assets).
3. **Start market cap** → automatic ($4,000) when the pair asset has a USD price on COUR; otherwise you set it in the pair asset, and the token shows "USD unavailable".
4. **Creator fee** → 1 % to 10 %.
5. **Fee mode** → Creator, Holders, Buyback or Buyback & burn. You must pick one; see [Fee modes](/docs/fee-modes). **Fee and mode are permanent after launch.**
6. **Initial buy (optional)** → paid in the pair asset, inside the launch transaction.
7. **Launch.** Your wallet shows the steps, numbered on screen: *wrap or swap HYPE into the pair asset* (if needed) → *approve* → *create*.

## Rules the contract enforces
| Rule | Value |
|---|---|
| Launch fee | 0 (gas only) |
| Supply | 1,000,000,000 tokens, 18 decimals, no mint after launch |
| Creator fee | 100–1000 bps, permanent |
| Fee mode | one of four, permanent |
| Pair asset | an ERC-20 with 6–18 decimals, not a COUR token, not blocked by the protocol |
| Start market cap | $4,000 if the pair asset has a USD price on COUR, else set by the creator in the pair asset |
| Initial buy | ≤ 500,000,000 tokens, cannot sell out the curve in the launch transaction |
| Initial buy charges | the creator fee applies; the anti-snipe tax does **not** |
| Launching wallet | must hold the initial buy — or, without one, 0.01 of the pair asset, which the Factory pulls and returns in the same transaction — and approve it to the Factory |

## After launch
Your token page is live immediately. Buys are blocked in the first second and pay a falling anti-snipe tax until second 4 ([Anti-snipe](/docs/anti-snipe)). Creator fees accrue in the FeeVault; claim them from your profile.`,
  },
  {
    slug: "pair-assets", title: "Pair assets", group: "For everyone",
    desc: "What a token can be paired with, which pairs have a USD price, and the risks.",
    md: `A COUR token is always quoted in its **pair asset**: buyers pay it, sellers receive it, and fees are paid in it. Any ERC-20 with 6–18 decimals can be a pair asset, unless the protocol has blocked it.

## Pairs with a USD price
For these assets COUR reads a USD price **at launch** from an on-chain Uniswap v4 pool (a "price route"). A token paired with one starts at a **$4,000** market cap, and the app shows its values in USD.

| Asset | Contract | Price read from |
|---|---|---|
${routedRows}

## Pairs without a USD price
Every other pair asset (in the create form: ${otherPairs}; or any ERC-20 by address) has no USD price on COUR. The creator sets the start market cap **in the pair asset**, and the app shows the token's values in that asset with **"USD unavailable"**.

## How the USD price is used
Only at launch, to set the start market cap. Trading, fees, graduation and buybacks never use it: the curve prices in the pair asset.

Safeguards (contract rules):
| Guard | Value | What it does |
|---|---|---|
| Minimum depth | $5,000 | a priced asset whose pool is thinner cannot be used for launches |
| Cross-check | 3 % | KNTQ: both pools must agree within 3 % |
| Freeze | per asset | the owner can freeze an asset's price; launches with it are refused until unfrozen |
| Fail closed | always | if a priced asset cannot be priced, launches with it are refused — never treated as "no USD price" |

**Risk, stated plainly:** the price is the pool's spot price, which can be moved inside a single transaction. Someone moving the pool could make a launch's start market cap wrong for that launch. The guards reduce this; they do not remove it. Some of these pools use third-party hooks that their owners can change; COUR monitors them. Trading on COUR is not affected.`,
  },
  {
    slug: "trading", title: "Trading & the bonding curve", group: "For everyone",
    desc: "How the curve prices a token, what slippage is, and how multi-step routes work.",
    md: `Each token's curve is a **concentrated liquidity position** held by the COUR hook in the token's own Uniswap v4 pool, between the launch price and the graduation price. Buying moves the price up along it; selling moves it down.

::curve

## Numbers for every token
| | Value |
|---|---|
| Start market cap | $4,000 for a pair with a USD price; otherwise set by the creator in the pair asset. The launch price is rounded up to the pool's tick grid (at most +0.6 %) |
| Graduation price | 14.97 × the launch price (≈ $59.9K market cap from a $4,000 start, at the pair's launch price) |
| Tokens sold at graduation | 794.6 M (79.46 % of the supply) |
| Pair asset in the curve at graduation | ≈ 3.1 × the start market cap (≈ $12.3K from a $4,000 start, at launch prices, before fees) |

## Slippage
cour.fun quotes your trade with the official Uniswap quoter on the token's pool (fee and tax included), then sends it with a 1 % minimum-out. If the price moves more than that before your transaction lands, it reverts and nothing is spent but gas.

## Routes
You can pay with HYPE or with the token's pair asset, and receive either. Each leg is its own wallet step, numbered on screen:
- HYPE → WHYPE is a wrap (no fee).
- HYPE → another pair asset is a Uniswap v4 swap (that pool's fee).
- The COUR buy or sell itself pays the creator fee.

Trades go through the official Uniswap Universal Router, which asks for the standard **Permit2** approval the first time you sell an asset.`,
  },
  {
    slug: "graduation", title: "Graduation & the pool", group: "For everyone",
    desc: "When a curve sells out, what happens to its liquidity, and why it can't be pulled.",
    md: `A curve graduates in the buy that sells its last tokens (79.46 % of the supply sold). If that buy is bigger than what is left, the rest of it fills on the new liquidity, in the same swap.

## What happens in that swap
1. The curve position is used up.
2. The COUR hook adds a **full-range position** in the same pool (tick spacing 60, LP fee 0) with the pair asset the curve raised and the rest of the supply.
3. That position is owned by the COUR hook, which has **no function to remove it**: the liquidity is **locked forever in the COUR hook**. Nobody — not the creator, not COUR — can pull it.
4. Any pair-asset dust left over goes to the protocol.

## After graduation
Trading continues in the same pool. The **COUR hook** charges the same creator fee on every swap (buys: from the amount in; sells: from the amount out), split 80 / 20 like before. The pool itself charges no LP fee.

::timeline`,
  },
  {
    slug: "fees", title: "Fees", group: "For everyone",
    desc: "What a trade costs and where every cent goes — with a calculator.",
    md: `::fees

## The rule
Every trade — before and after graduation — pays the token's **creator fee** (1–10 %, set at launch, never changes), in the pair asset:
- **80 %** → creator side (creator, holders or a buyback budget — the token's [fee mode](/docs/fee-modes))
- **20 %** → COUR protocol

Launch fee 0, no transfer tax on tokens, pool LP fee 0.

## Where it is charged
The COUR hook takes it on every swap in the token's pool: on buys from the pair amount you pay, on sells from the pair amount you receive.

## Other costs
- **Anti-snipe tax** on buys right after a launch: buys are blocked in the first second, then 25.95 %, 4.61 %, 0.40 %, and 0 from second 4. **100 % of it goes to the COUR treasury**; it is not shared with the creator, holders or buybacks. See [Anti-snipe](/docs/anti-snipe).
- **Uniswap pool fees** on the extra legs of a route (e.g. HYPE → KNTQ). Wrap / unwrap is free.
- **Gas** in HYPE.

## Where fees wait
Fees accumulate in the **FeeVault** until claimed: the creator side per token, the protocol side per pair asset (\`claimPlatform\` sends it to the protocol treasury).`,
  },
  {
    slug: "fee-modes", title: "Fee modes & holder rewards", group: "For everyone",
    desc: "The four ways a token can route its 80 % creator side, and how each is paid out.",
    md: `The creator picks one mode at launch. It never changes.

::modes

| Mode | Where the 80 % goes | How it is paid out |
|---|---|---|
| **Creator** | the fee recipient (the creator by default) | \`FeeVault.claim(token)\` — "Claim" on your profile |
| **Holders** | every eligible holder, pro rata to balance | \`FeeVault.claimHolder(token)\` — each holder claims |
| **Buyback** | a buyback budget | the fee recipient triggers each buyback; bought tokens go to the fee recipient |
| **Buyback & burn** | a buyback budget | the fee recipient triggers each buyback; bought tokens are burned (sent to \`0x…dEaD\`, verifiable on the explorer) |

## Buybacks are not automatic
In the Buyback and Buyback & burn modes, a buyback runs only when the token's **fee recipient** (by default the creator) calls \`executeBuyback\` — in both modes, nobody else can. The contract refuses it unless:
- **Minimum:** at least 0.40 % of the token's graduation raise, but never more than the cap below.
- **Maximum per buyback:** 2 % of the pair asset held by the COUR position (the curve before graduation, the locked LP after).
- **Price check:** the pool price is within ±3 % of its 5-minute TWAP (exact band: +3.00 % / −2.92 %).
- **Price history:** the pool has at least 5 minutes (300 seconds) of price history.

The caller sets a minimum number of tokens out. Buybacks pay no fee and no anti-snipe tax.

## Holder rewards
In Holders mode the fee collected in a block is shared **one block later**, over the balances held then. So tokens borrowed and returned within one transaction earn nothing, and a seller does not earn from the fee of their own sale. Claim with \`FeeVault.claimHolder(token)\` from the address that holds the tokens; \`pendingHolder(token, holder)\` shows the amount.

- **Not eligible:** the Uniswap PoolManager, the PositionManager, the COUR hook, the FeeVault, \`0x0\` and \`0x…dEaD\`. While nobody eligible holds the token, the share goes to the fee recipient.
- **Contracts as holders** (another DEX's pool, a bridge, a vault) earn like any holder, but if they cannot call \`claimHolder\` their rewards stay unclaimed in the FeeVault forever. Hold your tokens in a wallet you control.

## Good to know
- The fee recipient can hand over the role in two steps (\`setFeeRecipient\` → \`acceptFeeRecipient\`).
- All payouts are in the token's pair asset.`,
  },
  {
    slug: "anti-snipe", title: "Anti-snipe", group: "For everyone",
    desc: "Buys blocked in the first second, tax fades to 0 by 4s.",
    md: `Bots try to buy in the same block as a launch. COUR blocks buys in the first second and adds a tax on buys for the next three, by **whole seconds since launch**:

::snipe

| Seconds after launch | Tax on buys |
|---|---|
| 0 | buys blocked (they revert) |
| 1 | 25.95 % |
| 2 | 4.61 % |
| 3 | 0.40 % |
| 4 and later | 0 |

The tax is added to the creator fee and taken from the amount you pay. **100 % of it goes to the COUR treasury** — not to the creator, the holders or buybacks. The creator's own initial buy, made inside the launch transaction, does not pay it. Sells are never taxed.`,
  },
  {
    slug: "stock-tokens", title: "Stock tokens", group: "For everyone",
    desc: "What a stock token is on COUR — and what it is not.",
    md: `Stock tokens are ERC-20 tokens **issued by third parties** that aim to give price exposure to a listed stock or fund. COUR does not issue them and has no relationship with their issuers.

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
- **Anyone can launch.** COUR does not review tokens, names, logos or links. A token can copy another project's name.
- **Price impact.** Curves and young pools are thin; large trades move the price a lot. Check the quote.
- **Smart-contract risk.** The contracts had an **internal review only — no independent audit yet**. Bugs can lose funds; transactions cannot be reversed.
- **Launch-price risk.** The USD start value of a launch comes from an on-chain spot price that can be manipulated within a transaction (see [Pair assets](/docs/pair-assets)). Trading prices are not affected.
- **Pair-asset risk.** If a pair asset loses value, is paused or depegs, every COUR token paired with it is affected.
- **Stock tokens** are third-party, not shares, and restricted in some regions ([Stock tokens](/docs/stock-tokens)).
- **Network risk.** Elysium is a young network; RPC outages or reorgs can delay or fail transactions.
- **Admin powers.** The owner can pause new launches, block a pair asset for new launches and freeze an asset's USD price. The owner **cannot** pause trading, change a token's fee or mode, or move user funds ([Contracts](/docs/contracts)).
- **Irreversible.** Graduated liquidity is locked forever in the COUR hook on purpose; nobody can recover it.`,
  },
  {
    slug: "cour", title: "$COUR", group: "For everyone",
    desc: "COUR's own token.",
    md: (OFFICIAL_COUR_TOKEN
      ? `**$COUR is live on Elysium.** It launched on cour.fun with the same contracts and rules as every other token.

| $COUR | |
|---|---|
| Contract | ${a(OFFICIAL_COUR_TOKEN)} |
| Network | Elysium |
| Supply | 1,000,000,000 $COUR (18 decimals) |
${COUR_TERMS}

Only this address is the official $COUR. On cour.fun it carries a gold **Official** badge; any other token named COUR is shown as "Not the official COUR".`
      : `**$COUR launches on cour.fun**, with the same contracts and rules as every other token. Its contract address will be published here, and on cour.fun it will carry a gold **Official** badge. Until then, no token is the official $COUR.

| $COUR at launch | |
|---|---|
| Network | Elysium |
| Supply | 1,000,000,000 $COUR (18 decimals) |
${COUR_TERMS}`) + `

## Good to know

- Plans for $COUR are on the [Roadmap](/roadmap). They are plans of the COUR team, not rules written into the $COUR contract, and they can change; any change is announced first.
- $COUR can lose value like any token. Nothing here is investment advice. See [Risks](/docs/risks).`,
  },
  {
    slug: "faq", title: "FAQ & Glossary", group: "For everyone",
    desc: "Short answers and the words used in these docs.",
    md: `## FAQ
**Why do I sign a message when I connect?** It proves you own the wallet (Sign-In with Ethereum). It is free and cannot move funds.

**Why several wallet pop-ups for one trade?** Each leg is a transaction: wrap or swap HYPE, approve, then trade. The screen shows "Step i of n".

**Can a token be rugged by pulling liquidity?** No. Before graduation the liquidity is the curve, held by the COUR hook; after graduation it is locked forever in the COUR hook. Nobody can pull it. A creator can still sell the tokens they bought.

**Can COUR freeze my tokens?** No. Tokens have no owner, blacklist or pause.

**Where are my fees?** Creator fees: profile → Claim. Holder rewards (Holders mode): the token page.

## Glossary
| Term | Meaning |
|---|---|
| Pair asset | what a token is bought and sold for (HYPE, KNTQ, a stock token …) |
| Bonding curve | the token's liquidity before graduation: a position held by the COUR hook in the token's pool |
| Graduation | the swap that sells out the curve; the hook then adds locked full-range liquidity |
| Creator fee | the token's fee, 1–10 %, split 80 / 20 |
| WHYPE | wrapped HYPE, 1:1 |
| Permit2 | Uniswap's standard approval contract, used by the Universal Router |`,
  },
  // ───────────────────────────── FOR BUILDERS
  {
    slug: "integrations", title: "Integrations", group: "For builders",
    desc: "Everything a bot, terminal or aggregator needs to list and trade COUR tokens: contracts, events, quotes, fees, brand.",
    md: KIT_INTEGRATIONS_MD,
  },
  {
    slug: "trade-via-contract", title: "Trade via contract", group: "For builders",
    desc: "Quote, buy and sell any COUR token from your own code, before and after graduation.",
    md: KIT_TRADE_MD,
  },
  {
    slug: "contracts", title: "Contracts", group: "For builders",
    desc: "Every COUR contract on Elysium, who owns it, and what the owner can do.",
    md: `Elysium (chain 99901), verified on the explorer (MIT). Deployment block 27276822.

| Contract | Address |
|---|---|
| Factory | ${a(d.factory)} |
| Hook (Uniswap v4) | ${a(d.hook)} |
| FeeVault | ${a(d.feeVault)} |
| PriceReader | ${a(d.priceReader)} |

Third-party (Uniswap v4 on Elysium): PoolManager ${a(d.poolManager)}, Universal Router ${a(d.universalRouter)}, V4Quoter ${a(d.v4Quoter)}, StateView ${a(d.stateView)}, Permit2 ${a(d.permit2)}, WHYPE ${a(d.whype)}.

No contract is upgradeable. The COUR hook has no owner.

## Owner
Factory, FeeVault and PriceReader are owned by ${a(OWNER)} (Ownable2Step). It is also the protocol treasury.

| The owner can | Function |
|---|---|
| Pause / resume new launches | \`Factory.setLaunchesPaused\` |
| Set the USD start market cap, the minimum price-pool depth and the launch fee, for future launches | \`Factory.setLaunchParams\` |
| Block a pair asset for new launches; allow only curated pair assets | \`Factory.setQuoteDenied / setQuoteCurated / setCustomQuoteEnabled\` |
| Set or repoint an asset's USD price route, toggle its cross-check, freeze it, set an external price source | \`PriceReader.setRoute / setCrossCheck / setFrozen / setExternalSource\` |
| Change the protocol treasury | \`FeeVault.setTreasury\` |

| The owner cannot | |
|---|---|
| Pause trading or graduation | no such function |
| Change a token's fee, mode, supply or pool | fixed per token at launch |
| Move user tokens or fees owed to creators / holders | no such function |
| Remove graduated liquidity | owned by the COUR hook, which has no withdrawal path |
| Upgrade any contract | no proxies |`,
  },
  {
    slug: "api", title: "Public API", group: "For builders",
    desc: "Read-only HTTP endpoints served by cour.fun.",
    md: `All endpoints are \`GET\`, read-only, JSON. \`/api/public/*\` and \`/tokenlist.json\` are open to any origin; the others are same-origin. Please poll no faster than every 2 s.

| Endpoint | Returns |
|---|---|
| \`/api/public/token/<address>\` | one token straight from the contracts: phase, price, market cap, progress, pool key (CORS open, 60/min). 404 for addresses the COUR Factory did not launch |
| \`/tokenlist.json\` | listed COUR tokens in the Uniswap token-lists format |
| \`/api/ix/tokens?filter=new\\|trending24h\\|graduated&limit=\` | token list |
| \`/api/ix/token/<address>\` | one token (price, volume, trade count) |
| \`/api/ix/trades?token=<address>&trader=<address>&limit=\` | trades, newest first |
| \`/api/ix/candles?token=<address>&interval=1m\\|1h\\|1d&limit=\` | OHLC in pair asset and USD |
| \`/api/ix/holders?token=<address>&limit=\` | holders by balance |
| \`/api/ix/portfolio/<wallet>\` | positions + volume of a wallet |
| \`/api/ix/top-users?window=24h\` | 24 h leaderboard |
| \`/api/token-image/<address>\` | the token's logo from its metadata (PNG, JPEG, WebP or GIF) |
| \`/api/launch-status\` | whether launches are open |
| \`/llms.txt\` | these docs as plain Markdown |

Amounts are raw integers (token: 18 decimals; pair asset: its own decimals). USD fields are \`null\` for tokens whose pair asset has no USD price on COUR.`,
  },
  {
    slug: "events", title: "Events & ABIs", group: "For builders",
    desc: "What the contracts emit.",
    md: `| Event | Emitted by | When |
|---|---|---|
| \`TokenLaunched(token, poolId, creator, quote, creatorFeeBps, creatorMode, feeRecipient, startSqrtPriceX96, startMcQuote, graduationRaise, usdPriced, metadataURI)\` | Factory | a token is created |
| \`Trade(token, sender, isBuy, quoteAmount, tokenAmount, fee, tax, sqrtPriceX96)\` | Hook | every buy / sell, before and after graduation (\`sender\` is the router: the trader is the transaction sender) |
| \`Graduated(token, poolId, tokenLiquidity, quoteLiquidity, liquidity)\` | Hook | the curve sells out; the locked LP is added |
| \`FeeTaken(token, amount, toCreatorSide, toPlatform)\` | FeeVault | every creator fee |
| \`FeeClaimed\` / \`HolderClaimed\` / \`PlatformClaimed\` | FeeVault | claims |
| \`BuybackExecuted(token, quoteIn, tokensOut, burned)\` | FeeVault | buybacks |
| \`FeeRecipientChanged\` | FeeVault | recipient handover |
| \`LaunchesPausedSet\`, \`LaunchParamsSet\`, \`QuoteDeniedSet\`, \`QuoteCuratedSet\`, \`CustomQuoteEnabledSet\`, \`TreasurySet\` | Factory / FeeVault | admin changes |

Verified sources and ABIs are on the explorer pages listed in [Contracts](/docs/contracts). topic0 of each event: [Integrations](/docs/integrations).`,
  },
  {
    slug: "security", title: "Security", group: "For builders",
    desc: "Review status and how to report a bug.",
    md: `**Status: internal review only. No independent audit has been done yet.** We will publish one here when it exists.

What has been done: unit, fuzz and invariant tests (9 invariants at 10,000 runs each, including "the vault stays solvent" and "locked liquidity never decreases"); fork tests against Elysium mainnet (launch, trades, graduation, all four fee modes); an internal multi-pass review whose findings were fixed or documented before deployment. Token contracts have no owner, mint, blacklist, pause or transfer tax.

**Report a bug:** message the team privately on [Discord](https://discord.gg/xun9eKAC5) or [X](https://x.com/courdotfun), or email courdotfun@gmail.com. Please don't disclose publicly before we reply.`,
  },
  {
    slug: "changelog", title: "Changelog", group: "For builders",
    desc: "What changed and when.",
    md: `| Date | Change |
|---|---|
| 18 Dec 2026 | COUR contracts deployed on Elysium (block 27276822): one Uniswap v4 pool per token with the COUR hook, liquidity locked forever in the hook, any ERC-20 as pair asset |
| 13 Dec 2026 | cour.fun moves to Elysium |`,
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
