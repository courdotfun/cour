// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";

import { Constants } from "./Constants.sol";
import { Errors } from "./Errors.sol";

/// @title CurveLib
/// @notice The bonding curve of a COUR token is ONE concentrated-liquidity position owned by the hook,
///         over [P_start, P_grad]. With L = √k this is exactly the virtual constant-product curve
///         (vQ + q)(vT − t) = k: the position holds the sellable supply at P_start and the raise at P_grad,
///         and the reserve S − curveTokens valued at P_grad equals the raise (balanced graduation LP).
/// @dev Pool price = currency1 per currency0 (raw units). Token price = quote per token.
///      token = currency0: pool price = token price, buys raise it, P_grad = P_start · 1.0001^Q_TICKS.
///      token = currency1: pool price = 1 / token price, buys lower it, P_grad = P_start / 1.0001^Q_TICKS.
library CurveLib {
    struct Curve {
        int24 tickStart;
        int24 tickGrad;
        uint160 sqrtStart;
        uint160 sqrtGrad;
        uint256 curveTokens; // tokens placed in the curve position (sold out at graduation)
    }

    /// @param startMcQuote start market cap of the whole supply, in raw quote units
    /// @param tokenIsZero whether the token is currency0 of the pool
    function compute(uint256 startMcQuote, bool tokenIsZero) internal pure returns (Curve memory c) {
        if (startMcQuote < Constants.MIN_START_MC_QUOTE) revert Errors.BadCurve();
        uint256 S = Constants.TOTAL_SUPPLY;
        (uint256 a0, uint256 a1) = tokenIsZero ? (S, startMcQuote) : (startMcQuote, S);
        // sqrtPriceX96 = sqrt(a1 / a0) · 2^96, via X128 to avoid overflow for any decimals
        uint256 ratioX128 = FixedPointMathLib.fullMulDiv(a1, 1 << 128, a0);
        uint256 sqrtX96 = FixedPointMathLib.sqrt(ratioX128) << 32;
        if (sqrtX96 < TickMath.MIN_SQRT_PRICE || sqrtX96 >= TickMath.MAX_SQRT_PRICE) revert Errors.BadCurve();
        int24 t = TickMath.getTickAtSqrtPrice(uint160(sqrtX96));

        // Round so the start TOKEN price is at or above the target (curve-favouring).
        int24 ts = tokenIsZero ? _ceil(t) : _floor(t);
        int24 tg = tokenIsZero ? ts + Constants.Q_TICKS : ts - Constants.Q_TICKS;
        int24 minT = _ceil(TickMath.MIN_TICK);
        int24 maxT = _floor(TickMath.MAX_TICK);
        if (ts < minT || ts > maxT || tg < minT || tg > maxT) revert Errors.BadCurve();

        c.tickStart = ts;
        c.tickGrad = tg;
        c.sqrtStart = TickMath.getSqrtPriceAtTick(ts);
        c.sqrtGrad = TickMath.getSqrtPriceAtTick(tg);
        uint256 a = c.sqrtStart;
        uint256 b = c.sqrtGrad;
        // curve share = √Q/(1+√Q) on the rounded grid: S · max(√a,√b) / (√a + √b)
        c.curveTokens = FixedPointMathLib.fullMulDiv(S, a > b ? a : b, a + b);
    }

    function _floor(int24 t) private pure returns (int24) {
        int24 s = Constants.POOL_TICK_SPACING;
        int24 q = t / s;
        if (t < 0 && t % s != 0) q--;
        return q * s;
    }

    function _ceil(int24 t) private pure returns (int24) {
        int24 s = Constants.POOL_TICK_SPACING;
        int24 q = t / s;
        if (t > 0 && t % s != 0) q++;
        return q * s;
    }
}
