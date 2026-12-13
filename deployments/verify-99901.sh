#!/usr/bin/env bash
# Verify the FINAL Elysium (99901) set (deployments/99901.json): frozen contracts = audit-freeze-v1,
# reader = src/elysium/COURPriceReaderV4.sol
# on the Elysium explorer (Etherscan-compatible API, no key needed).
# Usage: bash deployments/verify-99901.sh   (blockscout verifier; the etherscan one asks for a key)
set -euo pipefail
cd "$(dirname "$0")/.."
KIND=${1:-blockscout}
VU='https://elysium.kinetiq.xyz/explorer/api'
V="forge verify-contract --verifier $KIND --verifier-url $VU --chain 99901 --watch --compiler-version 0.8.26"
J=deployments/99901.json; g() { python -c "import json;print(json.load(open('$J'))['$1'])"; }
DEP=$(g deployer); TRE=$(g treasury); PM=$(g poolManager); POSM=$(g positionManager)
USDG=0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65; WETH=0xba876237b0f021a6c6d852d6c26e107997cc5e81
V3R=0x2d01411773c8c24805306e89a41f7855c3c4fe65
PR=$(g priceReader); FV=$(g feeVault); CI=$(g curveImpl); HOOK=$(g hook); FAC=$(g factory); GI=$(g graduationImpl); ROUTER=$(g router)
$V $GI     src/GraduationImpl.sol:GraduationImpl
$V $PR     src/elysium/COURPriceReaderV4.sol:COURPriceReaderV4 --constructor-args "$(cast abi-encode 'c(address,address,address,address)' $DEP $PM $USDG $WETH)"
$V $FV     src/COURFeeVault.sol:COURFeeVault     --constructor-args "$(cast abi-encode 'c(address,address,address)' $DEP $TRE $PM)"
$V $CI     src/COURCurve.sol:COURCurve           --constructor-args "$(cast abi-encode 'c(address,address)' $FAC $FV)"
$V $HOOK   src/COURHook.sol:COURHook             --constructor-args "$(cast abi-encode 'c(address,address,address)' $PM $FAC $FV)"
$V $FAC    src/COURFactory.sol:COURFactory       --constructor-args "$(cast abi-encode 'c(address,address,address,address,address,address,address,address)' $DEP $PM $POSM $HOOK $FV $PR $CI $GI)"
$V $ROUTER src/COURRouter.sol:COURRouter         --constructor-args "$(cast abi-encode 'c(address,address,address,address,address)' $DEP $PM $FAC $V3R $WETH)"
echo "All verify requests submitted."
