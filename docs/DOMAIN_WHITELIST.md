# Domain whitelist / false-positive requests — cour.fun (Elysium, final)

> **FINAL — 13 Dec 2026.** cour.fun + www.cour.fun serve the Elysium app since **13 Dec 2026 15:27 UTC**. Robinhood is not
> shown anywhere on the site. Submit only after you see a warning on **cour.fun** itself (not preview / *.vercel.app).

Goal: no "phishing risk" warning on **cour.fun** in Bitget, MetaMask, Trust, or GoPlus/Blockaid-powered
wallets. **You submit** (the forms need your account/email); this file is the copy-paste pack.
Links were checked on **12 Dec 2026** by fetching them; the result is written next to each one.

## Shared facts (paste into every form)

| Field | Value |
|---|---|
| Project | COUR — launchpad for community tokens paired with crypto (HYPE, KNTQ) or tokenized stocks; bonding curve → Uniswap v4 |
| Domains | `cour.fun` (canonical), `www.cour.fun` (308 → cour.fun). Live on Elysium since 13 Dec 2026. Test only: `preview.cour.fun` |
| Hosting | Vercel (TLS by Vercel). Link-preview image `https://cour.fun/og/cour-og.png` |
| Chain | **Elysium (chain ID 99901)**, native gas token HYPE |
| Owner of all contracts | EOA `0xBfD4F1E813A0287918517e2f8F2B57884bD7c488` (Ownable2Step, accepted 12 Dec 2026) |
| Contracts (verified, Elysium explorer) | Factory `0x6F0B7F6D5818998B0000eEeD4D1FEfbed7Cbee10` · Router `0x6C3229f0BC33bD8d3709c0215d62BBF099C907F6` · FeeVault `0x4f07776ccca39C37263f903F817b6F207538BB7D` · PriceReaderV4 `0xB95A3c6296ffb228EC4ce825F29F4CC3D4ACD006` · Hook `0xc13a12318251A85D1819714d9972d8D4D4A8a0CC` · CurveImpl `0xa71d3e3F67FDEfd7910A27dB35759F4D1ede2df7` · GraduationImpl `0xAa76ba8FfE95DaC40eDd0dA2B397eB48C8E46F39` |
| Explorer links | `https://elysium.kinetiq.xyz/explorer/address/<address>` |
| Third-party contracts the app calls | Uniswap v4 Universal Router `0xa13f7611115752deb2b13813bdde16a5073e4b45`, Permit2 `0x000000000022D473030F116dDEE9F6B43aC78BA3`, WHYPE `0xba876237b0f021a6c6d852d6c26e107997cc5e81` |
| Official links | X https://x.com/courdotfun · Discord https://discord.gg/xun9eKAC5 · Docs https://cour.fun/docs |
| What users sign | One free Sign-In with Ethereum (EIP-4361) message per network (domain = page host, nonce, chain ID, expiry). No `eth_sign`. Approvals: exact amount to the COUR Router/Factory; for swaps back to HYPE, the standard Uniswap Permit2 approval to the Universal Router |
| Token contract | Fixed 1B supply minted once to its bonding curve; no mint, owner, blacklist, pause or transfer tax (fork simulation: `docs/evidence/2026-12-12/honeypot-check-coink-gicor.json`) |
| Contact | (your email) |

## 1. Bitget Wallet
- **Channel:** in-app **Me → Help & Support → Feedback** (dApp flagged) — the reliable route.
  Web: `https://web3.bitget.com` → Help center / *Contact us* (`https://web3.bitget.com/about?Contact_us`).
  *Checked 12 Dec:* web3.bitget.com loads (200); `…/en/support` returned **502** twice → use the in-app form.
- Attach: screenshot of the warning on cour.fun inside Bitget.
- Text: "cour.fun is the official site of COUR, a token launchpad on Elysium (chain 99901). It is flagged
  as a phishing risk in the Bitget Wallet dApp browser. Verified contracts and official links below —
  please review and remove the flag." + shared facts.

## 2. GoPlus Security
- **Channel:** no public web form found. Use the **Technical Support email / Telegram / Discord** listed on
  `https://gopluslabs.io` (page loads, 200; addresses are behind Cloudflare email protection — open in a browser).
  Phishing API reference (to check the domain first): `https://docs.gopluslabs.io/reference/phishingsiteusingget`.
- Note: GoPlus **token security does not list chain 99901** (supported_chains checked 12 Dec: 46 chains, incl. Robinhood 4663, not Elysium) — ask them to add Elysium.
- Text: request review of the dApp `cour.fun` + the contract list as benign.

## 3. MetaMask (eth-phishing-detect + ChainPatrol)
- **Check first:** `https://app.chainpatrol.io/search` (the repo README points there to see why a domain is blocked).
- **ChainPatrol:** if the search shows cour.fun as blocked, use the dispute / false-positive option on that result (needs a login).
- **Channel:** GitHub `https://github.com/MetaMask/eth-phishing-detect` (repo loads, 200) → *Issues → New issue*
  ("False positive: cour.fun"); needs a GitHub login. Only if MetaMask actually warns on cour.fun.

## 4. Blockaid (MetaMask, Coinbase Wallet, others)
- **Channel:** `https://report.blockaid.io/` ("Report an Issue" from blockaid.io footer; portal loads, 200 —
  the form itself renders in the browser). Alternative: `https://www.blockaid.io/contact`.
- Text: shared facts + the exact warning text and the wallet showing it.

## 5. Trust Wallet
- **Channel:** `https://help.trustwallet.com/` (support.trustwallet.com redirects here; 200) → *Submit a request*
  (dApp flagged), or `support@trustwallet.com`.
- Attach a screenshot; shared facts.

## Checklist
- [ ] After go-live, reproduce on **cour.fun** (not preview / *.vercel.app) in Bitget, Trust, MetaMask mobile; screenshot each.
- [ ] Submit 1–5 (only where a warning appears); write date + ticket number here.
- [ ] Re-test 24–48 h later.
