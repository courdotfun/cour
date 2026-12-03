# HANDOVER — COUR admin ownership → Safe 2-of-3 (direct owner, NO Timelock) (chain 4663)

> **RESOLVED 2026-12-03 (go-live): NO 48h Timelock.** `owner()` of **Factory, PriceReader,
> FeeVault, Router** is the **Safe 2-of-3 `0xDca6…7fA2`** directly and **permanently** (this is
> the final state — option (c2) below). The `04_HandOver` Timelock step is **DROPPED, not deferred.**
> The deployer EOA has no admin power (`DEPLOYER_PK` removed). `src/` stays frozen
> (`audit-freeze-v1`); no contract redeploy. Allowlist stays ON until the user signs it off.
> Rationale + accepted risk: `docs/DECISIONS.md` & `docs/RISKS.md` (2026-12-03).

## Status
- [x] **Safe 2-of-3 created** — `MULTISIG=0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2`
      (2026-11-13). On-chain verified: `VERSION()=1.4.1`, `getThreshold()=2`,
      `getOwners()` = OWNER_1/2/3. Saved to `.env` + `deployments/4663.json`.
- [x] **Ownership model chosen: OPTION (a) → finalized as (c2) on 2026-12-03** — Safe is the
      **direct, permanent** owner. NO Timelock will be installed (go-live decision).
- [x] **Ownership transfer to Safe INITIATED** (2026-11-13, `09_TransferOwnershipToSafe`)
      — on-chain `pendingOwner` = Safe on factory/priceReader/feeVault/router.
