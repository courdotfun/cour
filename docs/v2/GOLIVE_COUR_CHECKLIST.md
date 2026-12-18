# $COUR launch — one-screen checklist (go-live steps 3–5)

Page: `script/owner/admin.html` (serve locally: `npx serve script/owner`). MetaMask account **0xBfD4…c488**, network
**Elysium (chain 99901)**. Every step: press *Simulate* first, the page shows "Simulation OK" before MetaMask opens.
In MetaMask check **From**, **To**, the first bytes of **Data** (Hex tab) and **Value = 0**. Anything else → Reject.

| # | Button (section) | MetaMask: To | Function / Data starts with | Value | Check before confirming |
|---|---|---|---|---|---|
| 1 | **Open public launches** (type `OPEN`) — "open public launches" | Factory `0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD` | `setLaunchesPaused(false)` · `0x618701e5` … ends `…0000` | 0 | page shows `launchesPaused: true` before; after: `false` |
| 2 | **Approve 0.01 KNTQ** — "Launch the official $COUR" | KNTQ `0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0` | `approve` · `0x095ea7b3` · spender = Factory `0x23f3…c3fD` · amount **0.01 KNTQ** (`0x2386f26fc10000`) | 0 | MetaMask "spending cap" = **0.01 KNTQ**, spender = Factory |
| 3 | type `COUR` → **Simulate launch** | — (no transaction) | — | — | log: "Simulation OK — $COUR will be **0x1E31693575F6C12291be82cF06C689d724ddb4d5**" |
| 4 | **Launch $COUR** | Factory `0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD` | `createToken` · `0xbe5507c6` (612 bytes) | 0 | gas ≈ 2.1 M (limit 1.5×), fee ≈ 0.003 HYPE; after: "Confirmed", token = the address above |
| 5 | **Pause public launches** — "open public launches" | Factory `0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD` | `setLaunchesPaused(true)` · `0x618701e5` … ends `…0001` | 0 | page shows `launchesPaused: true` again |

Fixed launch parameters (in the calldata, dry-run on a fork): name/symbol **COUR**, pair **KNTQ** (start $4,000),
creator fee **300 bps**, mode **CREATOR**, fee recipient **0xBfD4…c488**, initial buy **0**, metadata
`ipfs://QmcfQRSKk2eLSEW1mZ7bMVTYTdfgQNgBG51Yd8mHYMhkuN`, salt keccak256("COUR official token").

Stop and report if: the simulated address is not `0x1E31…b4d5`, any simulation reverts, MetaMask shows a different
To / Data / a non-zero Value, or the page says a token already exists. Between steps 1 and 5 public launches are open
(≈ 1 minute); step 5 closes them until the badge is live (steps 6–10 in docs/v2/STAGE2C.md).
