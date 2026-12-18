// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Ownable, Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IERC20Metadata } from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuardTransient } from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";

import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IUnlockCallback } from "v4-core/interfaces/callback/IUnlockCallback.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { BalanceDelta } from "v4-core/types/BalanceDelta.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { SwapParams } from "v4-core/types/PoolOperation.sol";

import { COURToken } from "./COURToken.sol";
import { ICOURFeeVault } from "./interfaces/ICOURFeeVault.sol";
import { ICOURHook } from "./interfaces/ICOURHook.sol";
import { ICOURPriceReader } from "./interfaces/ICOURPriceReader.sol";
import { Constants } from "./libraries/Constants.sol";
import { CurveLib } from "./libraries/CurveLib.sol";
import { Errors } from "./libraries/Errors.sol";
import { Events } from "./libraries/Events.sol";
import { CREATOR_MODE_MAX, CreatorMode } from "./types/CreatorMode.sol";

/// @title COURFactory
/// @notice Launches COUR tokens: one fixed-supply ERC-20 and its ONE official Uniswap v4 pool (fee 0, tick
///         spacing 60, hook COURHook), open market from the first block. Any standard ERC-20 can be the quote
///         asset (checks below). The owner (Ownable2Step) can only gate FUTURE launches; nothing about an
///         existing token (fee, mode, recipient, curve, balances, trading) can be changed by anyone.
contract COURFactory is IUnlockCallback, Ownable2Step, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;
    using PoolIdLibrary for PoolKey;

    struct CreateParams {
        string name;
        string symbol;
        string metadataURI;
        address quote; // standard ERC-20 (WHYPE for HYPE)
        uint16 creatorFeeBps; // 100..1000
        uint8 creatorMode; // 0 CREATOR · 1 HOLDERS · 2 BUYBACK · 3 BUYBACK_BURN
        address feeRecipient; // creator-side recipient; msg.sender if zero
        uint256 initialBuyQuote; // optional tax-free launch buy (fee applies), ≤ 50 % of supply, never graduates
        uint256 minInitialTokens; // slippage bound for the initial buy
        uint256 startMcQuote; // ONLY for quote assets without a USD price: start market cap in raw quote units
        bytes32 salt; // CREATE2 salt (mixed with msg.sender)
    }

    IPoolManager public immutable poolManager;
    ICOURHook public immutable hook;
    ICOURFeeVault public immutable feeVault;
    ICOURPriceReader public immutable priceReader;

    // future launches only
    uint256 public startMcUsd = Constants.START_MC_USD;
    uint256 public minRefLiqUsd = Constants.DEFAULT_MIN_REF_LIQ_USD;
    uint256 public launchFee = Constants.LAUNCH_FEE;
    bool public launchesPaused;
    bool public customQuoteEnabled = true;
    mapping(address => bool) public quoteDenied;
    mapping(address => bool) public quoteCurated;

    mapping(address => bool) public isCOURToken;
    mapping(address => bytes32) public poolIdOf;

    constructor(
        address owner_,
        IPoolManager poolManager_,
        ICOURHook hook_,
        ICOURFeeVault feeVault_,
        ICOURPriceReader priceReader_
    ) Ownable(owner_) {
        if (
            address(poolManager_) == address(0) || address(hook_) == address(0) || address(feeVault_) == address(0)
                || address(priceReader_) == address(0)
        ) revert Errors.ZeroAddress();
        poolManager = poolManager_;
        hook = hook_;
        feeVault = feeVault_;
        priceReader = priceReader_;
    }

    // =============================================================== launch

    function createToken(CreateParams calldata p)
        external
        payable
        nonReentrant
        returns (address token, bytes32 poolId)
    {
        if (msg.value != launchFee) revert Errors.WrongLaunchFee();
        if (launchesPaused) revert Errors.LaunchesPaused();
        if (p.creatorFeeBps < Constants.CREATOR_FEE_MIN_BPS || p.creatorFeeBps > Constants.CREATOR_FEE_MAX_BPS) {
            revert Errors.FeeOutOfRange();
        }
        if (p.creatorMode > CREATOR_MODE_MAX) revert Errors.WrongMode();
        uint8 dec = _checkQuote(p.quote);
        (uint256 startMcQuote, bool usdPriced) = _startMc(p.quote, dec, p.startMcQuote);

        CreatorMode mode = CreatorMode(p.creatorMode);
        address feeRecipient = p.feeRecipient == address(0) ? msg.sender : p.feeRecipient;

        token = address(
            new COURToken{ salt: keccak256(abi.encode(msg.sender, p.salt)) }(
                p.name,
                p.symbol,
                p.metadataURI,
                p.quote,
                msg.sender,
                mode == CreatorMode.HOLDERS ? address(feeVault) : address(0),
                address(hook)
            )
        );
        bool tokenIsZero = token < p.quote;
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(tokenIsZero ? token : p.quote),
            currency1: Currency.wrap(tokenIsZero ? p.quote : token),
            fee: Constants.POOL_LP_FEE,
            tickSpacing: Constants.POOL_TICK_SPACING,
            hooks: IHooks(address(hook))
        });
        poolId = PoolId.unwrap(key.toId());
        isCOURToken[token] = true;
        poolIdOf[token] = poolId;

        CurveLib.Curve memory c = CurveLib.compute(startMcQuote, tokenIsZero);
        uint256 raise = hook.launch(
            ICOURHook.LaunchParams({
                key: key,
                token: token,
                feeBps: p.creatorFeeBps,
                tickStart: c.tickStart,
                tickGrad: c.tickGrad,
                curveTokens: c.curveTokens
            })
        );
        feeVault.registerToken(
            token,
            p.quote,
            msg.sender,
            mode,
            feeRecipient,
            (raise * Constants.MIN_BUYBACK_BPS_OF_RAISE) / Constants.BPS
        );

        if (p.initialBuyQuote > 0) {
            _pullExact(p.quote, msg.sender, p.initialBuyQuote);
            bytes memory ret = poolManager.unlock(abi.encode(key, tokenIsZero, p.initialBuyQuote, feeRecipient));
            (uint256 used, uint256 tokensOut) = abi.decode(ret, (uint256, uint256));
            if (used != p.initialBuyQuote || tokensOut > Constants.MAX_INITIAL_BUY_TOKENS) {
                revert Errors.InitialBuyTooLarge();
            }
            if (tokensOut < p.minInitialTokens) revert Errors.Slippage();
        } else {
            _probe(p.quote, dec);
        }

        emit Events.TokenLaunched(
            token,
            poolId,
            msg.sender,
            p.quote,
            p.creatorFeeBps,
            p.creatorMode,
            feeRecipient,
            c.sqrtStart,
            startMcQuote,
            raise,
            usdPriced,
            p.metadataURI
        );
    }

    /// @dev initial buy = a normal swap on the new pool by this factory (hook: fee yes, tax no, no graduation)
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert Errors.OnlyPoolManager();
        (PoolKey memory key, bool tokenIsZero, uint256 amountIn, address to) =
            abi.decode(data, (PoolKey, bool, uint256, address));
        BalanceDelta d = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: !tokenIsZero,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: tokenIsZero ? TickMath.MAX_SQRT_PRICE - 1 : TickMath.MIN_SQRT_PRICE + 1
            }),
            ""
        );
        (int128 dq, int128 dt) = tokenIsZero ? (d.amount1(), d.amount0()) : (d.amount0(), d.amount1());
        uint256 used = uint256(uint128(-dq));
        uint256 out = uint256(uint128(dt));
        Currency qc = tokenIsZero ? key.currency1 : key.currency0;
        poolManager.sync(qc);
        IERC20(Currency.unwrap(qc)).safeTransfer(address(poolManager), used);
        poolManager.settle();
        poolManager.take(tokenIsZero ? key.currency0 : key.currency1, to, out);
        return abi.encode(used, out);
    }

    // =============================================================== quote asset rules

    function _checkQuote(address q) internal view returns (uint8 dec) {
        if (q.code.length == 0 || isCOURToken[q]) revert Errors.QuoteInvalid();
        if (quoteDenied[q]) revert Errors.QuoteDenied();
        if (!customQuoteEnabled && !quoteCurated[q]) revert Errors.QuoteNotAllowed();
        try IERC20Metadata(q).decimals() returns (uint8 d) {
            dec = d;
        } catch {
            revert Errors.QuoteInvalid();
        }
        if (dec < Constants.MIN_QUOTE_DECIMALS || dec > Constants.MAX_QUOTE_DECIMALS) revert Errors.QuoteInvalid();
    }

    /// @dev USD-priced quote: $startMcUsd at the launch-time price (creator cannot override). Unpriced quote:
    ///      the creator's start market cap in raw quote units (Q = 15 fixed by the curve).
    function _startMc(address q, uint8 dec, uint256 creatorStartMc) internal view returns (uint256 mc, bool priced) {
        (bool ok, uint256 priceX18, uint256 depthUsd) = priceReader.tryUsd(q);
        priced = ok && priceX18 != 0 && depthUsd >= minRefLiqUsd;
        // fail closed: a quote that is meant to be USD-priced but cannot be priced right now (frozen route, thin
        // or moved pool, failed cross-check) is refused — never silently treated as "unpriced"
        if (!priced && priceReader.hasRoute(q)) revert Errors.QuotePriceUnavailable();
        if (priced) {
            if (creatorStartMc != 0) revert Errors.StartMcNotAllowed();
            mc = FixedPointMathLib.fullMulDiv(startMcUsd * Constants.PRICE_PRECISION, 10 ** uint256(dec), priceX18);
        } else {
            mc = creatorStartMc;
        }
        if (mc < Constants.MIN_START_MC_QUOTE) revert Errors.BadCurve();
    }

    /// @dev pulls exactly `amount` (rejects fee-on-transfer and other non-standard transfers)
    function _pullExact(address q, address from, uint256 amount) internal {
        uint256 b = IERC20(q).balanceOf(address(this));
        IERC20(q).safeTransferFrom(from, address(this), amount);
        if (IERC20(q).balanceOf(address(this)) - b != amount) revert Errors.QuoteTransferMismatch();
    }

    /// @dev launches without an initial buy still prove the quote moves 1:1, both ways
    function _probe(address q, uint8 dec) internal {
        uint256 amount = 10 ** uint256(dec) / 100;
        _pullExact(q, msg.sender, amount);
        uint256 b = IERC20(q).balanceOf(msg.sender);
        IERC20(q).safeTransfer(msg.sender, amount);
        if (IERC20(q).balanceOf(msg.sender) - b != amount) revert Errors.QuoteTransferMismatch();
    }

    // =============================================================== admin (future launches only)

    function setLaunchesPaused(bool paused) external onlyOwner {
        launchesPaused = paused;
        emit Events.LaunchesPausedSet(paused);
    }

    function setLaunchParams(uint256 startMcUsd_, uint256 minRefLiqUsd_, uint256 launchFee_) external onlyOwner {
        if (startMcUsd_ == 0) revert Errors.BadParams();
        startMcUsd = startMcUsd_;
        minRefLiqUsd = minRefLiqUsd_;
        launchFee = launchFee_;
        emit Events.LaunchParamsSet(startMcUsd_, minRefLiqUsd_, launchFee_);
    }

    function setQuoteDenied(address quote, bool denied) external onlyOwner {
        quoteDenied[quote] = denied;
        emit Events.QuoteDeniedSet(quote, denied);
    }

    function setQuoteCurated(address quote, bool curated) external onlyOwner {
        quoteCurated[quote] = curated;
        emit Events.QuoteCuratedSet(quote, curated);
    }

    function setCustomQuoteEnabled(bool enabled) external onlyOwner {
        customQuoteEnabled = enabled;
        emit Events.CustomQuoteEnabledSet(enabled);
    }

    /// @notice Launch fees (if ever non-zero) to the owner.
    function withdrawLaunchFees(address payable to) external onlyOwner {
        if (to == address(0)) revert Errors.ZeroAddress();
        (bool ok,) = to.call{ value: address(this).balance }("");
        if (!ok) revert Errors.BadParams();
    }
}
