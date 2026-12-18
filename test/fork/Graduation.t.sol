// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Vm } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";

import { COURHook } from "../../src/COURHook.sol";
import { COURFeeVault } from "../../src/COURFeeVault.sol";
import { Errors } from "../../src/libraries/Errors.sol";
import { LaunchTax } from "../../src/libraries/LaunchTax.sol";
import { ForkBase } from "../utils/ForkBase.sol";
import { PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { MockCallbackQuote, MockERC20 } from "../utils/Mocks.sol";

/// @notice Graduation inside beforeSwap (full fill) — required tests, on an Elysium fork with the official
///         Universal Router + V4Quoter.
contract GraduationForkTest is ForkBase {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint16 constant FEE = 300; // 3 %

    // ================================================================ 1. quote parity, both orderings, many sizes

    function test_quoteParity_crossing_token0() public {
        if (!on) return;
        _parity(true);
    }

    function test_quoteParity_crossing_token1() public {
        if (!on) return;
        _parity(false);
    }

    function _parity(bool t0) internal {
        (address token, PoolKey memory key) = _launch(L(WHYPE, FEE, 0, 0, 0, t0));
        vm.warp(vm.getBlockTimestamp() + 10); // after the anti-snipe window
        _buy(alice, key, token, 5 ether); // some curve progress first
        uint256 base = _grossForNet(_minNetToGraduate(token, key), FEE); // smallest graduating input
        uint256[6] memory sizes = [base, base + 1, base * 1001 / 1000, base * 3 / 2, base * 3, base * 20];
        for (uint256 i; i < sizes.length; ++i) {
            uint256 snap = vm.snapshotState();
            _assertCrossing(token, key, sizes[i]);
            vm.revertToState(snap);
        }
    }

    function _assertCrossing(address token, PoolKey memory key, uint256 gross) internal {
        uint256 quoted = _quoteBuy(key, token, gross);
        uint256 qBefore = IERC20(WHYPE).balanceOf(bob);
        uint256 feeBefore = _claims(address(vault), WHYPE);
        vm.recordLogs();
        uint256 got = _buy(bob, key, token, gross);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        COURHook.PoolState memory s = _state(token);

        assertEq(got, quoted, "V4Quoter == Universal Router (crossing buy)");
        assertEq(qBefore - IERC20(WHYPE).balanceOf(bob), gross, "full fill: whole input used");
        assertEq(uint8(s.phase), uint8(COURHook.Phase.POOL), "graduated");
        assertEq(_countGraduated(logs), 1, "exactly one graduation");
        assertGt(s.lpLiquidity, 0, "locked LP has liquidity");
        assertEq(_lockedLp(token), s.lpLiquidity, "locked LP position owned by the hook (PoolManager state)");
        assertEq(PM.getLiquidity(key.toId()), s.lpLiquidity, "only the locked LP is active");
        uint256 fee = FixedPointMathLib.mulDivUp(gross, FEE, 10_000);
        uint256 got6909 = _claims(address(vault), WHYPE) - feeBefore;
        assertGe(got6909, fee, "fee on the full input");
        assertLt(got6909 - fee, 1e9, "only graduation rounding dust on top (to the platform)");
        _assertHookClean(token, WHYPE);
    }

    /// @dev nothing stays in the hook after graduation: no ERC-20, no ERC-6909 claims (no leftover delta)
    function _assertHookClean(address token, address quote) internal view {
        assertEq(IERC20(token).balanceOf(address(hook)), 0, "hook token balance");
        assertEq(IERC20(quote).balanceOf(address(hook)), 0, "hook quote balance");
        assertEq(_claims(address(hook), token), 0, "hook token claims");
        assertEq(_claims(address(hook), quote), 0, "hook quote claims");
    }

    // ================================================================ 2. fee + anti-snipe tax over both segments, 20/80 split

    function test_feeAndTax_twoSegments_split_seconds1to5() public {
        if (!on) return;
        for (uint256 k; k < 2; ++k) {
            (address token, PoolKey memory key) = _launch(L(WHYPE, FEE, 0, 0, 0, k == 0));
            uint256 launchedAt = _state(token).launchedAt;
            for (uint256 dt = 1; dt <= 5; ++dt) {
                uint256 snap = vm.snapshotState();
                vm.warp(launchedAt + dt);
                uint256 rate = FEE + LaunchTax.taxBps(launchedAt, block.timestamp);
                uint256 needed = _needed(token);
                // 2x what the curve needs: part fills the curve, part fills the new pool
                uint256 gross = FixedPointMathLib.mulDivUp(needed, 10_000, 10_000 - rate) * 2;
                uint256 fee = FixedPointMathLib.mulDivUp(gross, FEE, 10_000);
                uint256 tax = LaunchTax.taxOn(gross, launchedAt, block.timestamp);
                COURFeeVault.TokenData memory before = vault.tokenData(token);
                uint256 platBefore = vault.platformOwed(WHYPE);
                uint256 claimsBefore = _claims(address(vault), WHYPE);

                vm.recordLogs();
                _buy(bob, key, token, gross);
                Vm.Log[] memory logs = vm.getRecordedLogs();

                uint256 charge = fee + tax;
                uint256 plat = fee * 2000 / 10_000; // 20 % of the FEE; the tax goes 100 % to the platform (D-B)
                assertEq(_countGraduated(logs), 1, "graduated in the taxed buy");
                uint256 dust = _claims(address(vault), WHYPE) - claimsBefore - charge; // reverts if < charge
                assertLt(dust, 1e9, "graduation rounding dust only");
                assertEq(vault.platformOwed(WHYPE) - platBefore, plat + tax + dust, "platform: 20 % of fee + all tax + dust");
                assertEq(vault.tokenData(token).creatorOwed - before.creatorOwed, fee - plat, "creator: 80 % of fee, no tax");
                assertGt(gross - charge - needed, 0, "pool segment non-empty");
                (uint256 tf, uint256 tt) = _tradeFeeTax(logs);
                assertEq(tf, fee, "Trade.fee");
                assertEq(tt, tax, "Trade.tax");
                vm.revertToState(snap);
            }
        }
    }

    function test_antiSnipe_firstSecondReverts() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, FEE, 0, 0, 0, true));
        vm.expectRevert();
        this.extBuy(bob, key, token, 1 ether);
        vm.expectRevert(); // also a would-be graduating buy
        this.extBuy(bob, key, token, 10_000 ether);
    }

    function extBuy(address u, PoolKey memory key, address token, uint256 amt) external {
        _buy(u, key, token, amt);
    }

    // ================================================================ 3. exactly once, remainder on the new pool

    function test_graduatesExactlyOnce_remainderOnNewPool() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, FEE, 0, 0, 0, false));
        vm.warp(vm.getBlockTimestamp() + 10);
        uint256 curveTokens = _state(token).curveTokens;
        uint256 got = _buy(bob, key, token, 2_000 ether);
        COURHook.PoolState memory s = _state(token);
        assertGt(got, curveTokens - 1e18, "curve tokens + pool remainder");
        uint160 pAfter = _sqrtP(key);
        assertTrue(s.tokenIsZero ? pAfter > s.sqrtGrad : pAfter < s.sqrtGrad, "remainder moved the new pool");
        // later big buys never graduate again
        vm.recordLogs();
        _buy(carol, key, token, 5_000 ether);
        assertEq(_countGraduated(vm.getRecordedLogs()), 0, "no second graduation");
        assertEq(_lockedLp(token), s.lpLiquidity, "locked LP untouched");
        _assertHookClean(token, WHYPE);
    }

    // ================================================================ 4. edge cases

    /// net input exactly reaches P_grad: graduation with zero remainder, price exactly P_grad
    function test_edge_exactStopAtGraduationPrice() public {
        if (!on) return;
        for (uint256 k; k < 2; ++k) {
            (address token, PoolKey memory key) = _launch(L(WHYPE, FEE, 0, 0, 0, k == 0));
            vm.warp(vm.getBlockTimestamp() + 10);
            _buy(alice, key, token, 3 ether);
            uint256 g = _grossForNet(_minNetToGraduate(token, key), FEE);
            uint256 quoted = _quoteBuy(key, token, g);
            uint256 got = _buy(bob, key, token, g);
            COURHook.PoolState memory s = _state(token);
            assertEq(uint8(s.phase), uint8(COURHook.Phase.POOL), "graduated");
            assertEq(_sqrtP(key), s.sqrtGrad, "price exactly P_grad");
            assertEq(got, quoted, "quote parity");
            _assertHookClean(token, WHYPE);
            // one wei more on a fresh launch
            (address token2, PoolKey memory key2) = _launch(L(WHYPE, FEE, 0, 0, 0, k == 0));
            vm.warp(vm.getBlockTimestamp() + 10);
            _buy(alice, key2, token2, 3 ether);
            uint256 g2 = _grossForNet(_minNetToGraduate(token2, key2), FEE) + 1;
            uint256 q2 = _quoteBuy(key2, token2, g2);
            assertEq(_buy(bob, key2, token2, g2), q2, "quote parity (+1 wei)");
            assertEq(uint8(_state(token2).phase), uint8(COURHook.Phase.POOL), "graduated (+1 wei)");
            _assertHookClean(token2, WHYPE);
        }
    }

    /// one wei short of P_grad: no graduation
    function test_edge_oneWeiShort_noGraduation() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, FEE, 0, 0, 0, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        uint256 g = _grossForNet(_minNetToGraduate(token, key) - 1, FEE);
        _buy(bob, key, token, g);
        assertEq(uint8(_state(token).phase), uint8(COURHook.Phase.CURVE), "still on the curve");
    }

    function test_edge_sellRightAfterGraduation_sameBlock() public {
        if (!on) return;
        for (uint256 k; k < 2; ++k) {
            (address token, PoolKey memory key) = _launch(L(WHYPE, FEE, 0, 0, 0, k == 0));
            vm.warp(vm.getBlockTimestamp() + 10);
            uint256 got = _buy(bob, key, token, 1_500 ether);
            uint256 claims = _claims(address(vault), WHYPE);
            uint256 out = _sell(bob, key, token, got / 10); // same block, same timestamp
            assertGt(out, 0, "sell after graduation");
            assertGt(_claims(address(vault), WHYPE), claims, "sell fee charged");
        }
    }

    // ================================================================ helpers

    /// @dev smallest net quote that graduates, found on the real pool (snapshots): the PoolManager rounds each
    ///      swap step up, so it can be a few wei above the one-step estimate `_needed`
    function _minNetToGraduate(address token, PoolKey memory key) internal returns (uint256) {
        uint256 est = _needed(token);
        uint256 lo = est > 200 ? est - 200 : 0; // does not graduate
        uint256 hi = est + 200; // graduates
        while (hi - lo > 1) {
            uint256 mid = (lo + hi) / 2;
            uint256 snap = vm.snapshotState();
            _buy(carol, key, token, _grossForNet(mid, FEE));
            bool g = uint8(_state(token).phase) == uint8(COURHook.Phase.POOL);
            vm.revertToState(snap);
            if (g) hi = mid;
            else lo = mid;
        }
        emit log_named_int("exact cost to P_grad minus one-step estimate (wei)", int256(hi) - int256(est));
        return hi;
    }

    /// @dev smallest gross whose net (gross − ceil(gross·fee)) equals `net` (no tax: called after the window)
    function _grossForNet(uint256 net, uint16 fee) internal pure returns (uint256 g) {
        g = FixedPointMathLib.mulDivUp(net, 10_000, 10_000 - fee);
        while (g > 0 && g - FixedPointMathLib.mulDivUp(g, fee, 10_000) > net) g--;
        while (g - FixedPointMathLib.mulDivUp(g, fee, 10_000) < net) g++;
        require(g - FixedPointMathLib.mulDivUp(g, fee, 10_000) == net, "no exact gross");
    }

    function _tradeFeeTax(Vm.Log[] memory logs) internal view returns (uint256 fee, uint256 tax) {
        bytes32 sig = keccak256("Trade(address,address,bool,uint256,uint256,uint256,uint256,uint160)");
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == sig) {
                (,,, fee, tax,) = abi.decode(logs[i].data, (bool, uint256, uint256, uint256, uint256, uint160));
            }
        }
    }

    function _containsSelector(bytes memory data, bytes4 sel) internal pure returns (bool) {
        if (data.length < 4) return false;
        for (uint256 i; i + 4 <= data.length; ++i) {
            if (data[i] == sel[0] && data[i + 1] == sel[1] && data[i + 2] == sel[2] && data[i + 3] == sel[3]) {
                return true;
            }
        }
        return false;
    }
}
