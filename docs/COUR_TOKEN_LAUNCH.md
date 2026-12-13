# $COUR — launch package (Monday 14 Dec 2026, evening WIB)

**Status: APPROVED by owner 12 Dec (pair HYPE, fee 3 %, **all trading fees to the protocol** → mode CREATOR with fee recipient = treasury, initial buy ≤ 1 %, name/symbol COUR, Monday 14 Dec 20:00 WIB). Nothing launched yet.** $COUR is launched by you (owner EOA
`0xBfD4…c488`) through cour.fun like any token — same contracts, same rules, no special powers.

## 1. Recommended parameters

| Parameter | Recommendation | Why | Alternatives |
|---|---|---|---|
| Pair | **HYPE** (WHYPE behind the scenes) | deepest liquidity on Elysium (HYPE/USDC v4 pool is the price source for everything), no extra issuer risk, one-step wrap; buyers pay HYPE directly | KNTQ: thinner, adds Kinetiq-token risk and an extra hop |
| Creator fee | **3 %** (owner decision) | all of it ends at the protocol treasury (see mode) | 1 % (min) … 10 % (max) — fixed forever at launch |
| Fee mode (where the 80 % goes) | **CREATOR**, fee recipient = treasury EOA `0xBfD4…c488` (owner decision: 100 % of fees to the protocol, none to holders) | the 80 % creator side is claimable by the treasury (`FeeVault.claim`), the 20 % platform side goes to the same treasury (`claimPlatform`) | HOLDERS / BUYBACK / BUYBACK_BURN (not chosen) |
| Per $100 traded (3 %, CREATOR → treasury) | protocol **$3.00** total = $2.40 creator side (`claim`) + $0.60 platform side (`claimPlatform`); holders $0 | 80/20 split from `Constants.CREATOR_SHARE_BPS = 8000` | — |
| Initial buy (creator) | **≤ 1 % of supply ≈ 0.68 HYPE** (≈ $40 at HYPE $59.42) | shows skin in the game without a large insider bag; disclosed publicly | 2 % ≈ 1.37 HYPE · 5 % ≈ 3.53 HYPE (contract max 50 % ≈ 63 HYPE) |
| Name / symbol | **COUR** / **COUR** | — | — |
| Logo | your official COUR mark (needs your file; the app icon `cour-mark.svg` is a placeholder) | — | — |
| Description (≤160 chars) | "The official token of COUR, the launchpad for tokens paired with crypto and tokenized stocks on Elysium." | factual, no yield promise | — |
| Links | X `https://x.com/courdotfun` · Discord `https://discord.gg/xun9eKAC5` · Website `https://cour.fun` | official channels only | — |
| Fee recipient | **treasury = owner EOA `0xBfD4…c488`** (receives the 80 % creator side) | fixed at launch | — |

Curve facts for every token (from `Constants.sol` + curve config, verifiable on-chain):
1,000,000,000 supply · start market cap $4,000 · graduation at $60,000 (price ×15) · graduation after
**79.5 %** of supply is sold ≈ **$12,313 paid in ≈ 207 HYPE** (HYPE $59.42, before fees) · launch fee 0 ·
anti-snipe: 99 % tax at launch, falling to 0 over **5 seconds** · at graduation the liquidity goes to a
Uniswap v4 pool and the LP NFT is sent to `0x…dEaD` (cannot be removed).

## 2. Anti-honeypot check (what $COUR will look like)

**No public checker supports Elysium yet** (checked 12 Dec): GoPlus `supported_chains` lists 46 chains
(Robinhood 4663 yes, Elysium 99901 no); honeypot.is supports only Ethereum, BSC, Base; De.Fi and
TokenSniffer refused automated access (403). So we publish our own reproducible check:

`node app/test/e2e-wallet/honeypot-check.mjs <token>` on an Elysium mainnet fork — 3 fresh wallets:
A buys, sends half to B, B sends 10 % to C, then **A, B and C all sell**; plus a bytecode scan for
owner/admin functions. Results (`docs/evidence/2026-12-12/honeypot-check-coink-gicor.json`):

