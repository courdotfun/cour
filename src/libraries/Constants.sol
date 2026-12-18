// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title Constants
/// @notice Global immutable parameters of COUR.
library Constants {
    /// @notice Fixed token supply: 1,000,000,000 with 18 decimals, minted once to the hook.
    uint256 internal constant TOTAL_SUPPLY = 1_000_000_000e18;

    /// @notice Default start market cap in whole USD for USD-priced quote assets (future launches only).
    uint256 internal constant START_MC_USD = 4_000;

    /// @notice Graduation price = start price × 1.0001^Q_TICKS ≈ 14.97 (Q = 15 on the 60-tick grid).
    ///         The curve sells S·√Q/(1+√Q) ≈ 79.46 % of the supply before graduation.
    int24 internal constant Q_TICKS = 27_060;

    /// @notice Pool key parameters of every COUR pool.
    uint24 internal constant POOL_LP_FEE = 0;
    int24 internal constant POOL_TICK_SPACING = 60;

    /// @notice Creator fee bounds in basis points: 1 %..10 %.
    uint16 internal constant CREATOR_FEE_MIN_BPS = 100;
    uint16 internal constant CREATOR_FEE_MAX_BPS = 1000;

    /// @notice Split of every fee: 20 % platform, the remainder (≥ 80 %) creator side.
    uint256 internal constant PLATFORM_SHARE_BPS = 2000;
    uint256 internal constant BPS = 10_000;

    /// @notice Max tokens the creator may buy in the launch transaction: 50 % of supply.
    uint256 internal constant MAX_INITIAL_BUY_TOKENS = TOTAL_SUPPLY / 2;

    /// @notice Anti-snipe launch tax window (seconds) and starting rate (bps).
    uint256 internal constant LAUNCH_TAX_WINDOW = 5;
    uint256 internal constant LAUNCH_TAX_START_BPS = 9900;

    /// @notice TWAP window (seconds) of the hook's accumulator, used by the buyback guard.
    uint32 internal constant HOOK_TWAP_WINDOW = 300;

    /// @notice Minimum USD depth of a quote asset's price route for it to count as USD-priced.
    uint256 internal constant DEFAULT_MIN_REF_LIQ_USD = 5_000;

    /// @notice Quote-asset rules.
    uint8 internal constant MIN_QUOTE_DECIMALS = 6;
    uint8 internal constant MAX_QUOTE_DECIMALS = 18;
    /// @notice Lower bound for a start market cap expressed in raw quote units (precision floor).
    uint256 internal constant MIN_START_MC_QUOTE = 1e6;

    /// @notice Buyback guards: min notional = 0.40 % of the graduation raise; ≤ 2 % of the pool's quote
    ///         reserve per call; spot within 3 % of the 5-minute TWAP.
    uint256 internal constant MIN_BUYBACK_BPS_OF_RAISE = 40;
    uint256 internal constant BUYBACK_MAX_POOL_BPS = 200;
    uint256 internal constant BUYBACK_MAX_DEVIATION_BPS = 300;
    /// @notice 3 % expressed in ticks (1.0001^296 = 1.0300): the buyback guard compares spot and mean ticks.
    int24 internal constant BUYBACK_MAX_DEVIATION_TICKS = 296;

    /// @notice Launch fee (creator pays only gas).
    uint256 internal constant LAUNCH_FEE = 0;

    /// @notice Burn sink: destination of BUYBACK_BURN tokens and of graduation token rounding dust. (The graduation
    ///         LP is NOT here: it is a position owned by COURHook, locked forever.)
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    /// @notice Canonical Permit2 singleton.
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;

    /// @notice Holder dividend accumulator precision and USD price precision.
    uint256 internal constant ACC_PRECISION = 1e36;
    uint256 internal constant PRICE_PRECISION = 1e18;
}
