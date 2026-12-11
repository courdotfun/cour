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
import { PoolId } from "v4-core/types/PoolId.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";

/// @notice Pluggable USD price source (e.g. an adapter over Elysium's HyperCore read precompile once
///         it is live). Returns USD per WHOLE asset ×1e18 and the source's own update timestamp.
interface ICOURPriceSource {
    function priceUsdX18(address asset) external view returns (uint256 priceX18, uint256 updatedAt);
}

/// @title COURPriceReaderV4 (Elysium)
/// @notice Drop-in `ICOURPriceReader` for chains where pair assets trade on Uniswap **v4** (which has
///         no built-in TWAP) — Elysium (99901) has no external oracle either. Same interface as the
///         audited COURPriceReader, so the frozen Factory / FeeVault use it unchanged.
///
///         Price sources per asset (docs/PRICE_READER_V4.md):
///         - V3: Uniswap v3 TWAP against the USD stable or the wrapped native (same math as v1).
///         - V4: a RECORDED TWAP. Keepers call `record(asset)` (≥ `minInterval` apart); each call
///           samples the v4 pool's spot tick, CLAMPED to ±`maxJumpTicks` of the previous sample, and
///           accumulates tick·seconds in a ring buffer. `stockUsd` = time-weighted mean over `window`.
///         Quote legs chain: ASSET→(USD stable | native | another configured asset, e.g. KNTQ→HYPE).
///
///         Safety (fail CLOSED — a launch reverts instead of using a bad price):
///         - stale: newest sample older than `maxStale` → `PriceStale`
///         - short history: buffer does not cover `window` → `TwapNotReady`
///         - deviation: current spot vs TWAP beyond `maxDevBps` → `PriceDeviation` (manipulation or
///           a violent move: the pair is effectively frozen until the market settles)
///         - depth: `refLiquidityUsd` = in-range (virtual) reserves ×2, donation-resistant; the
///           Factory refuses launches below `minRefLiqUsd`
///         - per-asset `frozen` switch for the owner.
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
    event V3RouteSet(address indexed asset, address pool, address quote);
    event V4RouteSet(address indexed asset, bytes32 indexed poolId, address quote, bool assetIsCurrency0);
    event GuardsSet(address indexed asset, uint32 window, uint32 minInterval, uint32 maxStale, uint16 maxDevBps, uint24 maxJumpTicks);
    event Recorded(address indexed asset, int24 spotTick, int24 storedTick, uint32 timestamp);
    event FrozenSet(address indexed asset, bool frozen);
    event KeeperSet(address indexed keeper, bool allowed);
    event ExternalSourceSet(address indexed asset, address source);

    enum Src {
        NONE,
        V3,
        V4,
        EXTERNAL // price from an ICOURPriceSource; the asset's v4 pool stays for depth + cross-check
    }

    struct Route {
        Src src;
        bool assetIs0; // V4: asset is currency0 of the pool
        bool frozen;
        address quote; // USD stable, native (address(0) on v4 / wrapped on v3) or another configured asset
        address pool; // V3 pool, or the ICOURPriceSource for EXTERNAL
        bytes32 poolId; // V4 pool id
    }

    struct Guards {
        uint32 window; // TWAP window, seconds
        uint32 minInterval; // min seconds between two samples
        uint32 maxStale; // max age of the newest sample
        uint16 maxDevBps; // max |spot − TWAP| / TWAP
        uint24 maxJumpTicks; // max tick move stored per sample (1 tick ≈ 0.01%)
    }

    struct Obs {
        uint32 ts;
        int24 tick; // stored (clamped) tick held from ts until the next sample
        int56 cum; // tick·seconds accumulated up to ts
        uint128 liq; // in-range liquidity of the pool at the sample (depth is measured from these)
    }

    uint16 public constant BUF = 96; // ≥ window / minInterval + slack (30 min / 60 s = 30)

    IPoolManager public immutable poolManager;
    address public immutable usd; // USD stable (USDC on Elysium) — valued at $1 per whole unit
    address public immutable wrappedNative; // WHYPE; native (address(0)) legs are valued like it
    uint8 public immutable usdDecimals;

    /// @notice Factory — may call `setRefPool` (kept for interface parity; V4 routes are owner-set).
    address public authorizedSetter;
    mapping(address => bool) public isKeeper;

    mapping(address => Route) public routeOf;
    mapping(address => Guards) public guardsOf;
    mapping(address => Obs[BUF]) internal _obs;
    mapping(address => uint16) public obsHead; // index of the newest sample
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
        isKeeper[k] = allowed;
        emit KeeperSet(k, allowed);
    }

    function setFrozen(address asset, bool f) external onlyOwner {
        routeOf[asset].frozen = f;
        emit FrozenSet(asset, f);
    }

    /// @notice v3 TWAP route: `pool` holds asset/quote; quote = `usd`, `wrappedNative` or a configured asset.
    function setV3Route(address asset, address pool, address quote) external onlyOwner {
        if (asset == address(0) || pool == address(0)) revert ZeroAddress();
        address t0 = IUniswapV3PoolMinimal(pool).token0();
        address t1 = IUniswapV3PoolMinimal(pool).token1();
        if (!((t0 == asset && t1 == quote) || (t1 == asset && t0 == quote))) revert BadParams();
        routeOf[asset] = Route(Src.V3, false, routeOf[asset].frozen, quote, pool, bytes32(0));
        emit V3RouteSet(asset, pool, quote);
    }

    /// @notice v4 recorded route. `quote` is the pool's other currency (address(0) = native HYPE).
    ///         Resets the sample buffer (a new pool starts a new history).
    function setV4Route(address asset, bytes32 poolId, address quote, bool assetIsCurrency0, Guards calldata g)
        external
        onlyOwner
    {
        if (asset == address(0) || poolId == bytes32(0)) revert ZeroAddress();
        _checkGuards(g);
        (uint160 sqrtP,,,) = poolManager.getSlot0(PoolId.wrap(poolId));
        if (sqrtP == 0) revert BadParams(); // pool must exist
        routeOf[asset] = Route(Src.V4, assetIsCurrency0, routeOf[asset].frozen, quote, address(0), poolId);
        guardsOf[asset] = g;
        obsCount[asset] = 0;
        obsHead[asset] = 0;
        emit V4RouteSet(asset, poolId, quote, assetIsCurrency0);
        emit GuardsSet(asset, g.window, g.minInterval, g.maxStale, g.maxDevBps, g.maxJumpTicks);
    }

    /// @notice Switch a configured v4 asset to an external source (no keeper needed for it). The v4
    ///         pool, quote and guards stay: `maxStale` bounds the source's age and `maxDevBps` bounds
    ///         |source − v4 spot|. Return to the recorder with `setV4Route`.
    function setExternalSource(address asset, address source) external onlyOwner {
        Route storage r = routeOf[asset];
        if (source == address(0)) revert ZeroAddress();
        if (r.src != Src.V4 && r.src != Src.EXTERNAL) revert NotConfigured();
        r.src = Src.EXTERNAL;
        r.pool = source;
        emit ExternalSourceSet(asset, source);
    }

    function setGuards(address asset, Guards calldata g) external onlyOwner {
        _checkGuards(g);
        guardsOf[asset] = g;
        emit GuardsSet(asset, g.window, g.minInterval, g.maxStale, g.maxDevBps, g.maxJumpTicks);
    }

    function _checkGuards(Guards calldata g) internal pure {
        if (
            g.window < 300 || g.minInterval < 15 || g.window / g.minInterval + 2 > BUF || g.maxStale < g.minInterval
                || g.maxDevBps == 0 || g.maxDevBps > 5000 || g.maxJumpTicks == 0 || g.maxJumpTicks > 20_000
        ) revert BadParams();
    }

    /// @inheritdoc ICOURPriceReader
    /// @dev Interface parity with v1 (Factory.setStock forwards here). On Elysium routes are set with
    ///      setV3Route / setV4Route and the Factory calls setStock(asset, true, address(0), NONE).
    function setRefPool(address, address, RefKind) external view {
        if (msg.sender != owner() && msg.sender != authorizedSetter) revert NotAuthorized();
        revert BadParams();
    }

    // ================================================================= recorder

    /// @notice Take one sample of the v4 spot tick (clamped). Keepers call this ~every minInterval.
    function record(address asset) public {
        if (!isKeeper[msg.sender] && msg.sender != owner()) revert NotAuthorized(); // never open
        Route memory r = routeOf[asset];
        if (r.src != Src.V4 && r.src != Src.EXTERNAL) revert NotConfigured();
        Guards memory g = guardsOf[asset];
        int24 spot = _spotTick(r.poolId);
        uint128 liq = poolManager.getLiquidity(PoolId.wrap(r.poolId));
        uint32 nowTs = uint32(block.timestamp);
        uint16 n = obsCount[asset];
        if (n == 0) {
            // first sample has no anchor: the span guard in _window refuses any window whose
            // samples disagree, so a manipulated anchor ends in a revert, never in a price
            _obs[asset][0] = Obs(nowTs, spot, 0, liq);
            obsHead[asset] = 0;
            obsCount[asset] = 1;
            emit Recorded(asset, spot, spot, nowTs);
            return;
        }
        uint16 h = obsHead[asset];
        Obs memory last = _obs[asset][h];
        if (nowTs < last.ts + g.minInterval) revert TooSoon();
        if (nowTs - last.ts > g.window) {
            // gap longer than the window: old samples say nothing about now → restart the history
            // (same protection as the first sample: the span guard)
            _obs[asset][0] = Obs(nowTs, spot, 0, liq);
            obsHead[asset] = 0;
            obsCount[asset] = 1;
            emit Recorded(asset, spot, spot, nowTs);
            return;
        }
        int24 lo = last.tick - int24(g.maxJumpTicks);
        int24 hi = last.tick + int24(g.maxJumpTicks);
        int24 stored = spot < lo ? lo : (spot > hi ? hi : spot);
        int56 cum = last.cum + int56(last.tick) * int56(uint56(nowTs - last.ts));
        uint16 nh = (h + 1) % BUF;
        _obs[asset][nh] = Obs(nowTs, stored, cum, liq);
        obsHead[asset] = nh;
        if (n < BUF) obsCount[asset] = n + 1;
        emit Recorded(asset, spot, stored, nowTs);
    }

    /// @notice Batch helper for keepers; skips assets that are not due (never reverts on TooSoon).
    function recordMany(address[] calldata assets) external {
        for (uint256 i; i < assets.length; ++i) {
            if (due(assets[i])) record(assets[i]);
        }
    }

    function due(address asset) public view returns (bool) {
        Src s = routeOf[asset].src;
        if (s != Src.V4 && s != Src.EXTERNAL) return false;
        uint16 n = obsCount[asset];
        if (n == 0) return true;
        return block.timestamp >= _obs[asset][obsHead[asset]].ts + guardsOf[asset].minInterval;
    }

    function observation(address asset, uint16 i) external view returns (Obs memory) {
        return _obs[asset][i];
    }

    // ================================================================== pricing

    /// @inheritdoc ICOURPriceReader
    /// @return priceX18 USD per WHOLE asset ×1e18. source: 1 = v3 TWAP, 3 = v4 recorded TWAP.
    function stockUsd(address asset) public view returns (uint256 priceX18, uint8 source) {
        priceX18 = _usdPerWholeX18(asset, 1);
        Src s = routeOf[asset].src;
        source = s == Src.V3 ? 1 : (s == Src.V4 ? 3 : 4);
        if (priceX18 == 0) revert TwapNotReady();
    }

    /// @inheritdoc ICOURPriceReader
    function refLiquidityUsd(address asset) external view returns (uint256) {
        Route memory r = routeOf[asset];
        if (r.src == Src.NONE) return 0;
        uint256 quoteReserve;
        if (r.src == Src.V3) {
            quoteReserve = _v3InRangeReserve(r.pool, r.quote);
        } else { // V4 or EXTERNAL: RECORDED liquidity (min over the window) at the TWAP price, so
            //          liquidity added and removed around the launch tx (JIT) does not count
            int24 m;
            uint128 l;
            try this.windowOf(asset) returns (int24 m_, uint128 l_) {
                (m, l) = (m_, l_);
            } catch {
                return 0;
            }
            uint160 sqrtP = TickMath.getSqrtPriceAtTick(m);
            if (l == 0) return 0;
            // quote is currency1 when the asset is currency0
            quoteReserve = r.assetIs0
                ? FixedPointMathLib.fullMulDiv(l, sqrtP, 1 << 96)
                : FixedPointMathLib.fullMulDiv(l, 1 << 96, sqrtP);
        }
        if (quoteReserve == 0) return 0;
        // quote reserve valued in USD (whole dollars), both sides ≈ 2×. Unpriceable quote → 0 (blocks launches).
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
    function bumpCardinality(address pool, uint16 n) external {
        IUniswapV3PoolMinimal(pool).increaseObservationCardinalityNext(n);
    }

    /// @notice Recorded mean tick over the asset's window (reverts like stockUsd's guards).
    function twapTick(address asset) external view returns (int24) {
        (int24 m,) = _window(asset);
        return m;
    }

    // ================================================================= internal

    /// @dev raw `quote` units for `amount` raw units of `asset`, and the quote currency.
    function _quoteOf(address asset, Route memory r, uint256 amount) internal view returns (uint256, address) {
        if (r.frozen) revert Frozen();
        if (r.src == Src.V3) {
            int24 t3 = V3Oracle.consult(r.pool, Constants.TWAP_WINDOW);
            return (V3Oracle.getQuoteAtTick(t3, amount, asset, r.quote), r.quote); // v3: real token order
        }
        (int24 tick,) = _window(asset);
        // v4: orientation from the pool key, NOT address sorting (native HYPE = address(0) in the pool
        // while the route may name WHYPE). getQuoteAtTick only compares the two addresses, so pass a
        // stand-in pair ordered like the pool: base < quote ⇔ asset is currency0.
        (address b, address q) = r.assetIs0 ? (address(1), address(2)) : (address(2), address(1));
        return (V3Oracle.getQuoteAtTick(tick, amount, b, q), r.quote);
    }

    /// @dev USD ×1e18 of `amount` raw units of `token`, following quote legs (max depth 3).
    function _toUsdX18(address token, uint256 amount, uint256 depth) internal view returns (uint256) {
        if (depth > 3) revert RouteTooDeep();
        if (token == usd) return (amount * Constants.PRICE_PRECISION) / (10 ** uint256(usdDecimals));
        if (token == address(0)) token = wrappedNative; // native HYPE legs are valued as WHYPE
        uint256 perWhole = _usdPerWholeX18(token, depth);
        return FixedPointMathLib.fullMulDiv(amount, perWhole, 10 ** uint256(IERC20Metadata(token).decimals()));
    }

    /// @dev USD ×1e18 for ONE WHOLE `asset`, following its route (all guards apply).
    function _usdPerWholeX18(address asset, uint256 depth) internal view returns (uint256) {
        if (depth > 3) revert RouteTooDeep();
        Route memory r = routeOf[asset];
        if (r.src == Src.NONE) revert NotConfigured();
        if (r.frozen) revert Frozen();
        uint256 oneWhole = 10 ** uint256(IERC20Metadata(asset).decimals());
        if (r.src != Src.EXTERNAL) {
            (uint256 inQuote, address q) = _quoteOf(asset, r, oneWhole);
            return _toUsdX18(q, inQuote, depth + 1);
        }
        Guards memory g = guardsOf[asset];
        (uint256 p, uint256 updatedAt) = ICOURPriceSource(r.pool).priceUsdX18(asset);
        if (p == 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > g.maxStale) revert PriceStale();
        // cross-check against the RECORDED v4 TWAP (not the live spot, which a caller can move in-tx)
        (int24 m,) = _window(asset);
        (address b, address qq) = r.assetIs0 ? (address(1), address(2)) : (address(2), address(1));
        uint256 twapUsd = _toUsdX18(r.quote, V3Oracle.getQuoteAtTick(m, oneWhole, b, qq), depth + 1);
        uint256 diff = p > twapUsd ? p - twapUsd : twapUsd - p;
        if (diff * 10_000 > uint256(g.maxDevBps) * p) revert PriceDeviation();
        return p;
    }

    function _spotTick(bytes32 poolId) internal view returns (int24 tick) {
        (uint160 sqrtP, int24 t,,) = poolManager.getSlot0(PoolId.wrap(poolId));
        if (sqrtP == 0) revert NotConfigured();
        return t;
    }

    /// @dev time-weighted mean of the stored (clamped) ticks over `window`, plus the smallest recorded
    ///      in-range liquidity in that window. Every input is RECORDED data, never the live pool, so
    ///      nothing a caller does inside its own transaction (swap, JIT liquidity) changes the result.
    ///      Guards (fail closed):
    ///      - stale newest sample → PriceStale;  history shorter than the window → TwapNotReady
    ///      - span: max − min stored tick in the window ≤ 2 × maxDev  → PriceDeviation
    ///        (a manipulated anchor after a reset, or a ramp, makes the samples disagree → revert)
    ///      - newest stored tick vs mean ≤ maxDev → PriceDeviation (genuine fast move: wait it out)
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
        if (uint256(last.tick > mean ? int256(last.tick) - int256(mean) : int256(mean) - int256(last.tick)) > dev) {
            revert PriceDeviation();
        }
    }

    /// @notice (mean tick, min recorded liquidity) over the window — external so views can try/catch.
    function windowOf(address asset) external view returns (int24 mean, uint128 minLiq) {
        return _window(asset);
    }

    /// @dev ticks for a price move of `bps` (exact enough: log1.0001(1+bps/1e4)), rounded down.
    function _bpsToTicks(uint16 bps) internal pure returns (uint256) {
        // sqrtPrice at tick t = 1.0001^(t/2); find t with 1.0001^t ≈ 1 + bps/1e4 via TickMath
        uint160 sq = uint160(FixedPointMathLib.sqrt((uint256(10_000 + bps) << 192) / 10_000));
        return uint256(int256(TickMath.getTickAtSqrtPrice(sq)));
    }

    function _v3InRangeReserve(address pool, address token) internal view returns (uint256) {
        (uint160 sqrtPriceX96,,,,,,) = IUniswapV3PoolMinimal(pool).slot0();
        if (sqrtPriceX96 == 0) return 0;
        uint256 l = IUniswapV3PoolMinimal(pool).liquidity();
        if (l == 0) return 0;
        if (token == IUniswapV3PoolMinimal(pool).token0()) return FixedPointMathLib.fullMulDiv(l, 1 << 96, sqrtPriceX96);
        return FixedPointMathLib.fullMulDiv(l, sqrtPriceX96, 1 << 96);
    }
}