| Token | Pair / fee | Every wallet could sell | Transfer tax | Owner/admin functions | Round-trip cost |
|---|---|---|---|---|---|
| COINK `0x564b…c1a3` | WHYPE / 3 % | ✅ A, B, C | none (exact amounts) | none | 5.91 % (= 2 × 3 % fee + price impact) |
| GICOR `0xf1b3…8802` | KNTQ / 5 % | ✅ A, B, C | none | none | 9.75 % (= 2 × 5 % + impact) |

Token contract facts (`src/COURToken.sol`): supply minted once to the curve; **no mint, burn, owner,
blacklist, pause or transfer tax**. The only hook notifies the holder-rewards vault in HOLDERS mode and is
built never to revert for normal transfers. $COUR will be checked the same way **right after launch** and
the result published.

## 3. Public transparency text (draft — EN, post on X/Discord and pin)

> **$COUR is live on Elysium.**
> Contract: `<address>` · Pair: HYPE · Trading fee: 3 %, fixed forever, **100 % to the COUR protocol treasury** (`0xBfD4…c488`). $COUR holders do not receive fee revenue.
>
> How it was launched: through cour.fun, by the team wallet `0xBfD4…c488`, with the same contracts and rules as every token. No presale, no private allocation, no team tokens.
> Team initial buy: `<x>` HYPE for `<y>` $COUR (`<z>` % of supply) in the launch transaction — visible on-chain.
> Supply: 1,000,000,000, minted once to the bonding curve. The token has no owner, no mint, no blacklist, no pause, no transfer tax.
> Graduation at $60K market cap: liquidity moves to Uniswap v4 and the LP NFT is burned to 0x…dEaD.
> Anti-snipe: buys in the first 5 seconds pay a falling tax (99 % → 0). Don't rush.
> What the team CAN do (owner of the launchpad contracts, not of $COUR): pause new launches, enable/disable pair assets, freeze a pair asset's price feed. The team cannot pause trading or move anyone's tokens.
> Security: internal review only — no independent audit yet. Trading new tokens is risky; you can lose what you put in. Not financial advice.
> Independent check: `<link to the published honeypot-check result>`.

## 4. Runbook (T = launch time, proposal **20:00 WIB**)

| Time | Who | Step |
|---|---|---|
| T-120 | Owner team | Launch is done by the COUR team through cour.fun → Create (owner decision 12 Dec); logo is handled by the team |
| T-90 | Claude | Fork dry run with the exact parameters: launch $COUR on an Elysium fork from a test wallet, run `honeypot-check.mjs`, check the Official badge renders |
| T-60 | Claude | Health round: indexer lag, Alchemy, Vercel errors, cour.fun up; `launchesPaused=false`, WHYPE pair active, WHYPE price live (admin page) |
| T-30 | Owner | Fund the owner EOA with ≥ initial buy + 0.05 HYPE gas; open cour.fun in Bitget/MetaMask, connect, sign |
| T-10 | Owner | Fill Create: name/symbol/logo/description/links, pair **HYPE**, fee **3 %**, mode **Creator**, fee recipient **= treasury (owner EOA)**, initial buy; **don't press Launch yet** |
| T-0 | Owner | **Launch** → 3 wallet steps: wrap HYPE → approve WHYPE → create. Paste the tx hash in chat |
| T+1 | Claude | Verify on-chain: creator = owner, fee **300 bps**, mode **0 (CREATOR)**, feeRecipient = `0xBfD4…c488`, pair WHYPE, initial buy amount, metadata/logo; write `docs/evidence/2026-12-14/cour-launch.txt` |
| T+2 | Claude | `honeypot-check.mjs <COUR>` on a fresh fork → publish JSON |
| T+3 | Claude | Official badge: set Vercel env `OFFICIAL_COUR_ADDRESS=<CA>` (Production + Preview) → production redeploy (~3 min) → check: gold check + "Official" next to $COUR everywhere, $COUR pinned first in every list and in Crypto, any other "COUR" shown as `$COUR·abcd` with "Not the official COUR" |
| T+8 | Owner | Post the transparency text (filled) + pin; Discord announcement |
| T+10 → T+120 | Claude | Watch trades/price/indexer every 10 min; report anything abnormal immediately |
| If anything fails | Owner | Do not relaunch in panic. A failed launch tx costs only gas; we diagnose first. Emergency buttons: GO_LIVE_ELYSIUM_PLAN.md §4 |

## Approve?
Reply with: pair, fee %, mode, initial buy (HYPE or % of supply), launch time, and send the logo.
