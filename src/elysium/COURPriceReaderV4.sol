// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { ICOURPriceReader } from "../interfaces/ICOURPriceReader.sol";
import { IStockToken8056 } from "../interfaces/IStockToken8056.sol";
import { IUniswapV3PoolMinimal } from "../interfaces/IUniswapV3PoolMinimal.sol";
import { Constants } from "../libraries/Constants.sol";
import { V3Oracle } from "../libraries/V3Oracle.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";
import { Ownable, Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { IERC20Metadata } from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { PoolId } from "v4-core/types/PoolId.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";

/// @notice Pluggable USD price source (e.g. an adapter over Elysium's HyperCore read precompile once
///         it is live). Returns USD per WHOLE asset ×1e18 and the source's own update timestamp.
interface ICOURPriceSource {
    function priceUsdX18(address asset) external view returns (uint256 priceX18, uint256 updatedAt);
}

/// @title COURPriceReaderV4 (Elysium)
/// @notice Drop-in `ICOURPriceReader` for a chain where pair assets trade on Uniswap **v4** (no
///         built-in TWAP) and no oracle exists (Elysium 99901, ArbOS 61). Same interface as the audited
///         COURPriceReader, so the frozen Factory / FeeVault use it unchanged. docs/PRICE_READER_V4.md.
///
///         Sources per asset:
///         - V4 (recorded TWAP): keepers call `record(asset)` at most once per `minInterval`. Each call
///           samples the pool's spot tick and in-range liquidity, CLAMPS the tick to ±`maxJumpTicks`
///           per elapsed interval from the previous sample, and accumulates tick·seconds in a ring
///           buffer. Price = time-weighted mean of the stored ticks over `window`; quote legs chain
///           ASSET → (USD stable | native HYPE → WHYPE route → USD stable).
///         - EXTERNAL: an `ICOURPriceSource` (e.g. a HyperCore adapter later). The v4 pool keeps being
///           recorded: the source must agree with the recorded TWAP and depth still comes from it.
///
///         Guards — fail CLOSED (a launch reverts; a wrong price is never returned):
///         - stale newest sample (`maxStale`) → PriceStale; history shorter than `window` → TwapNotReady
///         - span: stored ticks inside the window disagree by more than 2×maxDev → PriceDeviation
///         - newest stored tick vs mean > maxDev → PriceDeviation
///         - live spot vs mean > 2×maxDev → PriceDeviation (revert-only: the live spot never sets the
///           price, it only stops launches while the TWAP lags a fast market)
///         - depth (`refLiquidityUsd`) = smallest RECORDED in-range liquidity over the window, valued at
///           the TWAP; the Factory refuses launches below `minRefLiqUsd`
///         - per-asset `frozen` switch; recording by keepers/owner only.
///         Residual (documented): an actor who controls tx ordering around every keeper tx can bias
///         samples; the off-chain keeper anchors each sample to Hyperliquid prices before recording.
contract COURPriceReaderV4 is ICOURPriceReader, Ownable2Step {
    using StateLibrary for IPoolManager;

    // ------------------------------------------------------------------ errors
    error ZeroAddress();
    error NotConfigured();
    error NotAuthorized();
    error BadParams();
    error TooSoon();
    error PriceStale();
    error PriceDeviation();
    error TwapNotReady();
    error Frozen();
    error RouteTooDeep();

    // ------------------------------------------------------------------ events
    event V4RouteSet(address indexed asset, bytes32 indexed poolId, address quote, bool assetIsCurrency0);
    event GuardsSet(address indexed asset, uint32 window, uint32 minInterval, uint32 maxStale, uint16 maxDevBps, uint24 maxJumpTicks);
    event Recorded(address indexed asset, int24 spotTick, int24 storedTick, uint32 timestamp);
    event FrozenSet(address indexed asset, bool frozen);
    event KeeperSet(address indexed keeper, bool allowed);
    event ExternalSourceSet(address indexed asset, address source);

    enum Src {
        NONE,
        V4,
        EXTERNAL // price from an ICOURPriceSource; the asset's v4 pool stays recorded (cross-check + depth)
    }

    struct Route {
        Src src;
        bool assetIs0; // asset is currency0 of the v4 pool (derived from the PoolKey)
        bool frozen;
        address quote; // the pool's other currency: USD stable, or address(0) = native HYPE
        address source; // EXTERNAL source
        bytes32 poolId;
    }

    struct Guards {
        uint32 window; // TWAP window, seconds
        uint32 minInterval; // min seconds between two samples
        uint32 maxStale; // max age of the newest sample (≤ window)
        uint16 maxDevBps; // deviation unit (see guards above)
        uint24 maxJumpTicks; // max tick move stored per elapsed minInterval (1 tick ≈ 0.01%)
    }

    struct Obs {
        uint32 ts;
        int24 tick; // stored (clamped) tick held from ts until the next sample
        int56 cum; // tick·seconds accumulated up to ts
        uint128 liq; // in-range liquidity of the pool at the sample
    }

    uint16 public constant BUF = 96;

    IPoolManager public immutable poolManager;
    address public immutable usd; // USD stable (USDC on Elysium) — $1 per whole unit
    address public immutable wrappedNative; // WHYPE; native (address(0)) legs are valued through its route
    uint8 public immutable usdDecimals;

    /// @notice Factory — may call `setRefPool` (interface parity only; routes are owner-set here).
    address public authorizedSetter;
    mapping(address => bool) public isKeeper;

    mapping(address => Route) public routeOf;
    mapping(address => Guards) public guardsOf;
    mapping(address => Obs[BUF]) internal _obs;
    mapping(address => uint16) public obsHead;
    mapping(address => uint16) public obsCount;

    constructor(address owner_, IPoolManager poolManager_, address usd_, address wrappedNative_) Ownable(owner_) {
        if (address(poolManager_) == address(0) || usd_ == address(0) || wrappedNative_ == address(0)) {
            revert ZeroAddress();
        }
        poolManager = poolManager_;
        usd = usd_;
        wrappedNative = wrappedNative_;
        usdDecimals = IERC20Metadata(usd_).decimals();
    }

    // =================================================================== admin

    function setAuthorizedSetter(address s) external onlyOwner {
        authorizedSetter = s;
    }

    function setKeeper(address k, bool allowed) external onlyOwner {
        if (k == address(0)) revert ZeroAddress();
        isKeeper[k] = allowed;
        emit KeeperSet(k, allowed);
    }

    function setFrozen(address asset, bool f) external onlyOwner {
        routeOf[asset].frozen = f;
        emit FrozenSet(asset, f);
    }

    /// @notice Recorded v4 route from the pool's full key: the reader computes the id and checks that
    ///         the pool holds `asset` (WHYPE may be held as native HYPE = address(0)) and `quote`;
    ///         the orientation is derived, never passed. Resets the sample history.
    function setV4Route(address asset, PoolKey calldata key, address quote, Guards calldata g) external onlyOwner {
        if (asset == address(0)) revert ZeroAddress();
        _checkGuards(g);
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        bool a0 = c0 == asset || (asset == wrappedNative && c0 == address(0));
        bool a1 = c1 == asset || (asset == wrappedNative && c1 == address(0));
        bool assetIs0;
        if (a0 && c1 == quote) assetIs0 = true;
        else if (a1 && c0 == quote) assetIs0 = false;
        else revert BadParams();
        bytes32 poolId = keccak256(abi.encode(key));
        (uint160 sqrtP,,,) = poolManager.getSlot0(PoolId.wrap(poolId));
        if (sqrtP == 0) revert BadParams(); // pool must exist
        routeOf[asset] = Route(Src.V4, assetIs0, routeOf[asset].frozen, quote, address(0), poolId);
        guardsOf[asset] = g;
        _resetHistory(asset);
        _firstSample(asset, poolId);
        emit V4RouteSet(asset, poolId, quote, assetIs0);
        emit GuardsSet(asset, g.window, g.minInterval, g.maxStale, g.maxDevBps, g.maxJumpTicks);
    }

    /// @notice Price a configured v4 asset from an external source. The keeper KEEPS recording the
    ///         v4 pool: the source must agree with the recorded TWAP (maxDevBps), its age is bounded
    ///         by maxStale, and depth still comes from the recorded pool. Back to V4: setV4Route.
    function setExternalSource(address asset, address source) external onlyOwner {
        Route storage r = routeOf[asset];
        if (source == address(0)) revert ZeroAddress();
        if (r.src == Src.NONE) revert NotConfigured();
        r.src = Src.EXTERNAL;
        r.source = source;
        emit ExternalSourceSet(asset, source);
    }

    /// @notice New guards restart the history (old samples were taken under the old limits).
    function setGuards(address asset, Guards calldata g) external onlyOwner {
        if (routeOf[asset].src == Src.NONE) revert NotConfigured();
        _checkGuards(g);
        guardsOf[asset] = g;
        _resetHistory(asset);
        _firstSample(asset, routeOf[asset].poolId);
        emit GuardsSet(asset, g.window, g.minInterval, g.maxStale, g.maxDevBps, g.maxJumpTicks);
    }

    function _checkGuards(Guards calldata g) internal pure {
        if (
            g.window < 300 || g.minInterval < 15 || g.window / g.minInterval + 2 > BUF || g.maxStale < g.minInterval
                || g.maxStale > g.window || g.maxDevBps == 0 || g.maxDevBps > 5000 || g.maxJumpTicks == 0
                || g.maxJumpTicks > 20_000
        ) revert BadParams();
    }

    function _resetHistory(address asset) internal {
        obsCount[asset] = 0;
        obsHead[asset] = 0;
    }

    /// @dev the anchor of a new history is taken in the SAME owner tx as the reset, so no keeper
    ///      (or front-runner) ever sees an empty history to anchor
    function _firstSample(address asset, bytes32 poolId) internal {
        int24 spot = _spotTick(poolId);
        uint32 nowTs = uint32(block.timestamp);
        _obs[asset][0] = Obs(nowTs, spot, 0, poolManager.getLiquidity(PoolId.wrap(poolId)));
        obsCount[asset] = 1;
        emit Recorded(asset, spot, spot, nowTs);
    }

    /// @inheritdoc ICOURPriceReader
    /// @dev Interface parity with v1 (Factory.setStock forwards here when refPool ≠ 0). On Elysium the
    ///      Factory is called with setStock(asset, true, address(0), NONE), which never reaches this.
    function setRefPool(address, address, RefKind) external view {
        if (msg.sender != owner() && msg.sender != authorizedSetter) revert NotAuthorized();
        revert BadParams();
    }

    // ================================================================= recorder

    /// @notice One sample of the pool's spot tick (clamped) and in-range liquidity. Keepers/owner only.
    function record(address asset) public {
        if (!isKeeper[msg.sender] && msg.sender != owner()) revert NotAuthorized();
        Route memory r = routeOf[asset];
        if (r.src == Src.NONE) revert NotConfigured();
        Guards memory g = guardsOf[asset];
        int24 spot = _spotTick(r.poolId);
        uint128 liq = poolManager.getLiquidity(PoolId.wrap(r.poolId));
        uint32 nowTs = uint32(block.timestamp);
        uint16 n = obsCount[asset];
        if (n == 0) revert TwapNotReady(); // unreachable: setV4Route/setGuards take the first sample
        uint16 h = obsHead[asset];
        Obs memory last = _obs[asset][h];
        uint32 elapsed = nowTs - last.ts;
        if (elapsed < g.minInterval) revert TooSoon();
        // clamp: the stored tick may move at most maxJumpTicks per elapsed interval — after a keeper
        // gap the first sample can only be where an uninterrupted clamped history could have reached
        uint256 allow = uint256(g.maxJumpTicks) * (elapsed / g.minInterval);
        if (allow > uint256(int256(TickMath.MAX_TICK))) allow = uint256(int256(TickMath.MAX_TICK));
        int256 lo = int256(last.tick) - int256(allow);
        int256 hi = int256(last.tick) + int256(allow);
        int24 stored = int24(spot < lo ? lo : (spot > hi ? hi : int256(spot)));
        if (elapsed > g.window) {
            // gap longer than the window: start a new history from the clamped sample
            _obs[asset][0] = Obs(nowTs, stored, 0, liq);
            obsHead[asset] = 0;
            obsCount[asset] = 1;
            emit Recorded(asset, spot, stored, nowTs);
            return;
        }
        int56 cum = last.cum + int56(last.tick) * int56(uint56(elapsed));
        uint16 nh = (h + 1) % BUF;
        _obs[asset][nh] = Obs(nowTs, stored, cum, liq);
        obsHead[asset] = nh;
        if (n < BUF) obsCount[asset] = n + 1;
        emit Recorded(asset, spot, stored, nowTs);
    }

    /// @notice Batch helper for keepers: ONE tx per interval for all assets; skips the ones not due.
    function recordMany(address[] calldata assets) external {
        for (uint256 i; i < assets.length; ++i) {
            if (due(assets[i])) record(assets[i]);
        }
    }

    function due(address asset) public view returns (bool) {
        if (routeOf[asset].src == Src.NONE) return false;
        uint16 n = obsCount[asset];
        if (n == 0) return false;
        return block.timestamp >= _obs[asset][obsHead[asset]].ts + guardsOf[asset].minInterval;
    }

    function observation(address asset, uint16 i) external view returns (Obs memory) {
        return _obs[asset][i];
    }

    // ================================================================== pricing

    /// @inheritdoc ICOURPriceReader
    /// @return priceX18 USD per WHOLE asset ×1e18. source: 3 = v4 recorded TWAP, 4 = external source.
    function stockUsd(address asset) public view returns (uint256 priceX18, uint8 source) {
        priceX18 = _usdPerWholeX18(asset, 1);
        source = routeOf[asset].src == Src.V4 ? 3 : 4;
        if (priceX18 == 0) revert TwapNotReady();
    }

    /// @inheritdoc ICOURPriceReader
    /// @dev smallest RECORDED liquidity over the window at the TWAP price, both sides ≈ 2× the quote
    ///      reserve. 0 when the window is not usable or the quote cannot be priced (blocks launches).
    function refLiquidityUsd(address asset) external view returns (uint256) {
        Route memory r = routeOf[asset];
        if (r.src == Src.NONE) return 0;
        int24 m;
        uint128 l;
        try this.windowOf(asset) returns (int24 m_, uint128 l_) {
            (m, l) = (m_, l_);
        } catch {
            return 0;
        }
        if (l == 0) return 0;
        uint160 sqrtP = TickMath.getSqrtPriceAtTick(m);
        uint256 quoteReserve = r.assetIs0
            ? FixedPointMathLib.fullMulDiv(l, sqrtP, 1 << 96)
            : FixedPointMathLib.fullMulDiv(l, 1 << 96, sqrtP);
        if (quoteReserve == 0) return 0;
        try this.quoteUsdX18(r.quote, quoteReserve) returns (uint256 vX18) {
            return (vX18 * 2) / 1e18;
        } catch {
            return 0;
        }
    }

    /// @notice USD value ×1e18 of `amount` raw units of `quote` (external for try/catch in a view).
    function quoteUsdX18(address quote, uint256 amount) external view returns (uint256) {
        return _toUsdX18(quote, amount, 1);
    }

    /// @inheritdoc ICOURPriceReader
    function uiMultiplier(address stock) external view returns (uint256) {
        try IStockToken8056(stock).uiMultiplier() returns (uint256 m) {
            return m == 0 ? 1e18 : m;
        } catch {
            return 1e18;
        }
    }

    /// @inheritdoc ICOURPriceReader
    /// @dev interface parity; no v3 pool is used by this reader.
    function bumpCardinality(address pool, uint16 n) external {
        IUniswapV3PoolMinimal(pool).increaseObservationCardinalityNext(n);
    }

    /// @notice Recorded mean tick over the asset's window (reverts like stockUsd's guards).
    function twapTick(address asset) external view returns (int24 m) {
        (m,) = _window(asset);
    }

    /// @notice (mean tick, min recorded liquidity) over the window — external so views can try/catch.
    function windowOf(address asset) external view returns (int24 mean, uint128 minLiq) {
        return _window(asset);
    }

    // ================================================================= internal

    /// @dev USD ×1e18 of `amount` raw units of `token`, following quote legs (max 3 priced legs).
    function _toUsdX18(address token, uint256 amount, uint256 depth) internal view returns (uint256) {
        if (token == usd) return (amount * Constants.PRICE_PRECISION) / (10 ** uint256(usdDecimals));
        if (depth > 3) revert RouteTooDeep();
        if (token == address(0)) token = wrappedNative; // native HYPE legs are valued as WHYPE
        uint256 perWhole = _usdPerWholeX18(token, depth);
        return FixedPointMathLib.fullMulDiv(amount, perWhole, 10 ** uint256(IERC20Metadata(token).decimals()));
    }

    /// @dev quote units for `amount` asset units at tick `t`, oriented by the pool key (not address
    ///      sorting: native HYPE is address(0) in the pool while the route may name WHYPE).
    function _atTick(Route memory r, int24 t, uint256 amount) internal pure returns (uint256) {
        (address b, address q) = r.assetIs0 ? (address(1), address(2)) : (address(2), address(1));
        return V3Oracle.getQuoteAtTick(t, amount, b, q);
    }

    /// @dev USD ×1e18 for ONE WHOLE `asset`, following its route (all guards apply).
    function _usdPerWholeX18(address asset, uint256 depth) internal view returns (uint256) {
        if (depth > 3) revert RouteTooDeep();
        Route memory r = routeOf[asset];
        if (r.src == Src.NONE) revert NotConfigured();
        if (r.frozen) revert Frozen();
        uint256 oneWhole = 10 ** uint256(IERC20Metadata(asset).decimals());
        (int24 m,) = _window(asset);
        uint256 twapUsd = _toUsdX18(r.quote, _atTick(r, m, oneWhole), depth + 1);
        if (r.src == Src.V4) return twapUsd;
        Guards memory g = guardsOf[asset];
        (uint256 p, uint256 updatedAt) = ICOURPriceSource(r.source).priceUsdX18(asset);
        if (p == 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > g.maxStale) revert PriceStale();
        uint256 diff = p > twapUsd ? p - twapUsd : twapUsd - p;
        if (diff * 10_000 > uint256(g.maxDevBps) * p) revert PriceDeviation();
        return p;
    }

    function _spotTick(bytes32 poolId) internal view returns (int24 tick) {
        (uint160 sqrtP, int24 t,,) = poolManager.getSlot0(PoolId.wrap(poolId));
        if (sqrtP == 0) revert NotConfigured();
        return t;
    }

    /// @dev time-weighted mean of the stored (clamped) ticks over `window` and the smallest recorded
    ///      liquidity in it, with the guards listed on the contract. The price comes only from
    ///      recorded samples; the live spot can only cause a revert.
    function _window(address asset) internal view returns (int24 mean, uint128 minLiq) {
        Guards memory g = guardsOf[asset];
        uint16 n = obsCount[asset];
        if (n < 2) revert TwapNotReady();
        uint16 h = obsHead[asset];
        Obs memory last = _obs[asset][h];
        uint32 nowTs = uint32(block.timestamp);
        if (nowTs - last.ts > g.maxStale) revert PriceStale();
        uint32 target = nowTs - g.window;
        int56 cumNow = last.cum + int56(last.tick) * int56(uint56(nowTs - last.ts));
        int24 lo = last.tick;
        int24 hi = last.tick;
        minLiq = last.liq;
        uint16 i = h;
        Obs memory o = last;
        for (uint16 k = 0; k < n; ++k) {
            if (o.tick < lo) lo = o.tick;
            if (o.tick > hi) hi = o.tick;
            if (o.liq < minLiq) minLiq = o.liq;
            if (o.ts <= target) break; // o's tick is held into the window: counted above, then stop
            if (k == n - 1) revert TwapNotReady(); // history does not reach back `window`
            i = (i + BUF - 1) % BUF;
            o = _obs[asset][i];
        }
        int56 cumT = o.cum + int56(o.tick) * int56(uint56(target - o.ts));
        int56 d = cumNow - cumT;
        mean = int24(d / int56(uint56(g.window)));
        if (d < 0 && (d % int56(uint56(g.window)) != 0)) mean--;
        uint256 dev = _bpsToTicks(g.maxDevBps);
        if (uint256(int256(hi) - int256(lo)) > 2 * dev) revert PriceDeviation();
        if (_absDiff(last.tick, mean) > dev) revert PriceDeviation();
        Route memory r = routeOf[asset];
        if (_absDiff(_spotTick(r.poolId), mean) > 2 * dev) revert PriceDeviation(); // revert-only
    }

    function _absDiff(int24 a, int24 b) internal pure returns (uint256) {
        return a > b ? uint256(int256(a) - int256(b)) : uint256(int256(b) - int256(a));
    }

    /// @dev ticks for a price move of `bps`: log1.0001(1 + bps/1e4), rounded down.
    function _bpsToTicks(uint16 bps) internal pure returns (uint256) {
        uint160 sq = uint160(FixedPointMathLib.sqrt((uint256(10_000 + bps) << 192) / 10_000));
        return uint256(int256(TickMath.getTickAtSqrtPrice(sq)));
    }
}
