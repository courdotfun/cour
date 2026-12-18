# Notes for future Claude Code sessions

## Build/test
- `./bootstrap.sh` first (deps are gitignored under `lib/`).
- `forge build`, `forge test`. Compiles are slow (~40–90s): `via_ir=true`, `optimizer_runs=44444444` — required (v4-core Pool.sol Yul stack + curve/hook locals). Don't lower these without re-checking the Pool.sol stack error.
- Fork tests skip unless `RH_RPC_URL` is set. CI profile: `FOUNDRY_PROFILE=ci` (10k fuzz).
- Lints `unsafe-typecast` and `block-timestamp` are intentionally excluded (see foundry.toml / DECISIONS).

## Conventions
- Custom errors only (`libraries/Errors.sol`), events in `libraries/Events.sol`, constants in `libraries/Constants.sol`. NatSpec on externals.
- All token/stock accounting in **raw** units (ERC-8056 aware). Always read `decimals()`.
- Rounding always favours the curve (`CurveLib`, v4 math). Time logic uses `block.timestamp` only.
- Remappings pin v4-core to v4-periphery's vendored copy; `@openzeppelin/contracts/` is top-level OZ v5.1.0; `solady/`.

## Architecture gotchas (current contracts, `src/`)
- The old contract set lives in `legacy/v1/` (outside the build; tag `elysium-v1`). Never present it publicly; never call it except the owner's `setLaunchesPaused(true)` button.
- Curve = ONE hook-owned concentrated position [P_start, P_grad] in the token's own v4 pool (fee 0, spacing 60, hook `COURHook`). Graduation has ONE path: `beforeSwap`, full fill (official V4Quoter rejects partial fills). Locked LP = full-range position owned by the hook (salt `LP_SALT`), no removal path.
- `COURHook` is compiled with optimizer runs 2000 (`compilation_restrictions` in foundry.toml) to fit EIP-170; verify it with `--optimizer-runs 2000`.
- Deploy order: vault (n) → reader (n+1) → hook via CREATE2 deployer (n+2, salt mined) → factory (n+3, address predicted) → `vault.wire` (`script/Deploy.s.sol`). Tests place hook + factory with `deployCodeTo`.
- Fees/tax are ERC-6909 claims minted to `COURFeeVault`; the hook never moves ERC-20 during swaps except its own token reserve at graduation.
- In tests under via_ir use `vm.getBlockTimestamp()`, not `block.timestamp` (cached). `test/fork/Reentrancy.t.sol` needs non-isolated mode.

## Where things are
- Fork tests (need `ELY_RPC_URL`): `test/fork/{Graduation,Core,Reentrancy}.t.sol`; mechanics proof: `test/proof/`.
- Gas receipts on a local anvil fork: `script/local/GasReceipts.s.sol`. Stage notes: `docs/v2/STAGE2A.md`, `docs/v2/PROOF_FORK.md`, `docs/v2/DESIGN.md`.
- Out of scope: limit orders, governance, upgradeability.
