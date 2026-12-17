// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";

import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IUnlockCallback } from "v4-core/interfaces/callback/IUnlockCallback.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { SqrtPriceMath } from "v4-core/libraries/SqrtPriceMath.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { BalanceDelta } from "v4-core/types/BalanceDelta.sol";
import { BeforeSwapDelta, BeforeSwapDeltaLibrary, toBeforeSwapDelta } from "v4-core/types/BeforeSwapDelta.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { ModifyLiquidityParams, SwapParams } from "v4-core/types/PoolOperation.sol";
import { IPositionManager } from "v4-periphery/src/interfaces/IPositionManager.sol";
import { Actions } from "v4-periphery/src/libraries/Actions.sol";
import { LiquidityAmounts } from "v4-periphery/src/libraries/LiquidityAmounts.sol";

/// @notice STAGE-2a PROOF ONLY (not production): the curve is ONE hook-owned concentrated position
///         [P_start, P_grad]. Proves on an Elysium fork that (1) third-party routers trade it natively,
///         (2) the afterSwap self-swap clamp keeps the price inside the curve, (3) graduation inside the
///         crossing swap works: remove curve position -> self-swap price to P_grad -> full-range LP NFT
///         minted to 0xdEaD via PositionManager.modifyLiquiditiesWithoutUnlock. Fees as ERC-6909 claims.
contract ProofCurveHook is IHooks, IUnlockCallback {
    using SafeERC20 for IERC20;
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    error NotPM();
    error NotLauncher();
    error ExactOutput();
    error CurvePhase();
    error UnknownPool();

    event Graduated(bytes32 indexed poolId, uint256 positionId, uint128 liquidity, uint256 tokenIn, uint256 quoteIn);
    event Clamped(bytes32 indexed poolId, uint160 fromSqrtP, uint160 toSqrtP);
    event LpMinted(bytes32 indexed poolId, uint160 sqrtPriceAtMint);

    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    bytes32 internal constant SALT = bytes32(uint256(0xC0)); // curve position salt
    uint256 internal constant FEE_BPS = 100; // 1 %
    bytes32 internal constant GRAD_SLOT = keccak256("cour.proof.graduating");

    IPoolManager public immutable pm;
    IPositionManager public immutable posm;
    address public immutable launcher;
    address public immutable feeSink; // stands in for the fee vault (receives 6909 claims)
    bool public crossInBeforeSwap = true; // proof switch: false = force the afterSwap graduation path

    struct Pool {
        address token;
        address quote;
        bool tokenIsZero;
        bool graduated;
        int24 tickLower; // curve position range
        int24 tickUpper;
        uint160 sqrtStart;
        uint160 sqrtGrad;
        uint128 L;
        uint256 reserve; // tokens kept (ERC-20, in the hook) for the graduation LP
        uint256 positionId;
    }

    mapping(PoolId => Pool) public pools;

    constructor(IPoolManager pm_, IPositionManager posm_, address launcher_, address feeSink_) {
        pm = pm_;
        posm = posm_;
        launcher = launcher_;
        feeSink = feeSink_;
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_DONATE_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        require(uint160(address(this)) & Hooks.ALL_HOOK_MASK == flags, "flags");
    }

    modifier onlyPM() {
        if (msg.sender != address(pm)) revert NotPM();
        _;
    }

    // ------------------------------------------------------------------ launch (factory role)

    /// @param tickStart tick of the start price; tickGrad tick of the graduation price (pool orientation)
    function launch(PoolKey calldata key, address token, int24 tickStart, int24 tickGrad, uint256 curveTokens)
        external
    {
        if (msg.sender != launcher) revert NotLauncher();
        PoolId id = key.toId();
        Pool storage s = pools[id];
        s.token = token;
        s.tokenIsZero = Currency.unwrap(key.currency0) == token;
        s.quote = Currency.unwrap(s.tokenIsZero ? key.currency1 : key.currency0);
        s.sqrtStart = TickMath.getSqrtPriceAtTick(tickStart);
        s.sqrtGrad = TickMath.getSqrtPriceAtTick(tickGrad);
        (s.tickLower, s.tickUpper) = tickStart < tickGrad ? (tickStart, tickGrad) : (tickGrad, tickStart);
        uint160 a = TickMath.getSqrtPriceAtTick(s.tickLower);
        uint160 b = TickMath.getSqrtPriceAtTick(s.tickUpper);
        // token0: the position is all currency0 at its lower bound; token1: all currency1 at its upper bound
        s.L = s.tokenIsZero
            ? LiquidityAmounts.getLiquidityForAmount0(a, b, curveTokens)
            : LiquidityAmounts.getLiquidityForAmount1(a, b, curveTokens);
        pm.initialize(key, s.sqrtStart);
        pm.unlock(abi.encode(key));
        s.reserve = IERC20(token).balanceOf(address(this)); // everything not in the curve position
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(pm)) revert NotPM();
        PoolKey memory key = abi.decode(data, (PoolKey));
        Pool storage s = pools[key.toId()];
        (BalanceDelta d,) = pm.modifyLiquidity(
            key, ModifyLiquidityParams(s.tickLower, s.tickUpper, int256(uint256(s.L)), SALT), ""
        );
        _settle(key.currency0, d.amount0());
        _settle(key.currency1, d.amount1());
        return "";
    }

    // ------------------------------------------------------------------ hooks

    function beforeInitialize(address sender, PoolKey calldata, uint160) external view onlyPM returns (bytes4) {
        if (sender != address(this) && sender != launcher) revert NotLauncher();
        return IHooks.beforeInitialize.selector;
    }

    function beforeAddLiquidity(address, PoolKey calldata key, ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        onlyPM
        returns (bytes4)
    {
        Pool storage s = pools[key.toId()];
        if (!s.graduated && !_graduating()) revert CurvePhase();
        return IHooks.beforeAddLiquidity.selector;
    }

    function beforeDonate(address, PoolKey calldata key, uint256, uint256, bytes calldata)
        external
        view
        onlyPM
        returns (bytes4)
    {
        if (!pools[key.toId()].graduated) revert CurvePhase();
        return IHooks.beforeDonate.selector;
    }

    function beforeSwap(address, PoolKey calldata key, SwapParams calldata p, bytes calldata)
        external
        onlyPM
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        Pool storage s = pools[key.toId()];
        if (s.token == address(0)) revert UnknownPool();
        if (p.amountSpecified >= 0) revert ExactOutput();
        bool isBuy = p.zeroForOne != s.tokenIsZero; // input = quote
        if (!isBuy) return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);

        uint256 gross = uint256(-p.amountSpecified);
        uint256 fee = FixedPointMathLib.mulDivUp(gross, FEE_BPS, 10_000);
        if (fee > 0) pm.mint(feeSink, uint256(uint160(s.quote)), fee);
        if (!s.graduated) {
            uint256 needed = _quoteToGrad(key.toId(), s);
            bool limitAllows = s.tokenIsZero ? p.sqrtPriceLimitX96 >= s.sqrtGrad : p.sqrtPriceLimitX96 <= s.sqrtGrad;
            if (crossInBeforeSwap && gross - fee >= needed && limitAllows) {
                // CROSSING BUY, FULL FILL: the hook fills the curve itself up to exactly P_grad (self-swap,
                // own callbacks skipped), graduates, hands the curve tokens to the trader through the
                // unspecified delta, and leaves the rest of the input to swap against the new full-range LP.
                (uint256 qIn, uint256 tOut) = needed == 0 ? (0, 0) : _selfFill(key, s, needed);
                _graduate(key, s);
                return (
                    IHooks.beforeSwap.selector,
                    toBeforeSwapDelta(int128(int256(qIn + fee)), -int128(int256(tOut))),
                    0
                );
            }
        }
        if (fee == 0) return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(int128(int256(fee)), 0), 0);
    }

    /// @dev hook buys the rest of the curve for itself: pays `qIn` quote, receives `tOut` tokens (as deltas)
    function _selfFill(PoolKey calldata key, Pool storage s, uint256 needed)
        internal
        returns (uint256 qIn, uint256 tOut)
    {
        BalanceDelta d = pm.swap(
            key,
            SwapParams({ zeroForOne: !s.tokenIsZero, amountSpecified: -int256(needed), sqrtPriceLimitX96: s.sqrtGrad }),
            ""
        );
        (int128 dq, int128 dt) = s.tokenIsZero ? (d.amount1(), d.amount0()) : (d.amount0(), d.amount1());
        qIn = uint256(uint128(-dq));
        tOut = uint256(uint128(dt));
    }

    function afterSwap(address, PoolKey calldata key, SwapParams calldata p, BalanceDelta delta, bytes calldata)
        external
        onlyPM
        returns (bytes4, int128 hookDelta)
    {
        PoolId id = key.toId();
        Pool storage s = pools[id];
        bool isBuy = p.zeroForOne != s.tokenIsZero;
        if (!isBuy) {
            int128 q = s.tokenIsZero ? delta.amount1() : delta.amount0();
            if (q > 0) {
                uint256 fee = FixedPointMathLib.mulDivUp(uint256(uint128(q)), FEE_BPS, 10_000);
                pm.mint(feeSink, uint256(uint160(s.quote)), fee);
                hookDelta = int128(int256(fee));
            }
        }
        if (!s.graduated) {
            (uint160 sqrtP,,,) = pm.getSlot0(id);
            if (s.tokenIsZero ? sqrtP >= s.sqrtGrad : sqrtP <= s.sqrtGrad) {
                _graduate(key, s);
            } else if (s.tokenIsZero ? sqrtP < s.sqrtStart : sqrtP > s.sqrtStart) {
                _moveTo(key, sqrtP, s.sqrtStart);
                emit Clamped(PoolId.unwrap(id), sqrtP, s.sqrtStart);
            }
        }
        return (IHooks.afterSwap.selector, hookDelta);
    }

    // ------------------------------------------------------------------ graduation

    function _graduate(PoolKey calldata key, Pool storage s) internal {
        _setGraduating(true);
        // 1. pull the curve position (now all quote + rounding dust)
        (BalanceDelta d,) = pm.modifyLiquidity(
            key, ModifyLiquidityParams(s.tickLower, s.tickUpper, -int256(uint256(s.L)), SALT), ""
        );
        // 2. zero liquidity everywhere -> put the price exactly on P_grad (no value moves)
        (uint160 sqrtP,,,) = pm.getSlot0(key.toId());
        if (sqrtP != s.sqrtGrad) _moveTo(key, sqrtP, s.sqrtGrad);
        // 3. convert the credit to ERC-20 held by the hook
        if (d.amount0() > 0) pm.take(key.currency0, address(this), uint256(uint128(d.amount0())));
        if (d.amount1() > 0) pm.take(key.currency1, address(this), uint256(uint128(d.amount1())));
        // 4. full-range LP NFT to DEAD, paid by the hook through Permit2
        uint256 tokenAmt = IERC20(s.token).balanceOf(address(this));
        uint256 quoteAmt = IERC20(s.quote).balanceOf(address(this));
        (uint256 a0, uint256 a1) = s.tokenIsZero ? (tokenAmt, quoteAmt) : (quoteAmt, tokenAmt);
        int24 lo = (TickMath.MIN_TICK / key.tickSpacing) * key.tickSpacing;
        int24 hi = (TickMath.MAX_TICK / key.tickSpacing) * key.tickSpacing;
        uint128 liq = LiquidityAmounts.getLiquidityForAmounts(
            s.sqrtGrad, TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1
        );
        _permit2Approve(Currency.unwrap(key.currency0), a0);
        _permit2Approve(Currency.unwrap(key.currency1), a1);
        bytes memory actions = abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR));
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(key, lo, hi, uint256(liq), uint128(a0), uint128(a1), DEAD, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1);
        uint256 positionId = posm.nextTokenId();
        (uint160 sqrtAtMint,,,) = pm.getSlot0(key.toId());
        emit LpMinted(PoolId.unwrap(key.toId()), sqrtAtMint);
        posm.modifyLiquiditiesWithoutUnlock(actions, params);
        _permit2Approve(Currency.unwrap(key.currency0), 0);
        _permit2Approve(Currency.unwrap(key.currency1), 0);
        s.graduated = true;
        s.positionId = positionId;
        s.reserve = 0;
        _setGraduating(false);
        emit Graduated(PoolId.unwrap(key.toId()), positionId, liq, s.tokenIsZero ? a0 : a1, s.tokenIsZero ? a1 : a0);
    }

    // ------------------------------------------------------------------ helpers

    /// @dev quote needed (rounded up, same as the swap step) to move the curve from spot to P_grad
    function _quoteToGrad(PoolId id, Pool storage s) internal view returns (uint256) {
        (uint160 sqrtP,,,) = pm.getSlot0(id);
        return s.tokenIsZero
            ? SqrtPriceMath.getAmount1Delta(sqrtP, s.sqrtGrad, s.L, true)
            : SqrtPriceMath.getAmount0Delta(s.sqrtGrad, sqrtP, s.L, true);
    }

    /// @dev self-swap through a zero-liquidity region: the hook's own swap skips its callbacks
    ///      (v4 noSelfCall) and moves the price to `target` without moving any value.
    function _moveTo(PoolKey calldata key, uint160 from, uint160 target) internal {
        pm.swap(key, SwapParams({ zeroForOne: target < from, amountSpecified: -1, sqrtPriceLimitX96: target }), "");
    }

    function _settle(Currency c, int128 amt) internal {
        if (amt >= 0) return;
        pm.sync(c);
        IERC20(Currency.unwrap(c)).safeTransfer(address(pm), uint256(uint128(-amt)));
        pm.settle();
    }

    function _permit2Approve(address t, uint256 amount) internal {
        IERC20(t).forceApprove(PERMIT2, amount);
        IAllowanceTransfer(PERMIT2).approve(t, address(posm), uint160(amount), uint48(block.timestamp + 1));
    }

    function _graduating() internal view returns (bool g) {
        bytes32 slot = GRAD_SLOT;
        assembly ("memory-safe") {
            g := tload(slot)
        }
    }

    function _setGraduating(bool g) internal {
        bytes32 slot = GRAD_SLOT;
        assembly ("memory-safe") {
            tstore(slot, g)
        }
    }

    function setCrossInBeforeSwap(bool v) external {
        if (msg.sender != launcher) revert NotLauncher();
        crossInBeforeSwap = v;
    }

    function progressTokens(PoolKey calldata key) external view returns (uint256 sold) {
        Pool storage s = pools[key.toId()];
        if (s.graduated) return type(uint256).max;
        (uint160 sqrtP,,,) = pm.getSlot0(key.toId());
        sold = s.tokenIsZero
            ? SqrtPriceMath.getAmount0Delta(s.sqrtStart, sqrtP, s.L, false)
            : SqrtPriceMath.getAmount1Delta(sqrtP, s.sqrtStart, s.L, false);
    }

    // ------------------------------------------------------------------ unused callbacks

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert NotPM();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert NotPM();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert NotPM();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert NotPM();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert NotPM();
    }
}
