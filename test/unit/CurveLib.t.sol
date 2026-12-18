// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test } from "forge-std/Test.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";

import { Constants } from "../../src/libraries/Constants.sol";
import { CurveLib } from "../../src/libraries/CurveLib.sol";
import { LaunchTax } from "../../src/libraries/LaunchTax.sol";

contract CurveLibHarness {
    function compute(uint256 mc, bool t0) external pure returns (CurveLib.Curve memory) {
        return CurveLib.compute(mc, t0);
    }
}

/// @notice Pure properties of the curve parameters and the launch tax (fuzzed; profile `audit` = 10,000 runs).
contract CurveLibTest is Test {
    CurveLibHarness h = new CurveLibHarness();
    uint256 constant S = 1_000_000_000e18;

    function testFuzz_curveShape(uint256 mc, bool t0) public view {
        mc = bound(mc, Constants.MIN_START_MC_QUOTE, 1e36);
        CurveLib.Curve memory c;
        try h.compute(mc, t0) returns (CurveLib.Curve memory r) {
            c = r;
        } catch {
            return; // out of the tick range: launch reverts (BadCurve) — never a broken curve
        }
        assertEq(c.tickStart % 60, 0, "start on the grid");
        assertEq(c.tickGrad % 60, 0, "grad on the grid");
        assertEq(t0 ? c.tickGrad - c.tickStart : c.tickStart - c.tickGrad, Constants.Q_TICKS, "Q ticks");
        // curve share ≈ 79.46 % (√Q/(1+√Q) at Q = 1.0001^27060)
        uint256 share = c.curveTokens * 1e6 / S;
        assertGe(share, 794_600);
        assertLe(share, 794_620);
        // start token price >= target (curve-favouring) and within one 60-tick step (0.6 %)
        uint256 targetX18 = mc * 1e18 / S; // quote per token ×1e18 (raw units)
        uint256 sp = uint256(c.sqrtStart);
        uint256 poolPriceX18 = FixedPointMathLib.fullMulDiv(FixedPointMathLib.fullMulDiv(sp, sp, 1 << 96), 1e18, 1 << 96);
        uint256 tokenPriceX18 = t0 ? poolPriceX18 : (poolPriceX18 == 0 ? type(uint256).max : 1e36 / poolPriceX18);
        if (targetX18 > 1e6 && targetX18 < 1e30 && tokenPriceX18 != type(uint256).max) {
            assertGe(tokenPriceX18 * 10_061 / 10_000 + 1, targetX18, "not below target (rounding slack)");
            assertLe(tokenPriceX18, targetX18 * 10_061 / 10_000 + 1, "within 0.61 %");
        }
    }

    function testFuzz_launchTax_monotone_boundedAndZeroAfter5s(uint256 t0, uint256 dt) public pure {
        t0 = bound(t0, 1, 2 ** 40);
        dt = bound(dt, 0, 10);
        uint256 a = LaunchTax.taxBps(t0, t0 + dt);
        uint256 b = LaunchTax.taxBps(t0, t0 + dt + 1);
        assertLe(b, a, "monotone");
        assertLe(a, 9900);
        if (dt >= 5) assertEq(a, 0);
        if (dt == 0) assertEq(a, 9900);
    }

    function testFuzz_feeSplitExact(uint256 amount) public pure {
        amount = bound(amount, 0, 1e40);
        uint256 plat = amount * Constants.PLATFORM_SHARE_BPS / Constants.BPS;
        uint256 creatorSide = amount - plat;
        assertEq(plat + creatorSide, amount);
        assertGe(creatorSide * 10_000, amount * 8000, ">= 80 %");
        assertLe(plat * 10_000, amount * 2000, "<= 20 %");
    }
}
