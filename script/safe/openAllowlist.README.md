# Open public launches — Safe tx (DO NOT EXECUTE until ready)

Prepared 2026-12-03. This is the **final go-live action**: it turns the launch allowlist OFF so
anyone can launch a token. It is **not executed** — the user (owner) signs it with the 2-of-3 Safe.

| Field | Value |
|---|---|
| Action | `COURFactory.setLaunchAllowlistEnabled(false)` |
| Factory (`to`) | `0x771a90Ff8E9Be8dC9091494D9466C35D162c0f4C` |
| Calldata | `0xba89fdbd` + `false` (32 zero bytes) |
| Operation | `0` (single CALL) |
| Safe | `0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2` (2-of-3) |
| Chain | `4663` |
| Nonce | `1` (Safe's current on-chain nonce at prep time) |
| safeTxHash | `0x3f8a388530dd460f58052da0658e4fa59924a1f838d401840e6a2cf5f787312a` |

## How to sign (2-of-3, no Safe UI on 4663)
1. Open `script/safe/signer.html` in a browser with MetaMask (owner wallet on chain 4663).
2. Load `openAllowlist.safe-tx.json` (the EIP-712 typed data above).
3. Two of the three owners sign `eth_signTypedData_v4`; then execute (same flow as the
   2026-11-16 `acceptOwnership` MultiSend — see `docs/HANDOVER.md`).
4. Confirm on-chain: `launchAllowlistEnabled() == false`.

## Before signing — re-check the nonce
The Safe `nonce` MUST equal the Safe's current on-chain nonce at signing time. If any other Safe tx
has executed since prep, regenerate this file: `node script/safe/make-open-allowlist.mjs` (reads the
live nonce and recomputes `safeTxHash`).

## Effect on the UI
When `launchAllowlistEnabled()` flips to `false`, the app's "invite-only" gate disappears
automatically — it is read from the contract (`app/lib/data/onchain.ts` → `launchAllowlistEnabled`),
not hardcoded. No redeploy needed.
