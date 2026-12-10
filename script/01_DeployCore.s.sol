// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { CourDeployer } from "./DeployCore.s.sol";
import { console2 } from "forge-std/Script.sol";

/// @notice Deploy the full COUR core to ANY supported chain. The chain config comes from
///         `COUR_DEPLOY_CONFIG` (default script/config/rh-mainnet.json — Robinhood 4663; Elysium =
///         script/config/elysium.json) and secrets from .env. The config's chainId MUST equal the RPC's
///         chain (aborts otherwise). Run WITHOUT --broadcast first to dry-run; add --broadcast to deploy.
///         Writes all deployed addresses to deployments/<chainId>.json. Same frozen bytecode on every chain.
contract DeployCore is CourDeployer {
    function run() external {
        string memory cfgPath = vm.envOr("COUR_DEPLOY_CONFIG", string("script/config/rh-mainnet.json"));
        string memory cfg = vm.readFile(cfgPath);
        require(vm.parseJsonUint(cfg, ".chainId") == block.chainid, "config chainId != RPC chainId");
        address poolManager = vm.parseJsonAddress(cfg, ".poolManager");
        address positionManager = vm.parseJsonAddress(cfg, ".positionManager");
        address v3Router = vm.parseJsonAddress(cfg, ".v3SwapRouter02");
        address weth = vm.parseJsonAddress(cfg, ".weth");
        address usdg = vm.parseJsonAddress(cfg, ".usdg");

        uint256 pk = vm.envUint("DEPLOYER_PK");
        address treasury = vm.envAddress("TREASURY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);
        Deployed memory d = _deployCore(deployer, poolManager, positionManager, v3Router, weth, usdg, treasury);
        vm.stopBroadcast();

        // Persist addresses for the follow-up scripts + the record (deployments/<chainId>.json).
        string memory o = "deploy";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "block", block.number);
        vm.serializeAddress(o, "deployer", deployer);
        vm.serializeAddress(o, "treasury", treasury);
        vm.serializeAddress(o, "poolManager", poolManager);
        vm.serializeAddress(o, "positionManager", positionManager);
        vm.serializeAddress(o, "priceReader", address(d.priceReader));
        vm.serializeAddress(o, "feeVault", address(d.feeVault));
        vm.serializeAddress(o, "curveImpl", address(d.curveImpl));
        vm.serializeAddress(o, "graduationImpl", address(d.graduationImpl));
        vm.serializeAddress(o, "hook", address(d.hook));
        vm.serializeAddress(o, "factory", address(d.factory));
        string memory out = vm.serializeAddress(o, "router", address(d.router));
        string memory outPath = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(out, outPath);
        console2.log("Wrote", outPath);
    }
}
