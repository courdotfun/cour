// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

interface ICOURPriceReader {
    /// @notice USD per WHOLE asset ×1e18 and the USD depth of its primary pool; ok = false when the asset
    ///         has no configured, unfrozen, priceable route (never a made-up price).
    function tryUsd(address asset) external view returns (bool ok, uint256 priceX18, uint256 depthUsd);
}
