// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title Events
library Events {
    /// @notice A token was launched with its one official Uniswap v4 pool (hook = COURHook).
    event TokenLaunched(
        address indexed token,
        bytes32 indexed poolId,
        address indexed creator,
        address quote,
        uint16 creatorFeeBps,
        uint8 creatorMode,
        address feeRecipient,
        uint160 startSqrtPriceX96,
        uint256 startMcQuote,
        uint256 graduationRaise,
        bool usdPriced,
        string metadataURI
    );

    /// @notice Every swap in a COUR pool. `sender` is the swap caller (a router): attribute trades to tx.from.
    ///         Buy: quoteAmount = quote paid incl. fee + tax. Sell: quoteAmount = quote received after fee.
    event Trade(
        address indexed token,
        address indexed sender,
        bool isBuy,
        uint256 quoteAmount,
        uint256 tokenAmount,
        uint256 fee,
        uint256 tax,
        uint160 sqrtPriceX96
    );

    /// @notice The curve sold out inside a swap: full-range LP added, owned by COURHook and locked forever
    ///         (position key: owner = hook, full range, salt = COURHook.LP_SALT).
    event Graduated(
        address indexed token, bytes32 indexed poolId, uint256 tokenLiquidity, uint256 quoteLiquidity, uint128 liquidity
    );

    event FeeTaken(address indexed token, uint256 amount, uint256 toCreatorSide, uint256 toPlatform);
    event FeeClaimed(address indexed token, address indexed recipient, uint256 amount);
    event HolderClaimed(address indexed token, address indexed holder, uint256 amount);
    event PlatformClaimed(address indexed quote, address indexed treasury, uint256 amount);
    event BuybackExecuted(address indexed token, uint256 quoteIn, uint256 tokensOut, bool burned);
    event FeeRecipientChanged(address indexed token, address indexed oldRecipient, address indexed newRecipient);
    event TreasurySet(address indexed treasury);
    event LaunchesPausedSet(bool paused);
    event LaunchParamsSet(uint256 startMcUsd, uint256 minRefLiqUsd, uint256 launchFee);
    event QuoteDeniedSet(address indexed quote, bool denied);
    event QuoteCuratedSet(address indexed quote, bool curated);
    event CustomQuoteEnabledSet(bool enabled);
}
