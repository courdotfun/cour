// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { CreatorMode } from "../types/CreatorMode.sol";

interface ICOURFeeVault {
    function registerToken(
        address token,
        address quote,
        address creator,
        CreatorMode mode,
        address feeRecipient,
        uint256 minBuyback
    ) external;

    /// @notice Hook only: `amount` quote was just minted to the vault as ERC-6909 claims; split it.
    function notify(address token, uint256 amount) external;

    /// @notice Hook only: graduation rounding dust credited to the platform (already minted as claims).
    function creditPlatform(address quote, uint256 amount) external;

    /// @notice Called by a HOLDERS-mode token before every balance change.
    function beforeBalanceChange(address from, address to, uint256 amount) external;
}
