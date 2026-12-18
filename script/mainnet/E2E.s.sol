// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Script, console2 } from "forge-std/Script.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { IV4Router } from "v4-periphery/src/interfaces/IV4Router.sol";
import { Actions } from "v4-periphery/src/libraries/Actions.sol";

import { COURFactory } from "../../src/COURFactory.sol";
import { COURFeeVault } from "../../src/COURFeeVault.sol";
import { ICOURHook } from "../../src/interfaces/ICOURHook.sol";

interface IUR {
    function execute(bytes calldata, bytes[] calldata, uint256) external payable;
}

interface IW {
    function deposit() external payable;
}

/// @notice Small-amount E2E on the freshly deployed set, run by the deployer BEFORE the ownership handover.
///         Two phases because the first launch second is blocked (anti-snipe) and seconds 1–5 are taxed:
///           1. `launch()`              — wrap 0.01 HYPE, launch one CREATOR test token (no initial buy)
///           2. `trade(token)` (> 5 s later) — buy 0.005 WHYPE, sell half, creator claim
///         Env: DEPLOYER_PK, COUR_FACTORY, COUR_VAULT, COUR_HOOK.
contract E2E is Script {
    IUR constant UR = IUR(0xA13f7611115752DEB2B13813BDDE16A5073e4b45);
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;

    function launch() external returns (address token) {
        require(block.chainid == 99901, "Elysium only");
        uint256 pk = vm.envUint("DEPLOYER_PK");
        COURFactory factory = COURFactory(vm.envAddress("COUR_FACTORY"));
        vm.startBroadcast(pk);
        IW(WHYPE).deposit{ value: 0.01 ether }();
        IERC20(WHYPE).approve(address(factory), type(uint256).max);
        (token,) = factory.createToken(
            COURFactory.CreateParams({
                name: "COUR E2E Test",
                symbol: "CTEST",
                metadataURI: "",
                quote: WHYPE,
                creatorFeeBps: 300,
                creatorMode: 0,
                feeRecipient: address(0),
                initialBuyQuote: 0,
                minInitialTokens: 0,
                startMcQuote: 0,
                salt: bytes32(uint256(0xC0DE))
            })
        );
        vm.stopBroadcast();
        console2.log("E2E_TOKEN", token);
    }

    function trade(address token) external {
        require(block.chainid == 99901, "Elysium only");
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address me = vm.addr(pk);
        COURFeeVault vault = COURFeeVault(vm.envAddress("COUR_VAULT"));
        PoolKey memory key = ICOURHook(vm.envAddress("COUR_HOOK")).poolKeyOf(token);
        bool t0 = Currency.unwrap(key.currency0) == token;

        vm.startBroadcast(pk);
        IERC20(WHYPE).approve(PERMIT2, type(uint256).max);
        IAllowanceTransfer(PERMIT2).approve(WHYPE, address(UR), type(uint160).max, type(uint48).max);
        IERC20(token).approve(PERMIT2, type(uint256).max);
        IAllowanceTransfer(PERMIT2).approve(token, address(UR), type(uint160).max, type(uint48).max);
        _swap(key, !t0, 0.005 ether); // buy
        uint256 bal = IERC20(token).balanceOf(me);
        _swap(key, t0, uint128(bal / 2)); // sell half
        uint256 claimed = vault.claim(token); // creator fee (feeRecipient = deployer)
        vm.stopBroadcast();

        console2.log("tokens bought", bal);
        console2.log("tokens left  ", IERC20(token).balanceOf(me));
        console2.log("creator claim", claimed);
        require(bal > 0 && claimed > 0, "E2E failed");
    }

    function _swap(PoolKey memory key, bool zeroForOne, uint128 amountIn) internal {
        bytes memory actions =
            abi.encodePacked(uint8(Actions.SWAP_EXACT_IN_SINGLE), uint8(Actions.SETTLE_ALL), uint8(Actions.TAKE_ALL));
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(IV4Router.ExactInputSingleParams(key, zeroForOne, amountIn, 0, 0, ""));
        (Currency cin, Currency cout) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        params[1] = abi.encode(cin, uint256(amountIn));
        params[2] = abi.encode(cout, uint256(0));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
        UR.execute(abi.encodePacked(uint8(0x10)), inputs, block.timestamp + 600);
    }
}
