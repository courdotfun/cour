// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { console2 } from "forge-std/Script.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { COURFactory } from "../../src/COURFactory.sol";
import { Deploy } from "../Deploy.s.sol";

interface IW { function deposit() external payable; }

/// LOCAL ANVIL FORK ONLY: deploy the set and launch one HOLDERS token (used to test script/verify/verify.mjs --token).
contract LaunchOne is Deploy {
    function runLocal() external {
        uint256 pk = vm.envUint("PROOF_PK");
        Out memory o = deploy(pk, vm.addr(pk));
        vm.startBroadcast(pk);
        IW(WHYPE).deposit{ value: 1 ether }();
        IERC20(WHYPE).approve(address(o.factory), type(uint256).max);
        (address token,) = o.factory.createToken(
            COURFactory.CreateParams("Verify Me", "VFY", "ipfs://verify", WHYPE, 300, 1, address(0), 0, 0, 0, bytes32(uint256(7)))
        );
        vm.stopBroadcast();
        console2.log("TOKEN", token);
        console2.log("FACTORY", address(o.factory));
    }
}
