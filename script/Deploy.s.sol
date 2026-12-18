// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Script, console2 } from "forge-std/Script.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { HookMiner } from "v4-periphery/test/shared/HookMiner.sol";

import { COURFactory } from "../src/COURFactory.sol";
import { COURFeeVault } from "../src/COURFeeVault.sol";
import { COURPriceReader } from "../src/COURPriceReader.sol";
import { ICOURFeeVault } from "../src/interfaces/ICOURFeeVault.sol";
import { ICOURHook } from "../src/interfaces/ICOURHook.sol";
import { ICOURPriceReader } from "../src/interfaces/ICOURPriceReader.sol";

/// @notice Deploys the COUR set on Elysium (99901): FeeVault → PriceReader → Hook (CREATE2, mined for its
///         permission bits, references the nonce-predicted Factory) → Factory → wiring → WHYPE price route.
/// @dev This file must NOT import COURHook.sol: that file is compiled with the `hook` optimizer profile, and an
///      import would compile this whole script (and the Factory/Vault/Reader it deploys) with that profile too.
///      The hook's bytecode comes from its own artifact (vm.getCode), so every contract is built with the profile
///      it is verified with: COURHook = `hook` (runs 2000), everything else = `default`.
///         The deployer is the initial owner; ownership moves to the owner with Ownable2Step afterwards
///         (owner accepts in MetaMask). NEVER run against mainnet without the owner's explicit GO.
contract Deploy is Script {
    address constant POOL_MANAGER = 0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1;
    address constant POSITION_MANAGER = 0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518;
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;

    struct Out {
        COURFeeVault vault;
        COURPriceReader reader;
        ICOURHook hook;
        COURFactory factory;
    }

    function run() external returns (Out memory o) {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address treasury = vm.envAddress("TREASURY");
        o = deploy(pk, treasury);
    }

    function deploy(uint256 pk, address treasury) public returns (Out memory o) {
        require(block.chainid == 99901, "Elysium only");
        address deployer = vm.addr(pk);
        uint64 n = vm.getNonce(deployer);
        // nonces: n vault, n+1 reader, n+2 hook (tx to the CREATE2 deployer), n+3 factory
        address predictedFactory = vm.computeCreateAddress(deployer, n + 3);
        address predictedVault = vm.computeCreateAddress(deployer, n);
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_DONATE_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        bytes memory hookArgs = abi.encode(POOL_MANAGER, predictedFactory, predictedVault);
        bytes memory hookCode = vm.getCode("COURHook.sol:COURHook");
        (address hookAddr, bytes32 salt) = HookMiner.find(CREATE2_DEPLOYER, flags, hookCode, hookArgs);

        vm.startBroadcast(pk);
        o.vault = new COURFeeVault(deployer, treasury, IPoolManager(POOL_MANAGER), POSITION_MANAGER);
        o.reader = new COURPriceReader(deployer, IPoolManager(POOL_MANAGER), USDC, WHYPE);
        (bool ok,) = CREATE2_DEPLOYER.call(abi.encodePacked(salt, hookCode, hookArgs));
        require(ok && hookAddr.code.length > 0, "hook deploy");
        o.hook = ICOURHook(hookAddr);
        o.factory = new COURFactory(
            deployer,
            IPoolManager(POOL_MANAGER),
            o.hook,
            ICOURFeeVault(address(o.vault)),
            ICOURPriceReader(address(o.reader))
        );
        o.vault.wire(address(o.factory), address(o.hook));
        PoolKey memory hypeUsdc =
            PoolKey(Currency.wrap(address(0)), Currency.wrap(USDC), 3000, 60, IHooks(address(0)));
        PoolKey memory none;
        o.reader.setRoute(WHYPE, hypeUsdc, USDC, none, address(0), 300);
        vm.stopBroadcast();

        require(address(o.vault) == predictedVault, "vault address");
        require(address(o.hook) == hookAddr, "hook address");
        require(address(o.factory) == predictedFactory, "factory address");
        console2.log("COURFeeVault   ", address(o.vault));
        console2.log("COURPriceReader", address(o.reader));
        console2.log("COURHook       ", address(o.hook));
        console2.log("COURFactory    ", address(o.factory));
    }
}