- [x] **Safe `acceptOwnership` (2-of-3) DONE** (2026-11-16) — signed via MetaMask
      (`script/safe/signer.html`), MultiSend `acceptOwnership()`×4, safeTxHash
      `0x50e1…6ed1`, tx `0xf93b0270b7c3bff8da1fcbe22a15dcd352aec8d1f7eed7cf71bbe2edec121b15`
      (block 115869100, executed by owner #1 `0x5945…5527`).
- [x] **Verified `owner()` == Safe for all 4** and `pendingOwner()==0` (fast incident
      response now live via 2-of-3). Monitor `/health ok:true`, snapshot `owners=Safe`.
- [x] **`DEPLOYER_PK` removed from `.env`** (2026-11-16) — key stays on the hardware
      wallet; admin now flows through the Safe only (no CI/service depends on it).
- [x] ~~(LATER, before public) `04_HandOver` → 48h Timelock~~ **DROPPED 2026-12-03** — no Timelock;
      Safe 2-of-3 is the final direct owner. Next admin action is the user signing
      `setLaunchAllowlistEnabled(false)` (see `script/safe/openAllowlist.safe-tx.json`).

> `owner()` of factory/priceReader/feeVault/router is now the **Safe 2-of-3**
> (`0xDca6…7fA2`); `pendingOwner()==0`. Ownable2Step handover (option a) is COMPLETE.

### ▶ Option (a) — Safe accepts ownership (2-of-3) — NO Safe UI  ✅ DONE 2026-11-16

> ✅ **Executed 2026-11-16** — tx `0xf93b0270b7c3bff8da1fcbe22a15dcd352aec8d1f7eed7cf71bbe2edec121b15`
> (block 115869100). `owner()==Safe`, `pendingOwner()==0` on all four. The procedure
> below (and the MetaMask walkthrough further down) is kept as the reference/runbook,
> e.g. for the incident `setLaunchesPaused` flow which reuses the same mechanism.

app.safe.global does not support chain 4663, so we drive the Safe with **cast**
(scripts in `script/safe/`, end-to-end dry-run PASSED on an anvil fork of 4663 —
`bash script/safe/simulate.sh`). One MultiSend transaction accepts ownership of all
four contracts at once.

**Who signs:** any **two** of the three Safe owners
(`0x5945…5527`, `0x4e28…EE0E`, `0x4B24…F1f7`). Signing is **offline (no RPC)**.
**Executor = owner #1 (`0x5945…5527`)** — it has the most ETH for gas.

**Step 0 — generate + dry-run** (prints the hash, nonce, decoded batch, and the
EIP-712 file so you can match your device screen):
```bash
RPC_URL=<your-4663-rpc> bash script/safe/accept-ownership.sh
```
Expected (Safe nonce 0): one MultiSend (operation=1) to MultiSendCallOnly, batch =
4× `acceptOwnership()` on Factory/PriceReader/FeeVault/Router, and
```
safeTxHash = 0x50e1cbdcc3e4415524c4bde858850320f113c68209a5aa0bb1ecb54eaa2a6ed1
```

**Step 1 — two owners sign.** Hardware wallets usually REFUSE raw-hash blind
signing, so use **path (a)**; only if the device rejects typed data, use **path (b)**.
Both are auto-detected + verified by `exec.sh`.
```bash
# (a) EIP-712 typed data — PREFERRED (device shows the SafeTx fields):
cast wallet sign --ledger --data --from-file script/safe/out/accept-712.json
#   Trezor: swap --ledger for --trezor. Signature is used as-is (v=27/28).

# (b) eth_sign fallback (device blind-signs the hash; exec.sh adjusts v to 31/32):
cast wallet sign --ledger 0x50e1cbdcc3e4415524c4bde858850320f113c68209a5aa0bb1ecb54eaa2a6ed1
```
Each prints a `0x…` (65-byte) signature; record which **owner address** produced each.
(Both paths are validated end-to-end on an anvil fork — `script/safe/simulate.sh`
signs one owner via (a) and one via (b) in the same tx and passes.)

**Step 2 — owner #1 executes** (needs gas). `exec.sh` auto-detects each signature's
scheme, verifies BOTH against `Safe.checkNSignatures` AND simulates the full
execTransaction (eth_call) before broadcasting — it refuses if anything is off:
```bash
RPC_URL=<your-4663-rpc> bash script/safe/exec.sh script/safe/out/accept.env \
  <ownerAddrA> <sigA> <ownerAddrB> <sigB> --ledger   # --ledger = owner #1's device
```

> ⚠️ RPC note: on the Indosat/ISP network `rpc.mainnet.chain.robinhood.com` is
> DNS-hijacked. For the execute step either (a) switch your DNS to 1.1.1.1/8.8.8.8
> or use a VPN, or (b) run the local forwarding proxy and set
> `RPC_URL=http://127.0.0.1:8599` (see `docs/REPORT_GOLIVE.md`). **Signing (step 1)
> needs no RPC**, so owners on any network can sign.

**Step 3 — verify** `owner()` == the Safe on all four:
```bash
for C in 0x771a90Ff8E9Be8dC9091494D9466C35D162c0f4C \
         0xF7C914E7B7580a7653DcC3b7574bf041F615e359 \
         0x69263a34BebDeF24Db3384bfdf9c52794B3a0C76 \
         0x835Afd54F9BA20b18b6807B44886123E85A586f9; do
  cast call $C 'owner()(address)' --rpc-url <your-4663-rpc>
done
# all four must print 0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2
```

From that point the Safe (2-of-3) can `setLaunchesPaused`, manage the allowlist, etc.
**immediately** — the fast incident response that motivated option (a). (The
`deployments/safe-accept-ownership.json` Transaction-Builder file is also still
provided if you ever use a custom-network Safe UI / safe-cli.)

### ▶ Option (a) — same flow with **MetaMask** (no cast, no Ledger) — `script/safe/signer.html`

The three Safe owners use **MetaMask**, not a hardware wallet, so there is no
`cast wallet --ledger` and **no private key ever leaves MetaMask**. Instead of the
shell, open **`script/safe/signer.html`** — a single self-contained static page
(ethers is inlined; no backend, no CDN, nothing is sent to any server except the
JSON-RPC calls MetaMask itself makes). Double-click the file or open it with
`file://`; it also works fully offline for the signing step.

Proven end-to-end on an anvil fork of 4663 with a real Safe + test owners driving the
actual page in a headless browser (`bash script/safe/test/run-e2e.sh` → two owners
sign, owner #1 executes, `owner()==Safe` on all four). To rebuild the page after
editing `signer.src.html`: `node script/safe/build-signer.mjs`.

**Step 0 — still generate the artifact with the shell** (owners need the JSON to sign):
```bash
RPC_URL=<your-4663-rpc> bash script/safe/accept-ownership.sh   # writes script/safe/out/accept-712.json
```

**Each owner (×2 of 3), in their own MetaMask browser:**
1. Open `script/safe/signer.html`. Panel **1 · Wallet** → *Connect MetaMask*. If the
   chain badge is red, paste your 4663 RPC in the field and click *Add / switch to
   4663* (`wallet_addEthereumChain` + `wallet_switchEthereumChain`, symbol ETH,
   explorer `https://robin.etherscan.io`).
2. Panel **2 · Load transaction** → *Load file* and pick
   `script/safe/out/accept-712.json` (or paste it). **Match the summary on screen:**
   Safe = `0xDca6…7fA2` (green "production Safe ✓"), nonce, `to` = MultiSendCallOnly,
   the four decoded `acceptOwnership()` calls (Factory / PriceReader / FeeVault /
   Router), and **safeTxHash recomputed in-browser must read**
   `0x50e1cbdcc3e4415524c4bde858850320f113c68209a5aa0bb1ecb54eaa2a6ed1`
   with the green "matches published accept hash ✓" badge.
3. Panel **3 · Sign** → *Sign with MetaMask* (MetaMask shows the SafeTx typed data;
   `eth_signTypedData_v4`). The page refuses if your account is not a Safe owner, and
   after signing it locally recovers the signer and shows "== account ✓". Copy the
   signature (or *Copy address:signature*) and send it to owner #1.

**Owner #1 executes** (needs gas), in the same page:
4. Panel **4 · Execute** → paste both owners' **address + signature** (A and B; use
   *Use my signature as A* for your own). Click **Verify & simulate** — the page sorts
   the two by address, checks each and the combined 2-of-3 set against
   `Safe.checkNSignatures`, and simulates `execTransaction` (eth_call). Only if the
   simulation returns success does **Broadcast execTransaction** enable.
5. Click **Broadcast execTransaction** → confirm in MetaMask. The page shows the tx
   hash (linked to `robin.etherscan.io`) and, once confirmed, reads back `owner()` of
   all four contracts — each must read `0xDca6…7fA2` ("== Safe ✓").

**Incident runbook (pause) — identical page, identical flow.** Generate the artifact
with `RPC_URL=<rpc> bash script/safe/pause.sh true` (or `false`) → it writes
`script/safe/out/pause-true-712.json`. Load that file into `signer.html`: the summary
decodes it as `COURFactory.setLaunchesPaused(true)` (single `operation=0` call). Two
owners sign, owner #1 executes exactly as above; after confirmation the page also
shows `Factory.launchesPaused()`.

### ▶ Later — before `setLaunchAllowlistEnabled(false)` (public launch)

Run the 48h-Timelock handover (`04_HandOver` → `08_SafeHandoverTxs` → schedule →
wait 48h → execute, all via the Safe) so the public phase has the advance-notice
guarantee. Steps 2–7 below cover this.

Safe v1.4.1 canonical contracts are **confirmed live on 4663** (SafeProxyFactory
`0x4e1D…ec67`, SafeL2 singleton `0x29fc…C762`, fallback `0xfd07…Ec99`), so no Safe
contracts need deploying — we only create a proxy (your multisig).

> NOTE: `app.safe.global` (the hosted Safe UI + Transaction Service) does **not**
> list Robinhood Chain 4663, so you cannot use the hosted app directly. Use the
> **Safe Transaction Builder JSON** files this repo generates (import into a Safe
> UI that supports custom networks, or sign via `safe-cli`). The Safe contracts
> themselves are standard and fully functional on 4663.

---

## ✅ RESOLVED 2026-12-03 — NO Timelock; Safe 2-of-3 is the final direct owner

> **Decision (go-live): option (c2) below — the Safe 2-of-3 owns all four contracts directly and
> permanently; no `TimelockController` is ever installed.** This keeps emergency pause/allowlist
> actions instant (2-of-3, no 48h latency) during the critical first weeks live. The accepted
> trade-off (no enforced public delay on owner ops) is logged in `docs/RISKS.md` & `docs/DECISIONS.md`.
> The section below is retained as the rationale for that choice (historical).

## ⚠️ (historical) DECISION — emergency pause vs 48h Timelock

**The problem.** Every admin lever on the frozen contracts is `onlyOwner`
(`Ownable2Step`) — there is **no separate pauser/guardian role**:

| Function | Contract | Access | Effect |
|---|---|---|---|
| `setLaunchesPaused(bool)` | COURFactory | `onlyOwner` | halts **new** token launches (kill-switch) |
| `setLaunchAllowlistEnabled(bool)` | COURFactory | `onlyOwner` | turns the allowlist on/off |
| `setLaunchAllowlist(addr,bool)` | COURFactory | `onlyOwner` | add/remove an allowlisted launcher |
| `setLaunchParams(...)` | COURFactory | `onlyOwner` | economic params for future launches |
| `setTreasury` / fee admin | COURFeeVault | `onlyOwner` | fee routing |

`04_HandOver.s.sol` moves `owner()` to a **`TimelockController(48h)`** (proposer/
executor = the Safe). **Consequence:** once handed over, *even the emergency
kill-switch* (`setLaunchesPaused`) takes **schedule → wait 48h → execute**. That is
far too slow for incident response.

**Bounding the risk (important).** `setLaunchesPaused` only blocks **new launches**.
Trading on already-launched curves/tokens and graduated Uniswap liquidity is
**permissionless and cannot be paused by any role — by design** (no owner power
reaches existing tokens, balances, or LP). So the owner's "emergency" surface is
limited to: pause new launches, and manage the allowlist. During the **closed
allowlist beta**, only allowlisted addresses can launch at all, so the blast radius
is already small. The window that actually matters for a 48h public guarantee is
**after** `setLaunchAllowlistEnabled(false)` (public launches).

> A clean "guardian can pause instantly, Timelock governs everything else" pattern
> would need a separate role in the contract — **not possible without changing
> `src/`** (frozen). So the realistic options are about *when* to install the
> Timelock, not about adding a role.

### Options (no `src/` change)

**(a) Safe owns directly during beta → 48h Timelock before going public.** *(recommended)*
Transfer `owner()` to the **Safe 2-of-3** now (not the Timelock). During the
allowlist beta the Safe can pause/fix **immediately** (2 signatures, no delay). As
the *final* step before `setLaunchAllowlistEnabled(false)`, run the Timelock
handover so the public phase has the 48h guarantee.
- Security: strong (no single key); no delay means 2 colluding/compromised signers
  could act instantly — acceptable while blast radius is small (beta).
- Incident speed: **fastest** (immediate 2-of-3). Best fit for beta.
- Public trust: 48h delay is installed exactly when the public is exposed.
- Requires a small extra step: a one-off "transfer ownership to Safe" now, then the
  normal `04_HandOver` (Safe→Timelock) later. (Script note below.)

**(b) Timelock now with a short `minDelay`, raise to 48h before public.**
Hand over to a Timelock immediately but with e.g. `minDelay = 1–6h`; raise it to
48h via `updateDelay` before public.
- `updateDelay` on OZ `TimelockController` can **only** be called by the Timelock
  itself, i.e. it must be *scheduled with the current (short) delay and executed* —
  this is safe and standard (no admin backdoor; `admin = address(0)`).
- Security: delay-based safety net + full on-chain transparency from day one.
- Incident speed: emergency pause still waits the short delay (e.g. 1h) — slower
  than (a), much faster than 48h.
- Public trust: consistent "timelock-governed from launch" story; the raise to 48h
  is a clean, auditable op. Caveat: a short delay during beta is weak in practice
  (a malicious scheduled op could slip by unnoticed in 1h).
- Requires editing `04_HandOver.s.sol` to parameterize `minDelay` (script change —
  allowed; `src/` untouched).

**(c) Other paths considered.**
- **(c1)** Keep the deployer EOA as owner through beta, hand to the 48h Timelock
  only at go-public. Fast, but single-key risk during beta → worse than (a).
- **(c2)** Transfer to the Safe **permanently**, no Timelock ever. Simplest, instant
  response forever, but no enforced user-notice delay in the public phase → weaker
  public-trust story. Reasonable only if you accept "multisig = governance".
- **(c3)** Guardian/pause-role split — **off the table** (needs a `src/` change).

### Recommendation → **(a)**
During the closed beta the priority is *agility with contained risk*: the Safe
2-of-3 gives fast incident response and removes single-key risk, while the allowlist
+ unstoppable-existing-trading design keeps the blast radius small. Install the 48h
Timelock as the last action before opening public launches, so users get the
advance-notice guarantee precisely when it matters. If you prefer a single
irreversible handover now, pick (b) with `minDelay = 24h` as a middle ground.

**Tell me (a), (b), or (c#)** and I will run the handover accordingly. Until then,
`owner()` remains the deployer EOA and nothing is transferred.

> Script note: `04_HandOver.s.sol` currently hardcodes Safe→**Timelock(48h)**. For
> (a) I'll add a one-line "transfer ownership to the Safe" op now and defer
> `04_HandOver` to go-public; for (b) I'll parameterize `minDelay`. Both are
> script-only changes; `src/` stays frozen.

---

## Step 1 — create the Safe 2-of-3  ✅ DONE (2026-11-13)

`MULTISIG=0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2` — verified 2-of-3, v1.4.1.
(Original instructions kept below for reference.)

Add three distinct signer addresses to `.env`:

```
OWNER_1=0x...   # e.g. your hardware wallet
OWNER_2=0x...
OWNER_3=0x...
```

Then:

```bash
source .env   # or export OWNER_1/2/3, DEPLOYER_PK, RH_RPC_URL
forge script script/07_DeploySafe.s.sol:DeploySafe --rpc-url $RH_RPC_URL --broadcast --slow
# → logs "SAFE (2-of-3) deployed: 0x...."
```

Put the printed address in `.env` as `MULTISIG=0x…`.

## Step 2 — initiate handover to a fresh 48h Timelock

```bash
forge script script/04_HandOver.s.sol:HandOver --rpc-url $RH_RPC_URL --broadcast --slow
# → logs "timelock 0x...."  (proposer/executor = MULTISIG, minDelay = 48h)
```
This calls `transferOwnership(timelock)` on factory/priceReader/feeVault/router
(Ownable2Step → pending owner = timelock). Ownership is NOT final until the timelock
`acceptOwnership()`s each contract (next steps). Put `TIMELOCK=0x…` in `.env`.

## Step 3 — generate the Safe Transaction Builder files

```bash
TIMELOCK=0x... forge script script/08_SafeHandoverTxs.s.sol:SafeHandoverTxs
# → writes deployments/safe-handover-schedule.json and safe-handover-execute.json
```

## Step 4 — schedule (you sign, 2-of-3)

Import **`deployments/safe-handover-schedule.json`** into your Safe UI
(Transaction Builder) and execute it with 2 signatures. This batches four
`timelock.schedule(contract, 0, acceptOwnership(), 0, 0, 48h)` ops — one per
contract. After this, the 48h timer starts.

## Step 5 — execute after 48h (you sign, 2-of-3)

Once ≥48h have passed, import **`deployments/safe-handover-execute.json`** and
execute it (2-of-3). This batches four `timelock.execute(...)` calls, each of which
makes the Timelock call `acceptOwnership()` on a contract → ownership becomes final.

## Step 6 — prove the handover on-chain

```bash
bash script/verify_handover.sh        # checks owner()==TIMELOCK for all 4 + deployer is powerless
```
Expected: `owner()` == `$TIMELOCK` for factory/priceReader/feeVault/router, and an
admin call from the deployer (e.g. `setLaunchesPaused`) **reverts** (OwnableUnauthorized).

## Step 7 — remove the hot key

Once Step 6 passes, **delete `DEPLOYER_PK` from `.env`** (key is already backed up to
a hardware wallet). From here, all admin actions go through the Safe → Timelock (48h).

---

### Why 48h + multisig
Admin powers only affect **future** launches (see `docs/RISKS.md`); they cannot touch
existing tokens, balances, or graduated liquidity. The 48h timelock gives the public
advance notice of any admin change; the 2-of-3 Safe removes single-key risk.
