// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @title Errors
library Errors {
    // access
    error OnlyFactory();
    error OnlyHook();
    error OnlyPoolManager();
    error OnlyRecipient();
    error AlreadyInitialized();
    error ZeroAddress();
    // launch
    error LaunchesPaused();
    error WrongLaunchFee();
    error FeeOutOfRange();
    error WrongMode();
    error QuoteInvalid();
    error QuoteDenied();
    error QuoteNotAllowed();
    error QuoteTransferMismatch();
    error StartMcNotAllowed();
    error BadCurve();
    error InitialBuyTooLarge();
    error BadParams();
    error QuotePriceUnavailable();
    // swaps
    error UnknownPool();
    error ExactOutputNotSupported();
    error AntiSnipe();
    error CurvePhase();
    error Reentrancy();
    error GraduationMismatch();
    error PriceLimitNotSupported();
    error Slippage();
    // fees / buyback
    error BuybackTooSmall();
    error BuybackTooLarge();
    error TwapWindowNotReady();
    error PriceDeviation();
}
