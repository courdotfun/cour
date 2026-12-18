// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";

/// @title TickQuote
/// @notice `getQuoteAtTick` from Uniswap's OracleLibrary (0.8-native, 512-bit safe).
library TickQuote {
    /// @notice Quote `baseAmount` of base token in terms of quote token at a given tick.
    function getQuoteAtTick(int24 tick, uint256 baseAmount, address baseToken, address quoteToken)
        internal
        pure
        returns (uint256 quoteAmount)
    {
        uint160 sqrtPriceX96 = TickMath.getSqrtPriceAtTick(tick);
        if (sqrtPriceX96 <= type(uint128).max) {
            uint256 ratioX192 = uint256(sqrtPriceX96) * sqrtPriceX96;
            quoteAmount = baseToken < quoteToken
                ? FixedPointMathLib.fullMulDiv(ratioX192, baseAmount, 1 << 192)
                : FixedPointMathLib.fullMulDiv(1 << 192, baseAmount, ratioX192);
        } else {
            uint256 ratioX128 = FixedPointMathLib.fullMulDiv(sqrtPriceX96, sqrtPriceX96, 1 << 64);
            quoteAmount = baseToken < quoteToken
                ? FixedPointMathLib.fullMulDiv(ratioX128, baseAmount, 1 << 128)
                : FixedPointMathLib.fullMulDiv(1 << 128, baseAmount, ratioX128);
        }
    }
}
