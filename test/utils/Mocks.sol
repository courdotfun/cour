// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { SwapParams } from "v4-core/types/PoolOperation.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";

contract MockERC20 is ERC20 {
    uint8 internal immutable _dec;

    constructor(string memory n, string memory s, uint8 d) ERC20(n, s) {
        _dec = d;
    }

    function decimals() public view override returns (uint8) {
        return _dec;
    }

    function mint(address to, uint256 amt) external {
        _mint(to, amt);
    }
}

/// @notice 1 % fee on every transfer (must be rejected as a quote asset)
contract MockFeeOnTransfer is MockERC20 {
    constructor() MockERC20("FoT", "FOT", 18) { }

    function _update(address from, address to, uint256 v) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 f = v / 100;
            super._update(from, address(0xFEE), f);
            v -= f;
        }
        super._update(from, to, v);
    }
}

/// @notice Quote asset with a transfer callback that tries to re-enter the PoolManager (swap on the COUR pool)
///         whenever tokens move to/from the hook (i.e. during graduation). Records whether it was blocked.
contract MockCallbackQuote is MockERC20 {
    IPoolManager public pm;
    address public hook;
    PoolKey public key;
    bool public armed;
    bool internal _in;
    uint256 public attempts;
    uint256 public blocked;
    bytes public lastError;

    constructor() MockERC20("Callback", "CBK", 18) { }

    function arm(IPoolManager pm_, address hook_, PoolKey calldata key_) external {
        pm = pm_;
        hook = hook_;
        key = key_;
        armed = true;
    }

    function _update(address from, address to, uint256 v) internal override {
        super._update(from, to, v);
        if (armed && !_in && (from == hook || to == hook)) {
            _in = true;
            attempts++;
            bool z = address(this) == Currency.unwrap(key.currency0); // sell this quote for the token
            try pm.swap(
                key,
                SwapParams({
                    zeroForOne: z,
                    amountSpecified: -1e18,
                    sqrtPriceLimitX96: z ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
                }),
                ""
            ) {
                // re-entry went through (must never happen)
            } catch (bytes memory err) {
                blocked++;
                lastError = err;
            }
            _in = false;
        }
    }
}
