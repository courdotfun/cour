# Explorer verification tool — local fork test (2026-12-18)

Anvil fork of Elysium (block 27,204,902), `script/local/LaunchOne.s.sol` (Deploy.s.sol + one HOLDERS launch).

1. `script/verify/match-bytecode.mjs`: the standard-JSON input `verify.mjs` would send, compiled with plain solc
   0.8.26, equals the deployed runtime code byte for byte (immutables masked, metadata hash NOT masked):

```
MATCH  src/COURFeeVault.sol:COURFeeVault          default  runs 44444444 viaIR true bytes 13404
MATCH  src/COURPriceReader.sol:COURPriceReader    default  runs 44444444 viaIR true bytes 11912
MATCH  src/COURHook.sol:COURHook                  hook     runs 2000 viaIR true bytes 21548
MATCH  src/COURFactory.sol:COURFactory            default  runs 44444444 viaIR true bytes 22830
MATCH  src/COURToken.sol:COURToken                default  runs 44444444 viaIR true bytes 5123
```

2. `verify.mjs --token <addr> --dry-run`: constructor args rebuilt from the token's on-chain getters (416 bytes)
   equal the tail of the real initCode from the broadcast file.
3. Licence: the request carries `licenseType=3` (MIT). Real submission to the Kinetiq explorer happens only for
   real mainnet addresses (after the owner's deploy GO); nothing was sent.

Deploy.s.sol no longer imports COURHook.sol (hook bytecode via `vm.getCode`, deployed through the CREATE2
deployer), so the Factory/Vault/Reader are built with the `default` profile they are verified with.
