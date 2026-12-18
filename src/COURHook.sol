// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";

import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IUnlockCallback } from "v4-core/interfaces/callback/IUnlockCallback.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { ProtocolFeeLibrary } from "v4-core/libraries/ProtocolFeeLibrary.sol";
import { SqrtPriceMath } from "v4-core/libraries/SqrtPriceMath.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { BalanceDelta } from "v4-core/types/BalanceDelta.sol";
import { BeforeSwapDelta, BeforeSwapDeltaLibrary, toBeforeSwapDelta } from "v4-core/types/BeforeSwapDelta.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { ModifyLiquidityParams, SwapParams } from "v4-core/types/PoolOperation.sol";
import { LiquidityAmounts } from "v4-periphery/src/libraries/LiquidityAmounts.sol";

import { ICOURFeeVault } from "./interfaces/ICOURFeeVault.sol";
import { ICOURHook } from "./interfaces/ICOURHook.sol";
import { Constants } from "./libraries/Constants.sol";
import { Errors } from "./libraries/Errors.sol";
import { Events } from "./libraries/Events.sol";
import { LaunchTax } from "./libraries/LaunchTax.sol";

/// @title COURHook
/// @notice Uniswap v4 hook of every COUR pool. Curve phase: the only liquidity is ONE hook-owned position
///         over [P_start, P_grad] (the bonding curve); the buy that reaches P_grad graduates the pool inside
///         `beforeSwap` (full fill): the hook fills the rest of the curve itself, removes the curve position,
///         adds a full-range LP position owned by the hook — locked forever: v4 positions can only be changed
///         by their owner and this contract has no code path that removes it — and the trader's remaining input
///         swaps on that LP in the same swap. (No ERC-20 leaves the PoolManager during graduation, so it works
///         with any quote asset even before the trader has paid.) Pool phase: plain v4 pool. Always: creator fee (1–10 %, quote asset) + anti-snipe tax,
///         paid as ERC-6909 claims to COURFeeVault; 5-minute TWAP for the buyback guard.
/// @dev No admin. Only COURFactory can launch pools (beforeInitialize always reverts; the hook initializes
///      its pools itself, which v4 does not route back to the hook). Exact-output swaps are rejected.
contract COURHook is IHooks, IUnlockCallback, ICOURHook {
    using SafeERC20 for IERC20;
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;
    using ProtocolFeeLibrary for uint24;

    enum Phase {
        NONE,
        CURVE,
        POOL
    }

    struct PoolState {
        address token;
        bool tokenIsZero;
        Phase phase;
        uint16 feeBps;
        uint64 launchedAt;
        int24 tickLower; // curve position range
        int24 tickUpper;
        uint160 sqrtStart;
        uint160 sqrtGrad;
        uint128 liquidity; // curve position liquidity (L = √k)
        uint256 curveTokens; // tokens deposited in the curve position
        uint256 reserve; // tokens kept by the hook for the graduation LP
        uint256 raise; // quote held by the curve position at P_grad (accounting)
        uint128 lpLiquidity; // locked full-range LP (owner = this hook, salt LP_SALT)
    }

    struct Obs {
        uint32 lastTs;
        int24 lastTick;
        int56 cum; // cumulative tick-seconds
        uint32 anchorTs;
        int56 anchorCum;
        uint32 prevAnchorTs;
        int56 prevAnchorCum;
    }

    bytes32 internal constant CURVE_SALT = bytes32(uint256(0xC0));
    /// @notice salt of the locked graduation LP position (owner = this hook); never removed
    bytes32 public constant LP_SALT = bytes32(uint256(0x1F));
    /// @dev upper bound of the per-step round-up drift between the one-step estimate and the swap (wei)
    uint256 internal constant GRAD_MARGIN = 64;
    // transient slots
    bytes32 internal constant LOCK_SLOT = keccak256("cour.hook.lock"); // pool id being seeded / graduated
    bytes32 internal constant T_FEE = keccak256("cour.hook.t.fee");
    bytes32 internal constant T_TAX = keccak256("cour.hook.t.tax");
    bytes32 internal constant T_QIN = keccak256("cour.hook.t.qin");
    bytes32 internal constant T_TOUT = keccak256("cour.hook.t.tout");

    IPoolManager public immutable poolManager;
    address public immutable factory;
    address public immutable feeVault;

    mapping(PoolId => PoolState) internal _pools;
    mapping(PoolId => Obs) internal _obs;
    mapping(address => PoolKey) internal _keyOf;

    constructor(IPoolManager poolManager_, address factory_, address feeVault_) {
        if (address(poolManager_) == address(0) || factory_ == address(0) || feeVault_ == address(0)) {
            revert Errors.ZeroAddress();
        }
        poolManager = poolManager_;
        factory = factory_;
        feeVault = feeVault_;
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_DONATE_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        if ((uint160(address(this)) & Hooks.ALL_HOOK_MASK) != flags) revert Errors.BadParams();
    }

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert Errors.OnlyPoolManager();
        _;
    }

    /// @notice Permissions (used by the deploy script to mine the CREATE2 salt).
    function getHookPermissions() public pure returns (Hooks.Permissions memory p) {
        p.beforeInitialize = true;
        p.beforeAddLiquidity = true;
        p.beforeSwap = true;
        p.afterSwap = true;
        p.beforeDonate = true;
        p.beforeSwapReturnDelta = true;
        p.afterSwapReturnDelta = true;
    }

    // =============================================================== launch

    /// @inheritdoc ICOURHook
    function launch(LaunchParams calldata p) external returns (uint256 raise) {
        if (msg.sender != factory) revert Errors.OnlyFactory();
        PoolKey calldata key = p.key;
        if (
            key.fee != Constants.POOL_LP_FEE || key.tickSpacing != Constants.POOL_TICK_SPACING
                || address(key.hooks) != address(this)
        ) revert Errors.BadParams();
        bool tokenIsZero = Currency.unwrap(key.currency0) == p.token;
        if (!tokenIsZero && Currency.unwrap(key.currency1) != p.token) revert Errors.BadParams();
        PoolId id = key.toId();
        PoolState storage s = _pools[id];
        if (s.phase != Phase.NONE) revert Errors.AlreadyInitialized();

        s.token = p.token;
        s.tokenIsZero = tokenIsZero;
        s.phase = Phase.CURVE;
        s.feeBps = p.feeBps;
        s.launchedAt = uint64(block.timestamp);
        (s.tickLower, s.tickUpper) = p.tickStart < p.tickGrad ? (p.tickStart, p.tickGrad) : (p.tickGrad, p.tickStart);
        s.sqrtStart = TickMath.getSqrtPriceAtTick(p.tickStart);
        s.sqrtGrad = TickMath.getSqrtPriceAtTick(p.tickGrad);
        uint160 a = TickMath.getSqrtPriceAtTick(s.tickLower);
        uint160 b = TickMath.getSqrtPriceAtTick(s.tickUpper);
        // token0: the position is all currency0 at its lower bound; token1: all currency1 at its upper bound
        uint128 L = tokenIsZero
            ? LiquidityAmounts.getLiquidityForAmount0(a, b, p.curveTokens)
            : LiquidityAmounts.getLiquidityForAmount1(a, b, p.curveTokens);
        if (L == 0) revert Errors.BadCurve();
        s.liquidity = L;
        raise = tokenIsZero ? SqrtPriceMath.getAmount1Delta(a, b, L, false) : SqrtPriceMath.getAmount0Delta(a, b, L, false);
        if (raise == 0) revert Errors.BadCurve();
        s.raise = raise;
        _keyOf[p.token] = key;

        poolManager.initialize(key, s.sqrtStart); // self-call: v4 skips this hook's beforeInitialize
        _setLock(PoolId.unwrap(id));
        poolManager.unlock(abi.encode(key));
        _setLock(bytes32(0));
        s.curveTokens = Constants.TOTAL_SUPPLY - IERC20(p.token).balanceOf(address(this));
        s.reserve = IERC20(p.token).balanceOf(address(this));

        Obs storage o = _obs[id];
        o.lastTs = uint32(block.timestamp);
        o.lastTick = TickMath.getTickAtSqrtPrice(s.sqrtStart);
        o.anchorTs = uint32(block.timestamp);
    }

    /// @dev seeds the curve position (only inside `launch`)
    function unlockCallback(bytes calldata data) external onlyPoolManager returns (bytes memory) {
        PoolKey memory key = abi.decode(data, (PoolKey));
        PoolId id = key.toId();
        if (_lock() != PoolId.unwrap(id)) revert Errors.Reentrancy();
        PoolState storage s = _pools[id];
        (BalanceDelta d,) = poolManager.modifyLiquidity(
            key, ModifyLiquidityParams(s.tickLower, s.tickUpper, int256(uint256(s.liquidity)), CURVE_SALT), ""
        );
        int128 owed = s.tokenIsZero ? d.amount0() : d.amount1();
        int128 other = s.tokenIsZero ? d.amount1() : d.amount0();
        if (owed >= 0 || other != 0) revert Errors.BadCurve();
        Currency tc = s.tokenIsZero ? key.currency0 : key.currency1;
        poolManager.sync(tc);
        IERC20(s.token).safeTransfer(address(poolManager), uint256(uint128(-owed)));
        poolManager.settle();
        return "";
    }

    // =============================================================== hooks

    /// @dev Pools carrying this hook are created only by `launch` (self-initialize is not routed here).
    function beforeInitialize(address, PoolKey calldata, uint160) external view onlyPoolManager returns (bytes4) {
        revert Errors.OnlyFactory();
    }

    /// @dev Third-party liquidity only after graduation (the hook's own adds are self-calls, not routed here).
    function beforeAddLiquidity(address, PoolKey calldata key, ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (_lock() != bytes32(0)) revert Errors.Reentrancy();
        if (_pools[key.toId()].phase != Phase.POOL) revert Errors.CurvePhase();
        return IHooks.beforeAddLiquidity.selector;
    }

    function beforeDonate(address, PoolKey calldata key, uint256, uint256, bytes calldata)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (_lock() != bytes32(0)) revert Errors.Reentrancy();
        if (_pools[key.toId()].phase != Phase.POOL) revert Errors.CurvePhase();
        return IHooks.beforeDonate.selector;
    }

    function beforeSwap(address sender, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (_lock() != bytes32(0)) revert Errors.Reentrancy();
        PoolId id = key.toId();
        PoolState storage s = _pools[id];
        if (s.phase == Phase.NONE) revert Errors.UnknownPool();
        if (params.amountSpecified >= 0) revert Errors.ExactOutputNotSupported();
        _updateObs(id);
        _tstore(T_FEE, 0);
        _tstore(T_TAX, 0);
        _tstore(T_QIN, 0);
        _tstore(T_TOUT, 0);

        if (params.zeroForOne == s.tokenIsZero) {
            // sell (input = token): fee comes out of the quote output in afterSwap
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        // ---- buy, exact input in quote. Only the extreme price limit (what the official Universal Router,
        // V4Quoter and every COUR path use): a binding limit would stop the swap early while fee and tax were
        // already charged on the whole input.
        if (params.sqrtPriceLimitX96 != (params.zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1)) {
            revert Errors.PriceLimitNotSupported();
        }
        uint256 gross = uint256(-params.amountSpecified);
        uint256 fee;
        uint256 tax;
        if (sender != feeVault) {
            // buyback swaps of the vault pay neither; the factory's initial buy pays the fee but no tax
            fee = FixedPointMathLib.mulDivUp(gross, s.feeBps, Constants.BPS);
            if (sender != factory) tax = LaunchTax.taxOn(gross, s.launchedAt, block.timestamp);
        }
        uint256 charge = fee + tax;
        if (charge != 0) {
            // first launch second: 99 % tax + fee ≥ 100 % → no buy possible (anti-snipe)
            if (charge >= gross) revert Errors.AntiSnipe();
            _collectBuy(s.token, _quote(key, s), fee, tax);
            _tstore(T_FEE, fee);
            _tstore(T_TAX, tax);
        }

        if (s.phase == Phase.CURVE) {
            uint256 net = gross - charge;
            bool limitOk = s.tokenIsZero
                ? params.sqrtPriceLimitX96 > s.sqrtGrad
                : params.sqrtPriceLimitX96 < s.sqrtGrad;
            // The PoolManager rounds every swap step up, so the exact cost to P_grad can exceed the one-step
            // estimate by a few wei. Near P_grad the hook fills the curve itself with the WHOLE net input, limit
            // P_grad: either P_grad is reached (graduate; the rest swaps on the new LP) or the input was a few
            // wei short (all of it filled on the curve, no graduation). Deltas net to zero either way.
            if (limitOk && net + GRAD_MARGIN >= _quoteToGrad(id, s)) {
                if (sender == factory) revert Errors.InitialBuyTooLarge();
                (uint256 qIn, uint256 tOut, bool reached) = _selfFill(key, s, net);
                if (reached) _graduate(key, id, s);
                _tstore(T_QIN, qIn);
                _tstore(T_TOUT, tOut);
                return (
                    IHooks.beforeSwap.selector,
                    toBeforeSwapDelta(int128(int256(qIn + charge)), -int128(int256(tOut))),
                    0
                );
            }
        }
        if (charge == 0) return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(int128(int256(charge)), 0), 0);
    }

    function afterSwap(address sender, PoolKey calldata key, SwapParams calldata params, BalanceDelta delta, bytes calldata)
        external
        onlyPoolManager
        returns (bytes4, int128 hookDelta)
    {
        if (_lock() != bytes32(0)) revert Errors.Reentrancy();
        PoolId id = key.toId();
        PoolState storage s = _pools[id];
        (int128 dq, int128 dt) = s.tokenIsZero ? (delta.amount1(), delta.amount0()) : (delta.amount0(), delta.amount1());
        (uint160 sqrtP,,,) = poolManager.getSlot0(id);

        if (params.zeroForOne == s.tokenIsZero) {
            // ---- sell
            uint256 out = dq > 0 ? uint256(uint128(dq)) : 0;
            uint256 fee;
            if (sender != feeVault && out != 0) {
                fee = FixedPointMathLib.mulDivUp(out, s.feeBps, Constants.BPS);
                _collect(s.token, _quote(key, s), fee);
                hookDelta = int128(int256(fee));
            }
            if (s.phase == Phase.CURVE && (s.tokenIsZero ? sqrtP < s.sqrtStart : sqrtP > s.sqrtStart)) {
                // nothing left to buy back on the curve: the price moved into the zero-liquidity region below
                // P_start for free. Put it back (zero liquidity → no value moves). Keeps the TWAP honest.
                _moveTo(key, sqrtP, s.sqrtStart);
                sqrtP = s.sqrtStart;
            }
            emit Events.Trade(s.token, sender, false, out - fee, dt < 0 ? uint256(uint128(-dt)) : 0, fee, 0, sqrtP);
        } else {
            // ---- buy
            if (s.phase == Phase.CURVE && (s.tokenIsZero ? sqrtP >= s.sqrtGrad : sqrtP <= s.sqrtGrad)) {
                // graduation has exactly one path (beforeSwap); reaching P_grad any other way is refused
                revert Errors.GraduationMismatch();
            }
            uint256 fee = _tload(T_FEE);
            uint256 tax = _tload(T_TAX);
            uint256 quoteIn = (dq < 0 ? uint256(uint128(-dq)) : 0) + _tload(T_QIN) + fee + tax;
            uint256 tokensOut = (dt > 0 ? uint256(uint128(dt)) : 0) + _tload(T_TOUT);
            emit Events.Trade(s.token, sender, true, quoteIn, tokensOut, fee, tax, sqrtP);
        }
        // TWAP: the interval that starts now is priced at the POST-swap tick (incl. clamp / graduation)
        (, int24 tickAfter,,) = poolManager.getSlot0(id);
        _obs[id].lastTick = tickAfter;
        return (IHooks.afterSwap.selector, hookDelta);
    }

    // =============================================================== graduation

    /// @dev the hook buys on its own curve with up to `amount` quote, limit exactly P_grad (own callbacks skipped)
    function _selfFill(PoolKey calldata key, PoolState storage s, uint256 amount)
        internal
        returns (uint256 qIn, uint256 tOut, bool reached)
    {
        if (amount != 0) {
            BalanceDelta d = poolManager.swap(
                key,
                SwapParams({
                    zeroForOne: !s.tokenIsZero, amountSpecified: -int256(amount), sqrtPriceLimitX96: s.sqrtGrad
                }),
                ""
            );
            (int128 dq, int128 dt) = s.tokenIsZero ? (d.amount1(), d.amount0()) : (d.amount0(), d.amount1());
            qIn = uint256(uint128(-dq));
            tOut = uint256(uint128(dt));
        }
        (uint160 sqrtP,,,) = poolManager.getSlot0(key.toId());
        reached = sqrtP == s.sqrtGrad;
    }

    function _graduate(PoolKey calldata key, PoolId id, PoolState storage s) internal {
        _setLock(PoolId.unwrap(id)); // blocks any re-entry (e.g. a quote token with transfer callbacks)
        Currency qc = s.tokenIsZero ? key.currency1 : key.currency0;
        Currency tc = s.tokenIsZero ? key.currency0 : key.currency1;

        // 1. pull the curve position: credit = the raise in quote (+ token rounding dust)
        (BalanceDelta d,) = poolManager.modifyLiquidity(
            key, ModifyLiquidityParams(s.tickLower, s.tickUpper, -int256(uint256(s.liquidity)), CURVE_SALT), ""
        );
        (int128 cq, int128 ct) = s.tokenIsZero ? (d.amount1(), d.amount0()) : (d.amount0(), d.amount1());
        uint256 quoteAmt = cq > 0 ? uint256(uint128(cq)) : 0;
        uint256 tokenCredit = ct > 0 ? uint256(uint128(ct)) : 0;
        uint256 tokenAmt = s.reserve + tokenCredit;

        // 2. full-range LP at exactly P_grad, owned by this hook (locked: no removal path exists)
        int24 lo = (TickMath.MIN_TICK / Constants.POOL_TICK_SPACING) * Constants.POOL_TICK_SPACING;
        int24 hi = (TickMath.MAX_TICK / Constants.POOL_TICK_SPACING) * Constants.POOL_TICK_SPACING;
        (uint256 a0, uint256 a1) = s.tokenIsZero ? (tokenAmt, quoteAmt) : (quoteAmt, tokenAmt);
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            s.sqrtGrad, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1
        );
        (BalanceDelta d2,) =
            poolManager.modifyLiquidity(key, ModifyLiquidityParams(lo, hi, int256(uint256(liq)), LP_SALT), "");
        (int128 uq, int128 ut) = s.tokenIsZero ? (d2.amount1(), d2.amount0()) : (d2.amount0(), d2.amount1());
        uint256 quoteUsed = uq < 0 ? uint256(uint128(-uq)) : 0;
        uint256 tokenUsed = ut < 0 ? uint256(uint128(-ut)) : 0;

        // 3. settle: quote nets inside the PoolManager (no ERC-20 moves); tokens come from the hook's reserve
        if (tokenUsed > tokenCredit) {
            poolManager.sync(tc);
            IERC20(s.token).safeTransfer(address(poolManager), tokenUsed - tokenCredit);
            poolManager.settle();
        } else if (tokenCredit > tokenUsed) {
            poolManager.take(tc, Constants.DEAD, tokenCredit - tokenUsed);
        }
        uint256 quoteDust = quoteAmt - quoteUsed;
        if (quoteDust != 0) {
            poolManager.mint(feeVault, qc.toId(), quoteDust); // rounding dust → platform
            ICOURFeeVault(feeVault).creditPlatform(Currency.unwrap(qc), quoteDust);
        }
        uint256 reserveLeft = s.reserve + tokenCredit - tokenUsed - (tokenCredit > tokenUsed ? tokenCredit - tokenUsed : 0);
        if (reserveLeft != 0) IERC20(s.token).safeTransfer(Constants.DEAD, reserveLeft); // token rounding dust

        s.phase = Phase.POOL;
        s.reserve = 0;
        s.lpLiquidity = liq;
        emit Events.Graduated(s.token, PoolId.unwrap(id), tokenUsed, quoteUsed, liq);
        _setLock(bytes32(0));
    }

    // =============================================================== helpers

    function _collect(address token, Currency qc, uint256 amount) internal {
        poolManager.mint(feeVault, qc.toId(), amount);
        ICOURFeeVault(feeVault).notify(token, amount);
    }

    /// @dev creator fee → 20/80 split (notify); anti-snipe tax → 100 % platform treasury (owner decision D-B)
    function _collectBuy(address token, Currency qc, uint256 fee, uint256 tax) internal {
        poolManager.mint(feeVault, qc.toId(), fee + tax);
        if (fee != 0) ICOURFeeVault(feeVault).notify(token, fee);
        if (tax != 0) ICOURFeeVault(feeVault).creditPlatform(Currency.unwrap(qc), tax);
    }

    function _quote(PoolKey calldata key, PoolState storage s) internal view returns (Currency) {
        return s.tokenIsZero ? key.currency1 : key.currency0;
    }

    /// @dev quote input (incl. any v4 protocol fee, rounded up as the swap step) that moves the curve to P_grad
    function _quoteToGrad(PoolId id, PoolState storage s) internal view returns (uint256 needed) {
        (uint160 sqrtP,, uint24 protocolFee,) = poolManager.getSlot0(id);
        needed = s.tokenIsZero
            ? SqrtPriceMath.getAmount1Delta(sqrtP, s.sqrtGrad, s.liquidity, true)
            : SqrtPriceMath.getAmount0Delta(s.sqrtGrad, sqrtP, s.liquidity, true);
        uint24 pf = s.tokenIsZero ? protocolFee.getOneForZeroFee() : protocolFee.getZeroForOneFee();
        if (pf != 0 && needed != 0) needed += FixedPointMathLib.mulDivUp(needed, pf, 1_000_000 - pf);
    }

    /// @dev price move through a zero-liquidity region (no value moves; own callbacks skipped)
    function _moveTo(PoolKey calldata key, uint160 from, uint160 target) internal {
        poolManager.swap(
            key, SwapParams({ zeroForOne: target < from, amountSpecified: -1, sqrtPriceLimitX96: target }), ""
        );
    }

    function _lock() internal view returns (bytes32 v) {
        bytes32 slot = LOCK_SLOT;
        assembly ("memory-safe") {
            v := tload(slot)
        }
    }

    function _setLock(bytes32 v) internal {
        bytes32 slot = LOCK_SLOT;
        assembly ("memory-safe") {
            tstore(slot, v)
        }
    }

    function _tstore(bytes32 slot, uint256 v) internal {
        assembly ("memory-safe") {
            tstore(slot, v)
        }
    }

    function _tload(bytes32 slot) internal view returns (uint256 v) {
        assembly ("memory-safe") {
            v := tload(slot)
        }
    }

    // =============================================================== TWAP (5 min, as the audited v1 hook)

    function _updateObs(PoolId id) internal {
        Obs storage o = _obs[id];
        uint32 nowTs = uint32(block.timestamp);
        if (nowTs > o.lastTs) {
            o.cum += int56(o.lastTick) * int56(uint56(nowTs - o.lastTs));
            o.lastTs = nowTs;
            if (nowTs - o.anchorTs >= Constants.HOOK_TWAP_WINDOW) {
                o.prevAnchorTs = o.anchorTs;
                o.prevAnchorCum = o.anchorCum;
                o.anchorTs = nowTs;
                o.anchorCum = o.cum;
            }
        }
        (, int24 tick,,) = poolManager.getSlot0(id);
        o.lastTick = tick;
    }

    function _meanTick(PoolId id) internal view returns (int24) {
        Obs memory o = _obs[id];
        uint32 nowTs = uint32(block.timestamp);
        int56 cumNow = o.cum + int56(o.lastTick) * int56(uint56(nowTs > o.lastTs ? nowTs - o.lastTs : 0));
        uint32 refTs = o.prevAnchorTs != 0 ? o.prevAnchorTs : o.anchorTs;
        int56 refCum = o.prevAnchorTs != 0 ? o.prevAnchorCum : o.anchorCum;
        uint32 span = nowTs > refTs ? nowTs - refTs : 0;
        if (span == 0) return o.lastTick;
        int56 d = cumNow - refCum;
        int24 m = int24(d / int56(uint56(span)));
        if (d < 0 && d % int56(uint56(span)) != 0) m--;
        return m;
    }

    // =============================================================== views

    function poolKeyOf(address token) external view returns (PoolKey memory) {
        return _keyOf[token];
    }

    function poolState(address token) external view returns (PoolState memory) {
        return _pools[_keyOf[token].toId()];
    }

    /// @notice the locked graduation LP: owner = this hook, full range, salt LP_SALT (0 before graduation)
    function lpPosition(address token) external view returns (int24 tickLower, int24 tickUpper, bytes32 salt, uint128 liquidity) {
        tickLower = (TickMath.MIN_TICK / Constants.POOL_TICK_SPACING) * Constants.POOL_TICK_SPACING;
        tickUpper = (TickMath.MAX_TICK / Constants.POOL_TICK_SPACING) * Constants.POOL_TICK_SPACING;
        salt = LP_SALT;
        liquidity = _pools[_keyOf[token].toId()].lpLiquidity;
    }

    function graduated(address token) external view returns (bool) {
        return _pools[_keyOf[token].toId()].phase == Phase.POOL;
    }

    /// @notice curve progress in bps of the curve supply (10000 = graduated)
    function progressBps(address token) external view returns (uint256) {
        PoolId id = _keyOf[token].toId();
        PoolState storage s = _pools[id];
        if (s.phase == Phase.POOL) return Constants.BPS;
        if (s.phase == Phase.NONE || s.curveTokens == 0) return 0;
        (uint160 sqrtP,,,) = poolManager.getSlot0(id);
        uint256 sold = s.tokenIsZero
            ? SqrtPriceMath.getAmount0Delta(s.sqrtStart, sqrtP, s.liquidity, false)
            : SqrtPriceMath.getAmount1Delta(sqrtP, s.sqrtStart, s.liquidity, false);
        uint256 bps = (sold * Constants.BPS) / s.curveTokens;
        return bps > Constants.BPS ? Constants.BPS : bps;
    }

    /// @notice quote (incl. fee and current tax) a buyer must send to graduate the pool now; 0 after graduation
    function quoteToGraduate(address token) external view returns (uint256) {
        PoolId id = _keyOf[token].toId();
        PoolState storage s = _pools[id];
        if (s.phase != Phase.CURVE) return 0;
        uint256 net = _quoteToGrad(id, s);
        uint256 rate = s.feeBps + LaunchTax.taxBps(s.launchedAt, block.timestamp);
        if (rate >= Constants.BPS) return type(uint256).max;
        return FixedPointMathLib.mulDivUp(net + GRAD_MARGIN, Constants.BPS, Constants.BPS - rate) + 1;
    }

    /// @inheritdoc ICOURHook
    function poolQuoteReserve(address token) external view returns (uint256) {
        PoolId id = _keyOf[token].toId();
        PoolState storage s = _pools[id];
        if (s.phase == Phase.NONE) return 0;
        (uint160 sqrtP,,,) = poolManager.getSlot0(id);
        if (s.phase == Phase.CURVE) {
            return s.tokenIsZero
                ? SqrtPriceMath.getAmount1Delta(s.sqrtStart, sqrtP, s.liquidity, false)
                : SqrtPriceMath.getAmount0Delta(sqrtP, s.sqrtStart, s.liquidity, false);
        }
        uint128 L = s.lpLiquidity; // the locked full-range LP only (third-party narrow liquidity is ignored)
        if (L == 0) return 0;
        int24 lo = (TickMath.MIN_TICK / Constants.POOL_TICK_SPACING) * Constants.POOL_TICK_SPACING;
        int24 hi = (TickMath.MAX_TICK / Constants.POOL_TICK_SPACING) * Constants.POOL_TICK_SPACING;
        return s.tokenIsZero
            ? SqrtPriceMath.getAmount1Delta(TickMath.getSqrtPriceAtTick(lo), sqrtP, L, false)
            : SqrtPriceMath.getAmount0Delta(sqrtP, TickMath.getSqrtPriceAtTick(hi), L, false);
    }

    /// @inheritdoc ICOURHook
    function tickInfo(address token) external view returns (int24 spotTick, int24 meanTick) {
        PoolId id = _keyOf[token].toId();
        if (_pools[id].phase == Phase.NONE) revert Errors.UnknownPool();
        (, spotTick,,) = poolManager.getSlot0(id);
        meanTick = _meanTick(id);
    }

    /// @inheritdoc ICOURHook
    function twapWindowFull(address token) external view returns (bool) {
        Obs memory o = _obs[_keyOf[token].toId()];
        uint32 refTs = o.prevAnchorTs != 0 ? o.prevAnchorTs : o.anchorTs;
        if (refTs == 0) return false;
        return block.timestamp - refTs >= Constants.HOOK_TWAP_WINDOW;
    }

    // =============================================================== unused callbacks

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert Errors.OnlyPoolManager();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert Errors.OnlyPoolManager();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert Errors.OnlyPoolManager();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert Errors.OnlyPoolManager();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert Errors.OnlyPoolManager();
    }
}
