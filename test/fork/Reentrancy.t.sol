// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IUnlockCallback } from "v4-core/interfaces/callback/IUnlockCallback.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { ModifyLiquidityParams } from "v4-core/types/PoolOperation.sol";

import { COURHook } from "../../src/COURHook.sol";
import { Errors } from "../../src/libraries/Errors.sol";
import { COURHookHarness } from "../utils/COURHookHarness.sol";
import { ForkBase } from "../utils/ForkBase.sol";
import { MockCallbackQuote } from "../utils/Mocks.sol";

/// @notice Re-entrancy during graduation. Runs against COURHookHarness (= COURHook + a test-only lock setter).
contract ReentrancyForkTest is ForkBase, IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint8 internal mode; // 0 add liquidity, 1 donate

    function _hookArtifact() internal pure override returns (string memory) {
        return "COURHookHarness.sol:COURHookHarness";
    }

    /// (a) a quote asset whose transfers call back into the PoolManager: graduation never moves the quote
    ///     (it nets inside the PoolManager), so no quote code runs while the pool graduates; graduation works.
    function test_callbackQuote_noQuoteCodeRunsDuringGraduation() public {
        if (!on) return;
        for (uint256 k; k < 2; ++k) {
            MockCallbackQuote cq = new MockCallbackQuote();
            cq.mint(creator, 1e30);
            cq.mint(bob, 1e30);
            (address token, PoolKey memory key) = _launch(L(address(cq), 300, 0, 0, 1_000e18, k == 0));
            vm.warp(vm.getBlockTimestamp() + 10);
            cq.arm(PM, address(hook), key); // re-enters on any transfer to/from the hook
            _buy(bob, key, token, 1_000e18);
            _buy(bob, key, token, 10_000e18); // crosses P_grad (raise ≈ 3,08e21)
            assertEq(uint8(hook.poolState(token).phase), uint8(COURHook.Phase.POOL), "graduated with a custom quote");
            assertEq(cq.attempts(), 0, "no quote transfer touched the hook: no untrusted code during graduation");
            assertEq(IERC20(address(cq)).balanceOf(address(hook)), 0);
            assertEq(IERC20(token).balanceOf(address(hook)), 0);
            assertGt(_lockedLp(token), 0, "locked LP");
        }
    }

    /// (b) while the graduation lock is set, every entry point of that pool (and any other) is refused
    function test_lock_refusesSwapAddDonate() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 300, 0, 0, 0, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        _buy(alice, key, token, 1 ether); // normal before the lock
        COURHookHarness(address(hook)).lockForTest(PoolId.unwrap(key.toId())); // same tx: transient lock stays set
        vm.expectRevert();
        this.extBuy(bob, key, token, 1 ether);
        vm.expectRevert();
        this.extSell(alice, key, token, 1e18);
        mode = 0;
        assertTrue(_refused(key), "add liquidity refused (Reentrancy)");
        mode = 1;
        assertTrue(_refused(key), "donate refused (Reentrancy)");
        COURHookHarness(address(hook)).lockForTest(bytes32(0));
        _buy(bob, key, token, 1 ether); // works again once released
    }

    function extBuy(address u, PoolKey memory key, address token, uint256 a) external {
        _buy(u, key, token, a);
    }

    function extSell(address u, PoolKey memory key, address token, uint256 a) external {
        _sell(u, key, token, a);
    }

    function _refused(PoolKey memory key) internal returns (bool) {
        try PM.unlock(abi.encode(key)) {
            return false;
        } catch (bytes memory err) {
            return _has(err, Errors.Reentrancy.selector);
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        PoolKey memory key = abi.decode(data, (PoolKey));
        if (mode == 0) PM.modifyLiquidity(key, ModifyLiquidityParams(-887220, 887220, 1e18, 0), "");
        else PM.donate(key, 1, 1, "");
        return "";
    }

    function _has(bytes memory d, bytes4 sel) internal pure returns (bool) {
        for (uint256 i; i + 4 <= d.length; ++i) {
            if (d[i] == sel[0] && d[i + 1] == sel[1] && d[i + 2] == sel[2] && d[i + 3] == sel[3]) return true;
        }
        return false;
    }
}
