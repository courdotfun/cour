// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { PoolKey } from "v4-core/types/PoolKey.sol";

interface ICOURHook {
    struct LaunchParams {
        PoolKey key;
        address token;
        uint16 feeBps;
        int24 tickStart;
        int24 tickGrad;
        uint256 curveTokens;
    }

    /// @notice Factory only: registers the pool, initializes it at P_start and seeds the curve position.
    /// @return raise quote held by the curve position at P_grad (accounting graduation raise)
    function launch(LaunchParams calldata p) external returns (uint256 raise);

    function poolKeyOf(address token) external view returns (PoolKey memory);
    function graduated(address token) external view returns (bool);
    /// @notice Quote reserve backing the price: curve position (curve phase) or in-range pool reserve.
    function poolQuoteReserve(address token) external view returns (uint256);
    /// @notice spot tick and 5-minute mean tick of the pool (pool orientation; the buyback guard compares ticks).
    function tickInfo(address token) external view returns (int24 spotTick, int24 meanTick);
    function twapWindowFull(address token) external view returns (bool);
}
