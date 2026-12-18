// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Script, console2 } from "forge-std/Script.sol";
import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";

import { COURFactory } from "../../src/COURFactory.sol";
import { COURFeeVault } from "../../src/COURFeeVault.sol";

/// @notice Run by the deployer after the E2E. (1) Pauses launches on the NEW factory: public launches open only
///         when the owner unpauses in admin.html (frontend ready). (2) Starts the Ownable2Step handover of the
///         vault, reader and factory to OWNER; the owner then calls acceptOwnership() on each (admin.html).
///         Env: DEPLOYER_PK, OWNER, COUR_VAULT, COUR_READER, COUR_FACTORY.
contract Handover is Script {
    function run() external {
        require(block.chainid == 99901, "Elysium only");
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address owner = vm.envAddress("OWNER");
        address[3] memory set =
            [vm.envAddress("COUR_VAULT"), vm.envAddress("COUR_READER"), vm.envAddress("COUR_FACTORY")];
        COURFactory factory = COURFactory(set[2]);
        require(COURFeeVault(set[0]).treasury() == owner, "treasury != owner");

        vm.startBroadcast(pk);
        if (!factory.launchesPaused()) factory.setLaunchesPaused(true);
        for (uint256 i; i < 3; ++i) {
            Ownable2Step(set[i]).transferOwnership(owner);
        }
        vm.stopBroadcast();

        require(factory.launchesPaused(), "not paused");
        for (uint256 i; i < 3; ++i) {
            require(Ownable2Step(set[i]).pendingOwner() == owner, "pendingOwner");
            console2.log("pendingOwner set", set[i]);
        }
    }
}
