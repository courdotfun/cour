# Domain whitelist / false-positive drafts — cour.fun

Goal: wallet security warnings ("This website carries a phishing risk") must not appear on
**cour.fun** before 13 Dec 2026. Owner submits (most forms need the owner's account/email).
Submission URLs below are the usual channels; **confirm each one is still current before
sending** (not re-verified for this draft).

## Shared facts (paste into every form)

| Field | Value |
|---|---|
| Project | COUR — launchpad for community tokens and stock-token pairs (bonding curve → Uniswap v4) |
| Domains | `cour.fun`, `www.cour.fun` (production). Testing only: `preview.cour.fun` |
| Chain | Robinhood Chain (chainId 4663). Elysium (99901) planned |
| Contracts (verified on robin.etherscan.io) | Factory `0x771a90Ff8E9Be8dC9091494D9466C35D162c0f4C` · Router `0x835Afd54F9BA20b18b6807B44886123E85A586f9` · FeeVault `0x69263a34BebDeF24Db3384bfdf9c52794B3a0C76` · Hook `0xD516b7F1F5F8556b731c5eaA1F0B0E19b080A0CC` · PriceReader `0xF7C914E7B7580a7653DcC3b7574bf041F615e359` · CurveImpl `0x7E9dc67a6e0ADF7F35045569efdaE1424D023c00` · GraduationImpl `0xD98f73470D88CDFaCc55a63D34A341bC53efFCc7` |
| Owner of contracts | Safe 2-of-3 `0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2` |
| Official links | X https://x.com/courdotfun · Discord https://discord.gg/xun9eKAC5 · Docs https://cour.fun/docs |
| What users sign | One free EIP-4361 (Sign-In with Ethereum) message per network: domain = the page's host, nonce, chain ID, issued/expiry time. No `eth_sign`, no permit / unlimited approvals to unknown addresses. Trades call only the Router/Factory above; ERC-20 approvals are for the exact amount to those contracts |
| Contact | (owner email) |

## 1. Bitget Wallet
- Where: in-app **Me → Help & Support → Feedback**, or Bitget Wallet support / security report form
  (dApp whitelist request). Attach a screenshot of the warning on cour.fun.
- Text: "cour.fun is flagged as phishing risk in the Bitget Wallet dApp browser. It is the official
  site of COUR, a launchpad on Robinhood Chain (4663). Verified contracts and official links below.
  Please review and remove the flag / add it to the dApp whitelist." + shared facts.

## 2. GoPlus Security (dApp security API used by many wallets)
- Where: GoPlus "dApp security" / false-positive report (gopluslabs.io → contact / report).
- Text: request a review of `cour.fun` (dApp) and the 7 contract addresses (chain 4663) as benign;
  mention they are verified and owned by a Safe.

## 3. MetaMask — eth-phishing-detect
- Where: GitHub `MetaMask/eth-phishing-detect` → new issue "False positive: cour.fun" (template in
  the repo). Only needed if MetaMask actually blocks cour.fun (check first).
- Text: domain, project description, official X/Discord, contract list, statement that cour.fun is
  not impersonating any brand.

## 4. Blockaid (used by MetaMask, Coinbase Wallet, others for transaction/site warnings)
- Where: Blockaid false-positive / dApp verification form (blockaid.io → "Report a false positive").
- Text: shared facts + the exact warning text and wallet where it appears.

## 5. Trust Wallet
- Where: support.trustwallet.com → submit a request (dApp flagged) ; attach screenshot.
- Text: shared facts.

## Checklist
- [ ] Reproduce the warning on **cour.fun** (not a *.vercel.app preview: those are flagged as a
      class) in Bitget, Trust, MetaMask mobile; screenshot each.
- [ ] Submit 1–5; record date + ticket numbers here.
- [ ] Re-test 24–48 h later.
