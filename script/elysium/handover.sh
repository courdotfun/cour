#!/usr/bin/env bash
# Elysium (99901) handover from the one-time deployer to the owner's MetaMask EOA (K2: no Safe).
#   bash script/elysium/handover.sh 0xOWNER            # step 1: deployer side (this script)
#   then open script/elysium/accept.html in MetaMask   # step 2: owner calls acceptOwnership() ×4
#   bash script/elysium/handover.sh 0xOWNER --sweep    # step 3: after step 2 is verified on-chain:
#                                                      #   sweep the deployer's HYPE to the owner
# Step 1 sends: FeeVault.setTreasury(owner), Factory.setLaunchAllowlistEnabled(false) (open
# launches, owner decision), Factory.setLaunchAllowlist(deployer,false), transferOwnership(owner)
# on Factory / PriceReader / FeeVault / Router (Ownable2Step → owner must accept).
# Key: ELYSIUM_DEPLOYER_PK from the gitignored .env (deleted from .env after the sweep).
set -euo pipefail
cd "$(dirname "$0")/../.."
OWNER=${1:?usage: handover.sh 0xOWNER [--sweep]}
[[ "$OWNER" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "bad owner address"; exit 1; }
RPC=${ELYSIUM_RPC_URL:-$(grep -E "^ELYSIUM_RPC_URL=" .env | cut -d= -f2-)}; RPC=${RPC:-https://rpc.elysium.kinetiq.xyz}
[ "$(cast chain-id --rpc-url $RPC)" = 99901 ] || { echo "RPC is not Elysium"; exit 1; }
PK=$(grep -E '^ELYSIUM_DEPLOYER_PK=' .env | cut -d= -f2-)
[ -n "$PK" ] || { echo "ELYSIUM_DEPLOYER_PK not in .env"; exit 1; }
DEP=$(cast wallet address "$PK")
J=deployments/99901.json; g() { python -c "import json;print(json.load(open('$J'))['$1'])"; }
FAC=$(g factory); PR=$(g priceReader); FV=$(g feeVault); RT=$(g router)
send() { echo "→ $*"; cast send --rpc-url $RPC --private-key "$PK" "$@" --json | python -c "import json,sys;r=json.load(sys.stdin);print('  tx',r['transactionHash'],'status',r['status']);assert r['status']=='0x1'"; }

if [ "${2:-}" = "--sweep" ]; then
  for A in $FAC $PR $FV $RT; do
    o=$(cast call $A 'owner()(address)' --rpc-url $RPC)
    [ "${o,,}" = "${OWNER,,}" ] || { echo "owner of $A is $o, not $OWNER — accept first"; exit 1; }
  done
  BAL=$(cast balance $DEP --rpc-url $RPC); GP=$(cast gas-price --rpc-url $RPC)
  # Orbit chains add an L1 posting fee on top of gasPrice*21000: keep 3× head-room
  FEE=$(python -c "print($GP*21000*3)"); AMT=$(python -c "print(max(0,$BAL-$FEE))")
  echo "sweep $AMT wei of $BAL to $OWNER (fee reserve $FEE)"
  send "$OWNER" --value "$AMT"
  echo "left on deployer: $(cast balance $DEP --rpc-url $RPC -e) HYPE"
  exit 0
fi

[ "$(cast call $FAC 'owner()(address)' --rpc-url $RPC)" = "$DEP" ] || { echo "deployer is not the factory owner"; exit 1; }
send $FV  'setTreasury(address)' "$OWNER"
send $FAC 'setLaunchAllowlistEnabled(bool)' false
send $FAC 'setLaunchAllowlist(address,bool)' "$DEP" false
for A in $FAC $PR $FV $RT; do send $A 'transferOwnership(address)' "$OWNER"; done
for A in $FAC $PR $FV $RT; do echo "$A pendingOwner=$(cast call $A 'pendingOwner()(address)' --rpc-url $RPC)"; done
echo "treasury=$(cast call $FV 'treasury()(address)' --rpc-url $RPC) allowlist=$(cast call $FAC 'launchAllowlistEnabled()(bool)' --rpc-url $RPC)"
echo "Next: owner opens script/elysium/accept.html in MetaMask and accepts on all 4."
