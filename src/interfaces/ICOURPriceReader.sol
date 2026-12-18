// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface ICOURPriceReader {
    /// @notice USD per WHOLE asset ×1e18 and the USD depth of its primary pool; ok = false when the asset
    ///         has no configured, unfrozen, priceable route (never a made-up price).
    function tryUsd(address asset) external view returns (bool ok, uint256 priceX18, uint256 depthUsd);

    /// @notice true when the asset is meant to be USD-priced (a route is configured, or it is the USD stable).
    function hasRoute(address asset) external view returns (bool);
}
