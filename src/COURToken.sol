// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { ERC20Permit } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

import { ICOURFeeVault } from "./interfaces/ICOURFeeVault.sol";
import { Constants } from "./libraries/Constants.sol";

/// @title COURToken
/// @notice Fixed-supply (1e9, 18 decimals) ERC-20 + Permit launched by COURFactory. The whole supply is
///         minted once to COURHook (curve position + graduation reserve). No owner, mint, burn, pause,
///         blacklist or transfer tax.
/// @dev HOLDERS mode: `holderRewards` is COURFeeVault and every balance change notifies it BEFORE balances
///      move; the vault keys its accounting by msg.sender (this token).
contract COURToken is ERC20, ERC20Permit {
    address public immutable factory;
    address public immutable quote;
    address public immutable creator;
    /// @notice COURFeeVault in HOLDERS mode, else address(0).
    address public immutable holderRewards;

    string internal _metadataURI;

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataURI_,
        address quote_,
        address creator_,
        address holderRewards_,
        address supplyTo_
    ) ERC20(name_, symbol_) ERC20Permit(name_) {
        factory = msg.sender;
        quote = quote_;
        creator = creator_;
        holderRewards = holderRewards_;
        _metadataURI = metadataURI_;
        _mint(supplyTo_, Constants.TOTAL_SUPPLY);
    }

    /// @notice ipfs:// JSON with name, symbol, description, image, links.
    function metadataURI() external view returns (string memory) {
        return _metadataURI;
    }

    function _update(address from, address to, uint256 value) internal override {
        address hr = holderRewards;
        if (hr != address(0)) ICOURFeeVault(hr).beforeBalanceChange(from, to, value);
        super._update(from, to, value);
    }
}
