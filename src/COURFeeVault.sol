// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Ownable, Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { ReentrancyGuardTransient } from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";

import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IUnlockCallback } from "v4-core/interfaces/callback/IUnlockCallback.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { BalanceDelta } from "v4-core/types/BalanceDelta.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { SwapParams } from "v4-core/types/PoolOperation.sol";

import { ICOURFeeVault } from "./interfaces/ICOURFeeVault.sol";
import { ICOURHook } from "./interfaces/ICOURHook.sol";
import { Constants } from "./libraries/Constants.sol";
import { Errors } from "./libraries/Errors.sol";
import { Events } from "./libraries/Events.sol";
import { CreatorMode } from "./types/CreatorMode.sol";

/// @title COURFeeVault
/// @notice Holds every creator fee and anti-snipe tax (always in the token's quote asset) as ERC-6909 claims
///         in the Uniswap v4 PoolManager and routes it per the immutable split — 20 % platform, the remainder
///         by the token's mode: CREATOR (claimable by the fee recipient), HOLDERS (pro-rata dividend),
///         BUYBACK / BUYBACK_BURN (creator-triggered buyback on the token's own pool; tokens to the recipient
///         or 0x…dEaD). Owner can only set the treasury; never anyone's balance.
/// @dev A paused/blacklisting quote only blocks its own claims (payout = burn claims + take); accrual never
///      moves tokens. Buyback guards: min notional, ≤ 2 % of the pool's quote reserve, spot within 3 % of the
///      hook's 5-minute TWAP (window full), in both phases.
contract COURFeeVault is ICOURFeeVault, IUnlockCallback, Ownable2Step, ReentrancyGuardTransient {
    struct TokenData {
        address quote;
        address creator;
        address feeRecipient;
        address pendingRecipient;
        CreatorMode mode;
        bool registered;
        uint256 creatorOwed;
        uint256 buybackOwed;
        uint256 accPerShare; // scaled 1e36
        uint256 eligibleSupply;
        uint256 minBuyback; // 0.40 % of the graduation raise, quote units
        uint256 queued; // HOLDERS: creator side waiting for the next block
        uint64 queuedBlock; // block in which `queued` was collected
    }

    enum Action {
        PAY,
        BUYBACK
    }

    IPoolManager public immutable poolManager;
    address public immutable positionManager;

    address public factory;
    address public hook;
    address public treasury;

    mapping(address => TokenData) internal _td;
    mapping(address => uint256) public platformOwed; // quote => amount
    mapping(address => mapping(address => uint256)) internal _debt; // token => holder => balance·acc/1e36
    mapping(address => mapping(address => uint256)) internal _pending; // token => holder => quote owed

    constructor(address owner_, address treasury_, IPoolManager poolManager_, address positionManager_)
        Ownable(owner_)
    {
        if (treasury_ == address(0) || address(poolManager_) == address(0) || positionManager_ == address(0)) {
            revert Errors.ZeroAddress();
        }
        treasury = treasury_;
        poolManager = poolManager_;
        positionManager = positionManager_;
    }

    // =============================================================== wiring / admin

    /// @notice One-time wiring (factory and hook deploy after the vault).
    function wire(address factory_, address hook_) external onlyOwner {
        if (factory != address(0)) revert Errors.AlreadyInitialized();
        if (factory_ == address(0) || hook_ == address(0)) revert Errors.ZeroAddress();
        factory = factory_;
        hook = hook_;
    }

    function setTreasury(address t) external onlyOwner {
        if (t == address(0)) revert Errors.ZeroAddress();
        treasury = t;
        emit Events.TreasurySet(t);
    }

    // =============================================================== registration / accrual

    /// @inheritdoc ICOURFeeVault
    function registerToken(
        address token,
        address quote,
        address creator,
        CreatorMode mode,
        address feeRecipient_,
        uint256 minBuyback
    ) external {
        if (msg.sender != factory) revert Errors.OnlyFactory();
        TokenData storage t = _td[token];
        if (t.registered) revert Errors.AlreadyInitialized();
        t.registered = true;
        t.quote = quote;
        t.creator = creator;
        t.feeRecipient = feeRecipient_ == address(0) ? creator : feeRecipient_;
        t.mode = mode;
        t.minBuyback = minBuyback;
    }

    /// @inheritdoc ICOURFeeVault
    function notify(address token, uint256 amount) external {
        if (msg.sender != hook) revert Errors.OnlyHook();
        TokenData storage t = _td[token];
        if (!t.registered) revert Errors.UnknownPool(); // never leave orphan claims
        if (amount == 0) return;

        uint256 plat = (amount * Constants.PLATFORM_SHARE_BPS) / Constants.BPS; // floor(20 %)
        uint256 creatorSide = amount - plat; // remainder (≥ 80 %)
        platformOwed[t.quote] += plat;

        if (t.mode == CreatorMode.CREATOR) {
            t.creatorOwed += creatorSide;
        } else if (t.mode == CreatorMode.HOLDERS) {
            // One-block delay (owner decision D-A): this block's fees are shared in a LATER block among the
            // balances held then. Tokens borrowed from the PoolManager and returned inside one unlock, and the
            // tokens a seller is selling right now, are gone by then — neither can earn from this fee.
            _fold(t);
            t.queued += creatorSide;
            t.queuedBlock = uint64(block.number);
        } else {
            t.buybackOwed += creatorSide;
        }
        emit Events.FeeTaken(token, amount, creatorSide, plat);
    }

    /// @inheritdoc ICOURFeeVault
    function creditPlatform(address quote, uint256 amount) external {
        if (msg.sender != hook) revert Errors.OnlyHook();
        platformOwed[quote] += amount;
    }

    // =============================================================== holder accounting (HOLDERS mode)

    /// @inheritdoc ICOURFeeVault
    function beforeBalanceChange(address from, address to, uint256 amount) external {
        address token = msg.sender; // the token reports about itself
        TokenData storage t = _td[token];
        if (!t.registered || t.mode != CreatorMode.HOLDERS) return;
        if (from == to) return; // self-transfer nets zero (audited v1 fix: no double settle)
        // insufficient balance: let the token revert with the standard ERC20InsufficientBalance error
        if (from != address(0) && IERC20(token).balanceOf(from) < amount) return;

        _fold(t); // fees of earlier blocks go to the balances held BEFORE this transfer
        uint256 acc = t.accPerShare;
        bool fe = _eligible(from);
        bool te = _eligible(to);
        if (fe) _settleToNewBalance(token, from, IERC20(token).balanceOf(from) - amount, acc);
        if (te) _settleToNewBalance(token, to, IERC20(token).balanceOf(to) + amount, acc);
        if (fe && !te) t.eligibleSupply -= amount;
        else if (!fe && te) t.eligibleSupply += amount;
    }

    /// @dev distribute the queue of an EARLIER block over the eligible supply of now (before any balance moves)
    function _fold(TokenData storage t) internal {
        uint256 q = t.queued;
        if (q == 0 || block.number <= t.queuedBlock) return;
        t.queued = 0;
        if (t.eligibleSupply > 0) t.accPerShare += FixedPointMathLib.fullMulDiv(q, Constants.ACC_PRECISION, t.eligibleSupply);
        else t.creatorOwed += q; // nobody eligible → creator bucket (unchanged rule)
    }

    /// @dev 512-bit products (a tiny eligible supply can make accPerShare huge: no overflow DoS on transfers).
    ///      Entitlements round DOWN, debts round UP: holders can never claim more than was distributed.
    function _settleToNewBalance(address token, address holder, uint256 newBal, uint256 acc) internal {
        uint256 accumulated = FixedPointMathLib.fullMulDiv(IERC20(token).balanceOf(holder), acc, Constants.ACC_PRECISION);
        uint256 d = _debt[token][holder];
        if (accumulated > d) _pending[token][holder] += accumulated - d;
        _debt[token][holder] = FixedPointMathLib.fullMulDivUp(newBal, acc, Constants.ACC_PRECISION);
    }

    function _accrue(address token, address holder) internal {
        uint256 acc = _td[token].accPerShare;
        uint256 bal = IERC20(token).balanceOf(holder);
        uint256 accumulated = FixedPointMathLib.fullMulDiv(bal, acc, Constants.ACC_PRECISION);
        uint256 d = _debt[token][holder];
        if (accumulated > d) _pending[token][holder] += accumulated - d;
        _debt[token][holder] = FixedPointMathLib.fullMulDivUp(bal, acc, Constants.ACC_PRECISION);
    }

    /// @dev unsold supply (hook / PoolManager), the locked LP and protocol contracts never earn dividends
    function _eligible(address a) internal view returns (bool) {
        return a != address(0) && a != Constants.DEAD && a != address(this) && a != hook && a != address(poolManager)
            && a != positionManager;
    }

    // =============================================================== claims

    function claim(address token) external nonReentrant returns (uint256 amount) {
        TokenData storage t = _td[token];
        if (msg.sender != t.feeRecipient) revert Errors.OnlyRecipient();
        if (t.mode == CreatorMode.HOLDERS) _fold(t);
        amount = t.creatorOwed;
        if (amount == 0) return 0;
        t.creatorOwed = 0;
        _payout(t.quote, msg.sender, amount);
        emit Events.FeeClaimed(token, msg.sender, amount);
    }

    function claimHolder(address token) external nonReentrant returns (uint256 amount) {
        TokenData storage t = _td[token];
        if (t.mode != CreatorMode.HOLDERS) revert Errors.WrongMode();
        if (!_eligible(msg.sender)) return 0; // excluded addresses never earn (defence in depth)
        _fold(t);
        _accrue(token, msg.sender);
        amount = _pending[token][msg.sender];
        if (amount == 0) return 0;
        _pending[token][msg.sender] = 0;
        _payout(t.quote, msg.sender, amount);
        emit Events.HolderClaimed(token, msg.sender, amount);
    }

    function claimPlatform(address quote) external nonReentrant returns (uint256 amount) {
        amount = platformOwed[quote];
        if (amount == 0) return 0;
        platformOwed[quote] = 0;
        _payout(quote, treasury, amount);
        emit Events.PlatformClaimed(quote, treasury, amount);
    }

    function _payout(address quote, address to, uint256 amount) internal {
        poolManager.unlock(abi.encode(Action.PAY, abi.encode(quote, to, amount)));
    }

    // =============================================================== fee recipient (two-step)

    function setFeeRecipient(address token, address newRecipient) external {
        TokenData storage t = _td[token];
        if (msg.sender != t.feeRecipient) revert Errors.OnlyRecipient();
        if (newRecipient == address(0)) revert Errors.ZeroAddress();
        t.pendingRecipient = newRecipient;
    }

    function acceptFeeRecipient(address token) external {
        TokenData storage t = _td[token];
        if (msg.sender != t.pendingRecipient) revert Errors.OnlyRecipient();
        address old = t.feeRecipient;
        t.feeRecipient = msg.sender;
        t.pendingRecipient = address(0);
        emit Events.FeeRecipientChanged(token, old, msg.sender);
    }

    // =============================================================== buyback

    /// @notice Creator-triggered buyback (BUYBACK / BUYBACK_BURN) on the token's own pool, curve or pool phase.
    function executeBuyback(address token, uint256 maxQuoteIn, uint256 minTokensOut)
        external
        nonReentrant
        returns (uint256 quoteIn, uint256 tokensOut)
    {
        TokenData storage t = _td[token];
        if (t.mode != CreatorMode.BUYBACK && t.mode != CreatorMode.BUYBACK_BURN) revert Errors.WrongMode();
        if (msg.sender != t.feeRecipient) revert Errors.OnlyRecipient();

        uint256 owed = t.buybackOwed;
        quoteIn = maxQuoteIn < owed ? maxQuoteIn : owed;
        uint256 reserve = ICOURHook(hook).poolQuoteReserve(token);
        uint256 cap = (reserve * Constants.BUYBACK_MAX_POOL_BPS) / Constants.BPS;
        // the minimum never exceeds the cap (a thin curve or a deep price drop must not lock the budget)
        uint256 floor_ = t.minBuyback < cap ? t.minBuyback : cap;
        if (quoteIn == 0 || quoteIn < floor_) revert Errors.BuybackTooSmall();
        if (reserve == 0 || quoteIn > cap) revert Errors.BuybackTooLarge();
        if (!ICOURHook(hook).twapWindowFull(token)) revert Errors.TwapWindowNotReady();
        // 3 % band in ticks: exact for every quote decimals (floored ×1e18 prices were not)
        (int24 spotTick, int24 meanTick) = ICOURHook(hook).tickInfo(token);
        int24 dev = spotTick > meanTick ? spotTick - meanTick : meanTick - spotTick;
        if (dev > Constants.BUYBACK_MAX_DEVIATION_TICKS) revert Errors.PriceDeviation();

        bool burned = t.mode == CreatorMode.BUYBACK_BURN;
        address recipient = burned ? Constants.DEAD : t.feeRecipient;
        bytes memory ret = poolManager.unlock(abi.encode(Action.BUYBACK, abi.encode(token, quoteIn, recipient)));
        uint256 used;
        (used, tokensOut) = abi.decode(ret, (uint256, uint256));
        if (tokensOut < minTokensOut) revert Errors.Slippage();
        t.buybackOwed = owed - used;
        quoteIn = used;
        emit Events.BuybackExecuted(token, used, tokensOut, burned);
    }

    // =============================================================== PoolManager callback

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert Errors.OnlyPoolManager();
        (Action action, bytes memory payload) = abi.decode(data, (Action, bytes));
        if (action == Action.PAY) {
            (address quote, address to, uint256 amount) = abi.decode(payload, (address, address, uint256));
            Currency c = Currency.wrap(quote);
            poolManager.burn(address(this), c.toId(), amount);
            poolManager.take(c, to, amount);
            return "";
        }
        (address token, uint256 quoteIn, address recipient) = abi.decode(payload, (address, uint256, address));
        PoolKey memory key = ICOURHook(hook).poolKeyOf(token);
        bool tokenIsZero = Currency.unwrap(key.currency0) == token;
        BalanceDelta d = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: !tokenIsZero,
                amountSpecified: -int256(quoteIn),
                sqrtPriceLimitX96: tokenIsZero ? TickMath.MAX_SQRT_PRICE - 1 : TickMath.MIN_SQRT_PRICE + 1
            }),
            ""
        );
        (int128 dq, int128 dt) = tokenIsZero ? (d.amount1(), d.amount0()) : (d.amount0(), d.amount1());
        uint256 used = uint256(uint128(-dq));
        uint256 out = uint256(uint128(dt));
        Currency qc = tokenIsZero ? key.currency1 : key.currency0;
        poolManager.burn(address(this), qc.toId(), used); // pay with the vault's own claims
        poolManager.take(tokenIsZero ? key.currency0 : key.currency1, recipient, out);
        return abi.encode(used, out);
    }

    // =============================================================== views

    function tokenData(address token) external view returns (TokenData memory) {
        return _td[token];
    }

    function pendingHolder(address token, address holder) external view returns (uint256) {
        TokenData storage t = _td[token];
        if (t.mode != CreatorMode.HOLDERS || !_eligible(holder)) return 0;
        uint256 acc = t.accPerShare;
        if (t.queued != 0 && block.number > t.queuedBlock && t.eligibleSupply > 0) {
            acc += FixedPointMathLib.fullMulDiv(t.queued, Constants.ACC_PRECISION, t.eligibleSupply);
        }
        uint256 accumulated = FixedPointMathLib.fullMulDiv(IERC20(token).balanceOf(holder), acc, Constants.ACC_PRECISION);
        uint256 d = _debt[token][holder];
        return _pending[token][holder] + (accumulated > d ? accumulated - d : 0);
    }
}
