// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { console2 } from "forge-std/Script.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { IV4Router } from "v4-periphery/src/interfaces/IV4Router.sol";
import { Actions } from "v4-periphery/src/libraries/Actions.sol";

import { COURFactory } from "../../src/COURFactory.sol";
import { Deploy } from "../Deploy.s.sol";

interface IUR {
    function execute(bytes calldata, bytes[] calldata, uint256) external payable;
}

interface IW {
    function deposit() external payable;
}

/// @notice LOCAL ANVIL FORK ONLY (refuses real Elysium RPCs is the operator's job: run against 127.0.0.1).
///         One user action per transaction so every receipt's gasUsed is the real cost of that action.
contract GasReceipts is Deploy {
    IUR constant UR = IUR(0xA13f7611115752DEB2B13813BDDE16A5073e4b45);
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    uint256 internal n;

    function _l(string memory s) internal {
        console2.log(string.concat("TX ", vm.toString(n), " ", s));
        n++;
    }

    function runLocal() external {
        uint256 pk = vm.envUint("PROOF_PK");
        address me = vm.addr(pk);
        Out memory o = deploy(pk, me);
        n = 6; // vault, reader, hook, factory, wire, setRoute

        vm.startBroadcast(pk);
        _l("WHYPE.deposit");
        IW(WHYPE).deposit{ value: 20_000 ether }();
        _l("approve WHYPE->factory");
        IERC20(WHYPE).approve(address(o.factory), type(uint256).max);
        _l("approve WHYPE->Permit2");
        IERC20(WHYPE).approve(PERMIT2, type(uint256).max);
        _l("Permit2 approve WHYPE->UR");
        IAllowanceTransfer(PERMIT2).approve(WHYPE, address(UR), type(uint160).max, type(uint48).max);

        _l("LAUNCH with initial buy 5 WHYPE (CREATOR)");
        o.factory.createToken(_p(0, 5 ether, 1));
        for (uint8 mode; mode < 2; ++mode) {
            string memory m = mode == 0 ? "[CREATOR] " : "[HOLDERS] ";
            _l(string.concat(m, "LAUNCH no initial buy"));
            (address token,) = o.factory.createToken(_p(mode, 0, 10 + mode));
            PoolKey memory key = o.hook.poolKeyOf(token);
            vm.warp(vm.getBlockTimestamp() + 12); // simulation only; anvil blocks are 6 s apart
            bool t0 = Currency.unwrap(key.currency0) == token;
            _l(string.concat(m, "approve token->Permit2"));
            IERC20(token).approve(PERMIT2, type(uint256).max);
            _l(string.concat(m, "Permit2 approve token->UR"));
            IAllowanceTransfer(PERMIT2).approve(token, address(UR), type(uint160).max, type(uint48).max);
            _l(string.concat(m, "BUY 10 WHYPE on the curve (first buy)"));
            _swap(key, !t0, 10 ether);
            _l(string.concat(m, "BUY 10 WHYPE on the curve"));
            _swap(key, !t0, 10 ether);
            _l(string.concat(m, "SELL 50% on the curve"));
            _swap(key, t0, uint128(IERC20(token).balanceOf(me) / 2));
            _l(string.concat(m, "token.transfer to another wallet"));
            IERC20(token).transfer(address(0xBEEF), 1_000e18);
            _l(string.concat(m, "GRADUATION BUY 1000 WHYPE"));
            _swap(key, !t0, 1_000 ether);
            _l(string.concat(m, "BUY 1 WHYPE after graduation"));
            _swap(key, !t0, 1 ether);
            _l(string.concat(m, "SELL 1M tokens after graduation"));
            _swap(key, t0, 1_000_000e18);
            if (mode == 0) {
                _l(string.concat(m, "vault.claim (creator)"));
                o.vault.claim(token);
            } else {
                _l(string.concat(m, "vault.claimHolder"));
                o.vault.claimHolder(token);
            }
        }
        _l("vault.claimPlatform(WHYPE)");
        o.vault.claimPlatform(WHYPE);
        vm.stopBroadcast();
    }

    function _p(uint8 mode, uint256 initialBuy, uint256 salt) internal pure returns (COURFactory.CreateParams memory) {
        return COURFactory.CreateParams({
            name: "Gas",
            symbol: "GAS",
            metadataURI: "ipfs://gas",
            quote: WHYPE,
            creatorFeeBps: 300,
            creatorMode: mode,
            feeRecipient: address(0),
            initialBuyQuote: initialBuy,
            minInitialTokens: 0,
            startMcQuote: 0,
            salt: bytes32(salt)
        });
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
        UR.execute(abi.encodePacked(uint8(0x10)), inputs, block.timestamp + 3600);
    }
}
