// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Ownable, Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { IERC20Metadata } from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";

import { ICOURPriceReader } from "./interfaces/ICOURPriceReader.sol";
import { Constants } from "./libraries/Constants.sol";
import { TickQuote } from "./libraries/TickQuote.sol";

/// @notice Pluggable USD price source (e.g. an adapter over a native oracle later). USD per WHOLE asset ×1e18.
interface ICOURPriceSource {
    function priceUsdX18(address asset) external view returns (uint256 priceX18, uint256 updatedAt);
}

/// @title COURPriceReader
/// @notice USD price of quote assets from Uniswap v4 spot, no keeper. Per asset: a primary pool (price + depth)
///         and an optional secondary pool (cross-check). Quote legs: ASSET → (USD stable | native HYPE → WHYPE
///         route → USD stable). Guards (a failing guard means "unpriced", never a made-up price): depth,
///         cross-check, per-asset freeze, external source staleness/deviation. Read only by COURFactory at
///         launch (USD-anchored start market cap); never by trades, fees, graduation or buybacks.
contract COURPriceReader is ICOURPriceReader, Ownable2Step {
    using StateLibrary for IPoolManager;

    // ------------------------------------------------------------------ errors
    error ZeroAddress();
    error NotConfigured();
    error NotAuthorized();
    error BadParams();
    error PriceStale();
    error PriceDeviation();
    error Frozen();
    error RouteTooDeep();
    error PoolEmpty();

    // ------------------------------------------------------------------ events
    event RouteSet(address indexed asset, bytes32 indexed poolId, bytes32 secondaryPoolId, address quote, uint16 maxDevBps);
    event FrozenSet(address indexed asset, bool frozen);
    event ExternalSourceSet(address indexed asset, address source, uint32 maxStale);
    event CrossCheckSet(address indexed asset, bool on);

    /// @dev one v4 pool leg: id, the asset's side, and the other currency (USD stable or native HYPE)
    struct Leg {
        bytes32 poolId;
        bool assetIs0;
        address quote;
    }

    struct Route {
        bool set;
        bool frozen;
        bool crossOn; // cross-check against the secondary pool
        uint16 maxDevBps; // cross-check / external tolerance
        uint32 maxStale; // EXTERNAL only
        Leg primary;
        Leg secondary; // poolId 0 = none
        address source; // EXTERNAL source; 0 = spot pricing
    }

    IPoolManager public immutable poolManager;
    address public immutable usd; // USD stable (USDC on Elysium) — $1 per whole unit
    address public immutable wrappedNative; // WHYPE; native (address(0)) legs are valued through its route
    uint8 public immutable usdDecimals;

    mapping(address => Route) internal _route;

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

    /// @notice turn the secondary-pool cross-check on/off for an asset (e.g. its 2nd pool was abandoned)
    function setCrossCheck(address asset, bool on) external onlyOwner {
        Route storage r = _route[asset];
        if (!r.set) revert NotConfigured();
        if (on && r.secondary.poolId == bytes32(0)) revert BadParams();
        r.crossOn = on;
        emit CrossCheckSet(asset, on);
    }

    function setFrozen(address asset, bool f) external onlyOwner {
        if (!_route[asset].set) revert NotConfigured();
        _route[asset].frozen = f;
        emit FrozenSet(asset, f);
    }

    /// @notice Route from full pool keys: the reader computes each id, checks the pool holds the asset
    ///         (WHYPE may be held as native HYPE = address(0)) and the quote, and derives orientation.
    ///         `secondary.tickSpacing == 0` = no cross-check pool. Clears any external source.
    function setRoute(
        address asset,
        PoolKey calldata primary,
        address primaryQuote,
        PoolKey calldata secondary,
        address secondaryQuote,
        uint16 maxDevBps
    ) external onlyOwner {
        if (asset == address(0)) revert ZeroAddress();
        if (maxDevBps == 0 || maxDevBps > 5000) revert BadParams();
        Leg memory p = _leg(asset, primary, primaryQuote);
        Leg memory s;
        if (secondary.tickSpacing != 0) s = _leg(asset, secondary, secondaryQuote);
        bool fr = _route[asset].frozen;
        _route[asset] = Route(true, fr, s.poolId != bytes32(0), maxDevBps, 0, p, s, address(0));
        emit RouteSet(asset, p.poolId, s.poolId, primaryQuote, maxDevBps);
    }

    /// @notice Price an asset from an external source (HyperCore adapter later). The primary pool
    ///         stays for depth and as the cross-check (|source − spot| ≤ maxDevBps). source 0 = back to spot.
    function setExternalSource(address asset, address source, uint32 maxStale) external onlyOwner {
        Route storage r = _route[asset];
        if (!r.set) revert NotConfigured();
        if (source != address(0) && (maxStale == 0 || maxStale > 1 days)) revert BadParams();
        r.source = source;
        r.maxStale = maxStale;
        emit ExternalSourceSet(asset, source, maxStale);
    }

    function _leg(address asset, PoolKey calldata key, address quote) internal view returns (Leg memory l) {
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        bool a0 = c0 == asset || (asset == wrappedNative && c0 == address(0));
        bool a1 = c1 == asset || (asset == wrappedNative && c1 == address(0));
        if (a0 && c1 == quote) l.assetIs0 = true;
        else if (a1 && c0 == quote) l.assetIs0 = false;
        else revert BadParams();
        if (quote != usd && quote != address(0)) revert BadParams(); // quotes: USD stable or native HYPE
        if (asset == wrappedNative && quote != usd) revert BadParams(); // WHYPE must price in USD (no self-loop)
        l.quote = quote;
        l.poolId = keccak256(abi.encode(key));
        (uint160 sqrtP,,,) = poolManager.getSlot0(PoolId.wrap(l.poolId));
        if (sqrtP == 0) revert BadParams(); // pool must exist
    }

    // ================================================================== views

    function routeOf(address asset) external view returns (Route memory) {
        return _route[asset];
    }

    /// @notice USD per WHOLE asset ×1e18; reverts when the asset cannot be priced (fail closed).
    function usdPerWholeX18(address asset) public view returns (uint256 priceX18) {
        priceX18 = _usdPerWholeX18(asset, 1);
        if (priceX18 == 0) revert PoolEmpty();
    }

    /// @inheritdoc ICOURPriceReader
    function tryUsd(address asset) external view returns (bool ok, uint256 priceX18, uint256 depthUsd) {
        if (asset == usd) return (true, Constants.PRICE_PRECISION, type(uint256).max); // the USD stable is $1
        Route memory r = _route[asset];
        if (!r.set || r.frozen) return (false, 0, 0);
        try this.usdPerWholeX18(asset) returns (uint256 p) {
            return (true, p, _depthUsd(r.primary));
        } catch {
            return (false, 0, 0);
        }
    }

    /// @inheritdoc ICOURPriceReader
    function hasRoute(address asset) external view returns (bool) {
        return asset == usd || _route[asset].set;
    }

    /// @notice primary pool in-range reserves of the quote side at the spot, ×2, in whole USD.
    function refLiquidityUsd(address asset) external view returns (uint256) {
        Route memory r = _route[asset];
        if (!r.set) return 0;
        return _depthUsd(r.primary);
    }

    /// @notice depth (USD) of any configured leg pool — used for the cross-check rule and admin.html
    function legDepthUsd(address asset, bool secondary) external view returns (uint256) {
        Route memory r = _route[asset];
        Leg memory l = secondary ? r.secondary : r.primary;
        if (!r.set || l.poolId == bytes32(0)) return 0;
        return _depthUsd(l);
    }

    /// @notice USD value ×1e18 of `amount` raw units of `quote` (external for try/catch in views).
    function quoteUsdX18(address quote, uint256 amount) external view returns (uint256) {
        return _toUsdX18(quote, amount, 1);
    }

    // ================================================================= internal

    function _depthUsd(Leg memory l) internal view returns (uint256) {
        (uint160 sqrtP,,,) = poolManager.getSlot0(PoolId.wrap(l.poolId));
        uint128 liq = poolManager.getLiquidity(PoolId.wrap(l.poolId));
        if (sqrtP == 0 || liq == 0) return 0;
        uint256 quoteReserve =
            l.assetIs0 ? FixedPointMathLib.fullMulDiv(liq, sqrtP, 1 << 96) : FixedPointMathLib.fullMulDiv(liq, 1 << 96, sqrtP);
        if (quoteReserve == 0) return 0;
        try this.quoteUsdX18(l.quote, quoteReserve) returns (uint256 vX18) {
            return (vX18 * 2) / 1e18;
        } catch {
            return 0;
        }
    }

    /// @dev quote raw units for `amount` asset raw units at the leg's spot. Orientation from the pool
    ///      key (native HYPE is address(0) in the pool while the route may name WHYPE).
    function _spotQuote(Leg memory l, uint256 amount) internal view returns (uint256) {
        (uint160 sqrtP, int24 tick,,) = poolManager.getSlot0(PoolId.wrap(l.poolId));
        if (sqrtP == 0) revert PoolEmpty();
        (address b, address q) = l.assetIs0 ? (address(1), address(2)) : (address(2), address(1));
        return TickQuote.getQuoteAtTick(tick, amount, b, q);
    }

    /// @dev USD ×1e18 of `amount` raw units of `token`, following quote legs (max 3 priced legs).
    function _toUsdX18(address token, uint256 amount, uint256 depth) internal view returns (uint256) {
        if (token == usd) return (amount * Constants.PRICE_PRECISION) / (10 ** uint256(usdDecimals));
        if (depth > 3) revert RouteTooDeep();
        if (token == address(0)) token = wrappedNative; // native HYPE legs are valued as WHYPE
        uint256 perWhole = _usdPerWholeX18(token, depth);
        return FixedPointMathLib.fullMulDiv(amount, perWhole, 10 ** uint256(IERC20Metadata(token).decimals()));
    }

    /// @dev USD ×1e18 for ONE WHOLE `asset` with all guards.
    function _usdPerWholeX18(address asset, uint256 depth) internal view returns (uint256) {
        if (depth > 3) revert RouteTooDeep();
        Route memory r = _route[asset];
        if (!r.set) revert NotConfigured();
        if (r.frozen) revert Frozen();
        uint256 oneWhole = 10 ** uint256(IERC20Metadata(asset).decimals());
        uint256 spot = _toUsdX18(r.primary.quote, _spotQuote(r.primary, oneWhole), depth + 1);
        if (spot == 0) revert PoolEmpty();
        // cross-check against the secondary pool (fail closed: pricing errors revert)
        if (r.crossOn) {
            uint256 other = _toUsdX18(r.secondary.quote, _spotQuote(r.secondary, oneWhole), depth + 1);
            if (other == 0) revert PoolEmpty();
            if (_devBps(spot, other) > r.maxDevBps) revert PriceDeviation();
        }
        if (r.source == address(0)) return spot;
        (uint256 p, uint256 updatedAt) = ICOURPriceSource(r.source).priceUsdX18(asset);
        if (p == 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > r.maxStale) revert PriceStale();
        if (_devBps(p, spot) > r.maxDevBps) revert PriceDeviation();
        return p;
    }

    function _devBps(uint256 a, uint256 b) internal pure returns (uint256) {
        uint256 d = a > b ? a - b : b - a;
        return (d * 10_000) / (a < b ? a : b);
    }
}
