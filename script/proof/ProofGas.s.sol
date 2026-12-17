// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Script, console2 } from "forge-std/Script.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { IPositionManager } from "v4-periphery/src/interfaces/IPositionManager.sol";
import { IV4Router } from "v4-periphery/src/interfaces/IV4Router.sol";
import { Actions } from "v4-periphery/src/libraries/Actions.sol";
import { HookMiner } from "v4-periphery/test/shared/HookMiner.sol";

import { ProofCurveHook } from "../../test/proof/ProofCurveHook.sol";
import { ProofToken, IUniversalRouter, IWHYPE } from "../../test/proof/ProofCurveHookFork.t.sol";

/// @notice LOCAL ANVIL FORK ONLY: real transactions so every receipt's gasUsed is the actual cost of one
///         user action (cold/warm storage as on chain). Run against `anvil --fork-url <elysium>`; refuses
///         any other chain state by checking it is a fork with the anvil RPC (chainid 99901 + local URL).
contract ProofGas is Script {
    using PoolIdLibrary for PoolKey;

    IPoolManager constant PM = IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1);
    IPositionManager constant POSM = IPositionManager(0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518);
    IUniversalRouter constant UR = IUniversalRouter(0xA13f7611115752DEB2B13813BDDE16A5073e4b45);
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    address constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    uint256 constant S = 1_000_000_000e18;

    uint256 n;

    function _l(string memory label) internal {
        console2.log(string.concat("TX ", vm.toString(n), " ", label));
        n++;
    }

    function run() external {
        require(block.chainid == 99901, "elysium fork only");
        uint256 pk = vm.envUint("PROOF_PK");
        address me = vm.addr(pk);
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_DONATE_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        bytes memory args = abi.encode(PM, POSM, me, address(0xFEE));
        (address want, bytes32 salt) = HookMiner.find(CREATE2_DEPLOYER, flags, type(ProofCurveHook).creationCode, args);

        vm.startBroadcast(pk);
        _l("deploy hook (CREATE2, mined)");
        ProofCurveHook hook = new ProofCurveHook{ salt: salt }(PM, POSM, me, address(0xFEE));
        require(address(hook) == want, "hook addr");
        _l("WHYPE.deposit");
        IWHYPE(WHYPE).deposit{ value: 5_000 ether }();
        _l("approve WHYPE->Permit2");
        IERC20(WHYPE).approve(PERMIT2, type(uint256).max);
        _l("Permit2 approve WHYPE->UR");
        IAllowanceTransfer(PERMIT2).approve(WHYPE, address(UR), type(uint160).max, type(uint48).max);

        // baseline: the plain hookless v4 pool native HYPE/USDC 0.3 % (script/config/elysium-pairs.json, route WHYPE)
        PoolKey memory base = PoolKey(Currency.wrap(address(0)), Currency.wrap(USDC), 3000, 60, IHooks(address(0)));
        require(
            PoolId.unwrap(base.toId()) == 0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc,
            "baseline key != recorded poolId"
        );
        _l("BASELINE plain v4 swap 1 HYPE->USDC (no hook)");
        _swapNative(base, 1 ether);

        for (uint256 k; k < 2; ++k) {
            bool wantT0 = k == 0;
            string memory o = wantT0 ? "[token=c0] " : "[token=c1] ";
            ProofToken t;
            for (uint256 i; i < 64; ++i) {
                _l(string.concat(o, "deploy test token"));
                t = new ProofToken();
                if ((address(t) < WHYPE) == wantT0) break;
            }
            address token = address(t);
            bool t0 = token < WHYPE;
            PoolKey memory key = PoolKey(
                Currency.wrap(t0 ? token : WHYPE), Currency.wrap(t0 ? WHYPE : token), 0, 60, IHooks(address(hook))
            );
            int24 tickStart = t0 ? int24(-157800) : int24(157800);
            int24 tickGrad = t0 ? tickStart + 27060 : tickStart - 27060;
            uint256 a = TickMath.getSqrtPriceAtTick(tickStart);
            uint256 b = TickMath.getSqrtPriceAtTick(tickGrad);
            uint256 curveTokens = S * (a > b ? a : b) / (a + b);
            _l(string.concat(o, "token.transfer(hook, supply)"));
            IERC20(token).transfer(address(hook), S);
            _l(string.concat(o, "LAUNCH: initialize + add curve position"));
            hook.launch(key, token, tickStart, tickGrad, curveTokens);
            _l(string.concat(o, "approve token->Permit2"));
            IERC20(token).approve(PERMIT2, type(uint256).max);
            _l(string.concat(o, "Permit2 approve token->UR"));
            IAllowanceTransfer(PERMIT2).approve(token, address(UR), type(uint160).max, type(uint48).max);

            Currency cq = Currency.wrap(WHYPE);
            Currency ct = Currency.wrap(token);
            _l(string.concat(o, "BUY 10 WHYPE (first buy of the pool)"));
            _swap(key, !t0, 10 ether, cq, ct);
            _l(string.concat(o, "BUY 10 WHYPE (curve, normal)"));
            _swap(key, !t0, 10 ether, cq, ct);
            _l(string.concat(o, "SELL 50% of tokens (curve, normal)"));
            _swap(key, t0, uint128(IERC20(token).balanceOf(me) / 2), ct, cq);
            _l(string.concat(o, "GRADUATION BUY 1000 WHYPE (curve -> LP NFT dEaD -> remainder on pool)"));
            _swap(key, !t0, 1_000 ether, cq, ct);
            _l(string.concat(o, "BUY 1 WHYPE (after graduation)"));
            _swap(key, !t0, 1 ether, cq, ct);
            _l(string.concat(o, "SELL 1M tokens (after graduation)"));
            _swap(key, t0, 1_000_000e18, ct, cq);
        }
        vm.stopBroadcast();
    }

    function _swapNative(PoolKey memory key, uint128 amountIn) internal {
        bytes memory actions =
            abi.encodePacked(uint8(Actions.SWAP_EXACT_IN_SINGLE), uint8(Actions.SETTLE_ALL), uint8(Actions.TAKE_ALL));
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(IV4Router.ExactInputSingleParams(key, true, amountIn, 0, 0, ""));
        params[1] = abi.encode(key.currency0, uint256(amountIn));
        params[2] = abi.encode(key.currency1, uint256(0));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
        UR.execute{ value: amountIn }(abi.encodePacked(uint8(0x10)), inputs, block.timestamp + 600);
    }

    function _swap(PoolKey memory key, bool zeroForOne, uint128 amountIn, Currency cin, Currency cout) internal {
        bytes memory actions =
            abi.encodePacked(uint8(Actions.SWAP_EXACT_IN_SINGLE), uint8(Actions.SETTLE_ALL), uint8(Actions.TAKE_ALL));
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(IV4Router.ExactInputSingleParams(key, zeroForOne, amountIn, 0, 0, ""));
        params[1] = abi.encode(cin, uint256(amountIn));
        params[2] = abi.encode(cout, uint256(0));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
        UR.execute(abi.encodePacked(uint8(0x10)), inputs, block.timestamp + 600);
    }
}
