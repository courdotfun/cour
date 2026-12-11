// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Script, console2 } from "forge-std/Script.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { HookMiner } from "v4-periphery/test/shared/HookMiner.sol";

import { COURCurve } from "../../src/COURCurve.sol";
import { COURFactory } from "../../src/COURFactory.sol";
import { COURFeeVault } from "../../src/COURFeeVault.sol";
import { COURHook } from "../../src/COURHook.sol";
import { COURRouter } from "../../src/COURRouter.sol";
import { GraduationImpl } from "../../src/GraduationImpl.sol";
import { ICOURPriceReader } from "../../src/interfaces/ICOURPriceReader.sol";
import { COURPriceReaderV4 } from "../../src/elysium/COURPriceReaderV4.sol";

/// @notice Elysium (99901) full set with COURPriceReaderV4 (the frozen Factory takes its reader as an
///         immutable → a new reader means a new set). Frozen contracts are byte-identical to
///         audit-freeze-v1; only the reader is new. Routes + guards from script/config/elysium-pairs.json.
///   COUR_DEPLOY_CONFIG=script/config/elysium.json DEPLOYER_PK=… TREASURY=… KEEPER=0x… \
///   forge script script/elysium/DeployElysiumV4.s.sol --rpc-url $ELY [--broadcast]
contract DeployElysiumV4 is Script {
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;

    struct Out {
        COURPriceReaderV4 reader;
        COURFeeVault feeVault;
        COURCurve curveImpl;
        GraduationImpl gradImpl;
        COURHook hook;
        COURFactory factory;
        COURRouter router;
    }

    function run() external returns (Out memory o) {
        string memory cfg = vm.readFile(vm.envOr("COUR_DEPLOY_CONFIG", string("script/config/elysium.json")));
        require(vm.parseJsonUint(cfg, ".chainId") == block.chainid, "config chainId != RPC chainId");
        address pm = vm.parseJsonAddress(cfg, ".poolManager");
        address posm = vm.parseJsonAddress(cfg, ".positionManager");
        address v3Router = vm.parseJsonAddress(cfg, ".v3SwapRouter02");
        address whype = vm.parseJsonAddress(cfg, ".weth");
        address usdc = vm.parseJsonAddress(cfg, ".usdg");
        uint256 startMc = vm.parseJsonUint(cfg, ".launchParams.startMcUsd");
        uint256 gradMc = vm.parseJsonUint(cfg, ".launchParams.gradMcUsd");
        uint256 minRefLiq = vm.envOr("MIN_REF_LIQ_USD", vm.parseJsonUint(cfg, ".launchParams.minRefLiqUsd"));

        uint256 pk = vm.envUint("DEPLOYER_PK");
        address treasury = vm.envAddress("TREASURY");
        address keeper = vm.envOr("KEEPER", address(0));
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);
        o = _core(deployer, pm, posm, v3Router, whype, usdc, treasury);
        _routes(o, keeper);
        o.factory.setLaunchParams(startMc, gradMc, minRefLiq, 0);
        o.factory.setLaunchAllowlist(deployer, true); // smoke only; opened at handover
        vm.stopBroadcast();

        string memory k = "deploy";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "block", block.number);
        vm.serializeString(k, "priceReaderKind", "COURPriceReaderV4");
        vm.serializeAddress(k, "deployer", deployer);
        vm.serializeAddress(k, "treasury", treasury);
        vm.serializeAddress(k, "keeper", keeper);
        vm.serializeAddress(k, "poolManager", pm);
        vm.serializeAddress(k, "positionManager", posm);
        vm.serializeAddress(k, "priceReader", address(o.reader));
        vm.serializeAddress(k, "feeVault", address(o.feeVault));
        vm.serializeAddress(k, "curveImpl", address(o.curveImpl));
        vm.serializeAddress(k, "graduationImpl", address(o.gradImpl));
        vm.serializeAddress(k, "hook", address(o.hook));
        vm.serializeAddress(k, "factory", address(o.factory));
        string memory out = vm.serializeAddress(k, "router", address(o.router));
        vm.writeJson(out, vm.envOr("DEPLOY_OUT", string.concat("deployments/", vm.toString(block.chainid), ".json")));
    }

    function _core(address deployer, address pm, address posm, address v3Router, address whype, address usdc, address treasury)
        internal
        returns (Out memory o)
    {
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
                | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        // nonce order: [0] reader, [1] feeVault, [2] curveImpl, [3] gradImpl, [4] hook (CREATE2 → no nonce
        // of ours… but the broadcast tx still uses one), [5] factory
        uint64 n0 = vm.getNonce(deployer);
        address predictedFactory = vm.computeCreateAddress(deployer, n0 + 5);
        o.reader = new COURPriceReaderV4(deployer, IPoolManager(pm), usdc, whype); // [0]
        o.feeVault = new COURFeeVault(deployer, treasury, pm); // [1]
        o.curveImpl = new COURCurve(predictedFactory, address(o.feeVault)); // [2]
        o.gradImpl = new GraduationImpl(); // [3]
        bytes memory hookArgs = abi.encode(pm, predictedFactory, address(o.feeVault));
        (address hookAddr, bytes32 salt) = HookMiner.find(CREATE2_DEPLOYER, flags, type(COURHook).creationCode, hookArgs);
        o.hook = new COURHook{ salt: salt }(pm, predictedFactory, address(o.feeVault)); // [4]
        require(address(o.hook) == hookAddr, "hook addr mismatch");
        o.factory = new COURFactory(
            deployer, pm, posm, hookAddr, address(o.feeVault), address(o.reader), address(o.curveImpl), address(o.gradImpl)
        ); // [5]
        require(address(o.factory) == predictedFactory, "factory predict mismatch");
        o.router = new COURRouter(deployer, pm, address(o.factory), v3Router, whype);
        o.feeVault.wire(address(o.factory), hookAddr, address(o.router), address(o.reader));
        o.reader.setAuthorizedSetter(address(o.factory));
        console2.log("priceReaderV4", address(o.reader));
        console2.log("factory      ", address(o.factory));
        console2.log("router       ", address(o.router));
    }

    function _routes(Out memory o, address keeper) internal {
        string memory pj = vm.readFile(vm.envOr("PAIRS_CONFIG", string("script/config/elysium-pairs.json")));
        uint256 n;
        while (vm.keyExistsJson(pj, string.concat(".routes[", vm.toString(n), "]"))) n++;
        address[] memory assets = new address[](n);
        address whype = o.reader.wrappedNative();
        for (uint256 i; i < n; ++i) {
            string memory p = string.concat(".routes[", vm.toString(i), "]");
            address asset = vm.parseJsonAddress(pj, string.concat(p, ".asset"));
            address quote = vm.parseJsonAddress(pj, string.concat(p, ".quote"));
            bool is0 = vm.parseJsonBool(pj, string.concat(p, ".assetIs0"));
            address assetCur = asset == whype ? address(0) : asset; // WHYPE is native HYPE in v4 pools
            (address c0, address c1) = is0 ? (assetCur, quote) : (quote, assetCur);
            PoolKey memory key = PoolKey({
                currency0: Currency.wrap(c0),
                currency1: Currency.wrap(c1),
                fee: uint24(vm.parseJsonUint(pj, string.concat(p, ".fee"))),
                tickSpacing: int24(int256(vm.parseJsonUint(pj, string.concat(p, ".tickSpacing")))),
                hooks: IHooks(vm.parseJsonAddress(pj, string.concat(p, ".hooks")))
            });
            require(keccak256(abi.encode(key)) == vm.parseJsonBytes32(pj, string.concat(p, ".poolId")), "pool key != poolId");
            COURPriceReaderV4.Guards memory g = COURPriceReaderV4.Guards({
                window: uint32(vm.parseJsonUint(pj, string.concat(p, ".guards.window"))),
                minInterval: uint32(vm.parseJsonUint(pj, string.concat(p, ".guards.minInterval"))),
                maxStale: uint32(vm.parseJsonUint(pj, string.concat(p, ".guards.maxStale"))),
                maxDevBps: uint16(vm.parseJsonUint(pj, string.concat(p, ".guards.maxDevBps"))),
                maxJumpTicks: uint24(vm.parseJsonUint(pj, string.concat(p, ".guards.maxJumpTicks")))
            });
            o.reader.setV4Route(asset, key, quote, g);
            assets[i] = asset;
            // pairs are activated by the OWNER after handover (script/elysium/admin.html), unless
            // ENABLE_PAIRS=true (fork tests / rehearsals)
            if (vm.envOr("ENABLE_PAIRS", false)) {
                o.factory.setStock(asset, true, address(0), ICOURPriceReader.RefKind.NONE);
            }
        }
        // first sample of every route in the SAME broadcast as the route setup (no unanchored gap)
        o.reader.recordMany(assets);
        if (keeper != address(0)) o.reader.setKeeper(keeper, true);
        console2.log("routes configured + first sample", n);
    }
}
