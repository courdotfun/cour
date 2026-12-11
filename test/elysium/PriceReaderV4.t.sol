// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test } from "forge-std/Test.sol";
import { PoolManager } from "v4-core/PoolManager.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { ModifyLiquidityParams, SwapParams } from "v4-core/types/PoolOperation.sol";
import { PoolModifyLiquidityTest } from "v4-core/test/PoolModifyLiquidityTest.sol";
import { PoolSwapTest } from "v4-core/test/PoolSwapTest.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";

import { COURPriceReaderV4, ICOURPriceSource } from "../../src/elysium/COURPriceReaderV4.sol";

contract MockSource is ICOURPriceSource {
    mapping(address => uint256) public px;
    mapping(address => uint256) public at;
    function set(address a, uint256 p, uint256 t) external { px[a] = p; at[a] = t; }
    function priceUsdX18(address a) external view returns (uint256, uint256) { return (px[a], at[a]); }
}
import { MockERC20 } from "../mocks/MockERC20.sol";

/// @notice PriceReaderV4 on a REAL v4 PoolManager, Elysium-shaped: native HYPE (address(0)) as
///         currency0, USDC 6 dp, an 8-dp EQX-like stock priced HYPE → USDC.
contract PriceReaderV4Test is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    PoolManager pm;
    PoolModifyLiquidityTest lp;
    PoolSwapTest sw;
    COURPriceReaderV4 pr;
    MockERC20 usdc;
    MockERC20 whype; // stands for WHYPE: the route key for native legs
    MockERC20 stock; // 8 decimals like EQX tokens
    PoolKey hypeUsdc;
    PoolKey hypeStock;
    address owner = makeAddr("owner");
    address keeper = makeAddr("keeper");

    COURPriceReaderV4.Guards G =
        COURPriceReaderV4.Guards({ window: 1800, minInterval: 60, maxStale: 300, maxDevBps: 300, maxJumpTicks: 100 });

    uint256 internal clock = 1_800_000_000; // explicit clock: via_ir caches block.timestamp across vm.warp

    function _tick(uint256 secs) internal {
        clock += secs;
        vm.warp(clock);
    }

    function setUp() public {
        vm.warp(clock);
        pm = new PoolManager(address(this));
        lp = new PoolModifyLiquidityTest(IPoolManager(address(pm)));
        sw = new PoolSwapTest(IPoolManager(address(pm)));
        usdc = new MockERC20("USDC", "USDC", 6);
        whype = new MockERC20("WHYPE", "WHYPE", 18);
        stock = new MockERC20("EQNVDA", "EQNVDA", 8);
        vm.deal(address(this), 1e30);
        usdc.mint(address(this), 1e30);
        stock.mint(address(this), 1e30);
        usdc.approve(address(lp), type(uint256).max);
        stock.approve(address(lp), type(uint256).max);
        usdc.approve(address(sw), type(uint256).max);
        stock.approve(address(sw), type(uint256).max);

        // HYPE = $25 → 25e6 USDC raw per 1e18 wei ; 1 STOCK = 4 HYPE → 0.25e8 STOCK raw per 1e18 wei
        hypeUsdc = _pool(address(usdc), _sqrt(25e6, 1e18), 5e15);
        hypeStock = _pool(address(stock), _sqrt(25e6, 1e18), 5e15);

        pr = new COURPriceReaderV4(owner, IPoolManager(address(pm)), address(usdc), address(whype));
        vm.startPrank(owner);
        pr.setKeeper(keeper, true);
        pr.setV4Route(address(whype), hypeUsdc, address(usdc), G);
        pr.setV4Route(address(stock), hypeStock, address(0), G);
        vm.stopPrank();
    }

    function _sqrt(uint256 num, uint256 den) internal pure returns (uint160) {
        return uint160(FixedPointMathLib.sqrt((num << 192) / den));
    }

    function _pool(address c1, uint160 sqrtP, int256 liq) internal returns (PoolKey memory k) {
        k = PoolKey(Currency.wrap(address(0)), Currency.wrap(c1), 3000, 60, IHooks(address(0)));
        pm.initialize(k, sqrtP);
        lp.modifyLiquidity{ value: 1e27 }(
            k, ModifyLiquidityParams(TickMath.minUsableTick(60), TickMath.maxUsableTick(60), liq, 0), ""
        );
    }

    function _recordFor(uint256 secs) internal {
        address[] memory a = new address[](2);
        a[0] = address(whype);
        a[1] = address(stock);
        for (uint256 t; t <= secs; t += 60) {
            vm.prank(keeper);
            pr.recordMany(a);
            _tick(60);
        }
        vm.prank(keeper);
        pr.recordMany(a);
    }

    function _swapHype(PoolKey memory k, int256 amountIn) internal {
        // exact-in native HYPE → currency1 (price of currency1 in HYPE goes UP, tick goes DOWN)
        sw.swap{ value: uint256(-amountIn) }(
            k, SwapParams(true, amountIn, TickMath.MIN_SQRT_PRICE + 1), PoolSwapTest.TestSettings(false, false), ""
        );
    }

    function _near(uint256 a, uint256 b, uint256 bps) internal pure returns (bool) {
        uint256 d = a > b ? a - b : b - a;
        return d * 10_000 <= b * bps;
    }

    // ------------------------------------------------------------------ happy path

    function test_prices_after_window() public {
        _recordFor(1860);
        (uint256 h,) = pr.stockUsd(address(whype));
        (uint256 s, uint8 src) = pr.stockUsd(address(stock));
        assertEq(src, 3);
        assertTrue(_near(h, 25e18, 10), "HYPE ~ $25");
        assertTrue(_near(s, 100e18, 10), "8-dp stock ~ $100 via HYPE");
    }

    function test_refLiquidityUsd_both_routes() public {
        _recordFor(1860);
        uint256 a = pr.refLiquidityUsd(address(whype)); // 25,000 USDC in range → ~$50K
        uint256 b = pr.refLiquidityUsd(address(stock)); // 1,000 HYPE in range x $25 x 2 → ~$50K
        assertTrue(_near(a, 50_000, 50), "hype/usdc depth");
        assertTrue(_near(b, 50_000, 50), "stock/hype depth");
    }

    // ------------------------------------------------------------------ guards

    function test_not_ready_before_window() public {
        _recordFor(600);
        vm.expectRevert(COURPriceReaderV4.TwapNotReady.selector);
        pr.stockUsd(address(stock));
    }

    function test_stale_reverts() public {
        _recordFor(1860);
        _tick(301);
        vm.expectRevert(COURPriceReaderV4.PriceStale.selector);
        pr.stockUsd(address(stock));
    }

    function test_unpriced_quote_gives_zero_depth() public {
        MockERC20 x = new MockERC20("X", "X", 18);
        assertEq(pr.refLiquidityUsd(address(x)), 0);
        vm.expectRevert(COURPriceReaderV4.NotConfigured.selector);
        pr.stockUsd(address(x));
    }

    function test_frozen_reverts() public {
        _recordFor(1860);
        vm.prank(owner);
        pr.setFrozen(address(stock), true);
        vm.expectRevert(COURPriceReaderV4.Frozen.selector);
        pr.stockUsd(address(stock));
    }

    function test_only_keepers_record_never_open() public {
        _tick(61);
        vm.expectRevert(COURPriceReaderV4.NotAuthorized.selector);
        pr.record(address(stock));
        vm.prank(keeper);
        pr.record(address(stock));
    }

    /// one-block pump (flash-loan style) around a launch: the price is read only from RECORDED
    /// samples, so a swap in the launch tx changes nothing; a pumped sample is clamped.
    function test_flash_pump_does_not_move_the_price() public {
        _recordFor(1860);
        (uint256 before,) = pr.stockUsd(address(stock));
        _swapHype(hypeStock, -1000e18); // ~ doubles the stock price in HYPE
        vm.expectRevert(COURPriceReaderV4.PriceDeviation.selector); // pumped spot: launch refused
        pr.stockUsd(address(stock));
        (, int24 spot,,) = IPoolManager(address(pm)).getSlot0(hypeStock.toId());
        _tick(60);
        vm.prank(keeper);
        pr.record(address(stock));
        COURPriceReaderV4.Obs memory o = pr.observation(address(stock), pr.obsHead(address(stock)));
        assertTrue(o.tick > spot, "stored sample is clamped, not the pumped spot");
        _rebalanceTo(hypeStock, _sqrt(25e6, 1e18)); // market arbitraged back
        (uint256 after1,) = pr.stockUsd(address(stock));
        assertTrue(_near(after1, before, 100), "one clamped sample moves the TWAP < 1%");
    }

    /// a sustained ramp (keeper sandwiched every sample) is refused once the samples disagree by
    /// more than 2 x maxDev inside the window: the attacker gets a revert, not a price.
    function test_sustained_ramp_hits_the_span_guard() public {
        _recordFor(1860);
        int24 t0 = pr.twapTick(address(stock));
        _swapHype(hypeStock, -1000e18);
        for (uint256 i; i < 7; ++i) {
            _tick(60);
            vm.prank(keeper);
            pr.record(address(stock));
        }
        COURPriceReaderV4.Obs memory o = pr.observation(address(stock), pr.obsHead(address(stock)));
        assertLe(t0 - o.tick, 7 * 100 + 1, "stored tick walked at most 7 x maxJump");
        _rebalanceTo(hypeStock, _sqrt(25e6, 1e18)); // even with the spot back, the samples disagree
        vm.expectRevert(COURPriceReaderV4.PriceDeviation.selector);
        pr.stockUsd(address(stock));
    }

    /// after a keeper gap the first sample is still clamped (maxJump x elapsed intervals from the
    /// last stored tick); a pumped restart sample cannot jump to the pumped spot.
    function test_restart_sample_after_gap_is_clamped() public {
        _recordFor(1860);
        int24 before = pr.observation(address(stock), pr.obsHead(address(stock))).tick;
        _tick(1801); // gap > window → history restarts at the next sample
        _swapHype(hypeStock, -1000e18);
        (, int24 spot,,) = IPoolManager(address(pm)).getSlot0(hypeStock.toId());
        vm.prank(keeper);
        pr.record(address(stock));
        COURPriceReaderV4.Obs memory o = pr.observation(address(stock), pr.obsHead(address(stock)));
        assertEq(pr.obsCount(address(stock)), 1, "history restarted");
        int24 allow = 100 * 30; // 1801 s / 60 s = 30 elapsed intervals
        assertTrue(o.tick >= before - allow && o.tick > spot, "restart sample clamped");
    }

    function test_setV4Route_rejects_wrong_pool() public {
        vm.prank(owner);
        vm.expectRevert(COURPriceReaderV4.BadParams.selector);
        pr.setV4Route(address(stock), hypeUsdc, address(0), G); // pool does not hold the stock
        vm.prank(owner);
        vm.expectRevert(COURPriceReaderV4.BadParams.selector);
        pr.setV4Route(address(stock), hypeStock, address(usdc), G); // wrong quote
        (, bool is0,,,,) = pr.routeOf(address(stock));
        assertFalse(is0, "orientation derived from the key: stock is currency1");
    }

    function test_setGuards_restarts_history() public {
        _recordFor(1860);
        vm.prank(owner);
        pr.setGuards(address(stock), G);
        assertEq(pr.obsCount(address(stock)), 1, "history restarted with the owner's own first sample");
        vm.expectRevert(COURPriceReaderV4.TwapNotReady.selector);
        pr.stockUsd(address(stock));
    }

    /// the live spot never sets the price, but a spot far from the TWAP stops launches (revert-only)
    function test_spot_far_from_twap_reverts_only() public {
        _recordFor(1860);
        (uint256 p0,) = pr.stockUsd(address(stock));
        _swapHype(hypeStock, -10e18); // ~2% move: inside 2 x maxDev
        (uint256 p1,) = pr.stockUsd(address(stock));
        assertEq(p1, p0, "spot is not an input");
        _swapHype(hypeStock, -1000e18); // far: > 2 x maxDev
        vm.expectRevert(COURPriceReaderV4.PriceDeviation.selector);
        pr.stockUsd(address(stock));
    }

    /// JIT: liquidity added right before the depth read (and removed after) does not count —
    /// depth comes from the smallest RECORDED liquidity in the window.
    function test_jit_liquidity_does_not_raise_depth() public {
        _recordFor(1860);
        uint256 d0 = pr.refLiquidityUsd(address(stock));
        (, int24 t,,) = IPoolManager(address(pm)).getSlot0(hypeStock.toId());
        int24 lo = (t / 60) * 60 - 60;
        lp.modifyLiquidity{ value: 1e27 }(hypeStock, ModifyLiquidityParams(lo, lo + 120, 1e20, 0), "");
        assertGt(IPoolManager(address(pm)).getLiquidity(hypeStock.toId()), 1e19, "live L inflated");
        assertEq(pr.refLiquidityUsd(address(stock)), d0, "depth unchanged");
    }

    function test_too_soon() public {
        _tick(60);
        vm.prank(keeper);
        pr.record(address(stock));
        vm.prank(keeper);
        vm.expectRevert(COURPriceReaderV4.TooSoon.selector);
        pr.record(address(stock));
    }

    function test_reset_takes_first_sample_in_the_same_tx() public {
        assertEq(pr.obsCount(address(stock)), 1, "setV4Route recorded the anchor");
        assertFalse(pr.due(address(stock)), "nothing for a keeper to anchor");
    }

    // ------------------------------------------------------------- manipulation

    function _rebalanceTo(PoolKey memory k, uint160 target) internal {
        (uint160 cur,,,) = IPoolManager(address(pm)).getSlot0(k.toId());
        if (cur == target) return;
        bool zeroForOne = cur > target;
        sw.swap{ value: zeroForOne ? 1e27 : 0 }(
            k, SwapParams(zeroForOne, -int256(1e27), target), PoolSwapTest.TestSettings(false, false), ""
        );
    }

    // ------------------------------------------------------------------- fuzz

    /// any spot path: each stored tick stays within maxJump of the previous one, and the TWAP lies
    /// between the min and max stored ticks of the window.
    function testFuzz_clamp_and_twap_bounds(uint256 seed) public {
        _recordFor(1860);
        int24 prev = pr.observation(address(stock), pr.obsHead(address(stock))).tick;
        int24 lo = prev;
        int24 hi = prev;
        for (uint256 i; i < 35; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            uint256 amt = (seed % 400) * 1e18 + 1e15;
            if (seed & 1 == 0) _swapHype(hypeStock, -int256(amt));
            else sw.swap(hypeStock, SwapParams(false, -int256(amt / 4e10 + 1), TickMath.MAX_SQRT_PRICE - 1), PoolSwapTest.TestSettings(false, false), "");
            _tick(60);
            vm.prank(keeper);
            pr.record(address(stock));
            int24 t = pr.observation(address(stock), pr.obsHead(address(stock))).tick;
            int24 d = t > prev ? t - prev : prev - t;
            assertLe(d, 100, "clamp");
            prev = t;
            if (i >= 4) { if (t < lo) lo = t; if (t > hi) hi = t; }
        }
        try pr.twapTick(address(stock)) returns (int24 m) {
            assertGe(m, lo - 100);
            assertLe(m, hi + 100);
        } catch { } // deviation guard may refuse — that is the fail-closed outcome
    }


    // ------------------------------------------------------------- external source (HyperCore adapter slot)

    function _ext() internal returns (MockSource src) {
        src = new MockSource();
        vm.prank(owner);
        pr.setExternalSource(address(whype), address(src));
    }

    function test_external_fresh_price_used() public {
        _recordFor(1860); // the v4 pool keeps being recorded: cross-check + depth
        MockSource src = _ext();
        src.set(address(whype), 25.1e18, clock);
        (uint256 p, uint8 s) = pr.stockUsd(address(whype));
        assertEq(p, 25.1e18);
        assertEq(s, 4);
    }

    function test_external_stale_reverts() public {
        _recordFor(1860);
        MockSource src = _ext();
        src.set(address(whype), 25e18, clock);
        _tick(301);
        vm.expectRevert(COURPriceReaderV4.PriceStale.selector);
        pr.stockUsd(address(whype));
        src.set(address(whype), 25e18, clock + 10); // future timestamp is refused too
        vm.expectRevert(COURPriceReaderV4.PriceStale.selector);
        pr.stockUsd(address(whype));
    }

    function test_external_deviation_vs_twap_reverts() public {
        _recordFor(1860);
        MockSource src = _ext();
        src.set(address(whype), 27e18, clock); // +8% vs the recorded TWAP of $25
        vm.expectRevert(COURPriceReaderV4.PriceDeviation.selector);
        pr.stockUsd(address(whype));
    }

    function test_external_hype_leg_prices_the_stock() public {
        _recordFor(1860); // stock still uses its recorded v4 route
        MockSource src = _ext();
        src.set(address(whype), 25e18, clock);
        (uint256 s,) = pr.stockUsd(address(stock));
        assertTrue(_near(s, 100e18, 10), "stock = 4 HYPE x external $25");
        assertTrue(_near(pr.refLiquidityUsd(address(whype)), 50_000, 50), "depth still from the v4 pool");
    }

    receive() external payable { }
}
