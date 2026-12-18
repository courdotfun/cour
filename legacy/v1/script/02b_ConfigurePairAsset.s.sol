// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Script, console2 } from "forge-std/Script.sol";
import { COURFactory } from "../src/COURFactory.sol";
import { COURPriceReader } from "../src/COURPriceReader.sol";
import { COURRouter } from "../src/COURRouter.sol";
import { ICOURPriceReader } from "../src/interfaces/ICOURPriceReader.sol";

/// @notice Chain-agnostic post-deploy configuration from `COUR_DEPLOY_CONFIG` (see 01_DeployCore):
///         wrapped-native/USD reference pool, ONE launch pair asset with its v3 reference pool, the
///         optional ETH-in path, the deployer on the launch allowlist (allowlist stays ENABLED), and the
///         PRODUCTION launch params from the config (no cheap test params). Run by the deployer BEFORE
///         ownership is handed to the chain's Safe (04/09 scripts). Dry-run first, then --broadcast.
contract ConfigurePairAsset is Script {
    function run() external {
        string memory cfg = vm.readFile(vm.envOr("COUR_DEPLOY_CONFIG", string("script/config/rh-mainnet.json")));
        require(vm.parseJsonUint(cfg, ".chainId") == block.chainid, "config chainId != RPC chainId");
        string memory dep = vm.readFile(string.concat("deployments/", vm.toString(block.chainid), ".json"));
        COURFactory factory = COURFactory(vm.parseJsonAddress(dep, ".factory"));
        COURPriceReader reader = COURPriceReader(vm.parseJsonAddress(dep, ".priceReader"));
        COURRouter router = COURRouter(payable(vm.parseJsonAddress(dep, ".router")));

        address wethUsdgPool = vm.parseJsonAddress(cfg, ".wethUsdgPool");
        address pair = vm.parseJsonAddress(cfg, ".pairAsset.address");
        address refPool = vm.parseJsonAddress(cfg, ".pairAsset.refPool");
        uint8 refKind = uint8(vm.parseJsonUint(cfg, ".pairAsset.refKind")); // 1 = USDG (USD stable), 2 = WETH
        bytes memory ethInPath = vm.parseJsonBytes(cfg, ".pairAsset.ethInPath"); // "0x" = none
        uint256 startMc = vm.parseJsonUint(cfg, ".launchParams.startMcUsd");
        uint256 gradMc = vm.parseJsonUint(cfg, ".launchParams.gradMcUsd");
        uint256 minRefLiq = vm.parseJsonUint(cfg, ".launchParams.minRefLiqUsd");

        uint256 pk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(pk);
        vm.startBroadcast(pk);
        reader.bumpCardinality(wethUsdgPool, 600);
        reader.setWethUsdgPool(wethUsdgPool);
        if (refPool != wethUsdgPool) reader.bumpCardinality(refPool, 600);
        factory.setStock(pair, true, refPool, ICOURPriceReader.RefKind(refKind));
        if (ethInPath.length > 0) router.setEthInPath(pair, ethInPath);
        factory.setLaunchAllowlist(deployer, true);
        factory.setLaunchParams(startMc, gradMc, minRefLiq, 0);
        vm.stopBroadcast();
        console2.log("Configured pair asset", pair, "on chain", block.chainid);
    }
}
