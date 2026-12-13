// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test } from "forge-std/Test.sol";
import { PoolManager } from "v4-core/PoolManager.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { ModifyLiquidityParams, SwapParams } from "v4-core/types/PoolOperation.sol";
import { PoolModifyLiquidityTest } from "v4-core/test/PoolModifyLiquidityTest.sol";
import { PoolSwapTest } from "v4-core/test/PoolSwapTest.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";

import { COURPriceReaderV4, ICOURPriceSource } from "../../src/elysium/COURPriceReaderV4.sol";
import { MockERC20 } from "../mocks/MockERC20.sol";

contract MockSource is ICOURPriceSource {
    mapping(address => uint256) public px;
    mapping(address => uint256) public at;
    function set(address a, uint256 p, uint256 t) external { px[a] = p; at[a] = t; }
    function priceUsdX18(address a) external view returns (uint256, uint256) { return (px[a], at[a]); }
}

/// @notice COURPriceReaderV4 (v4 SPOT, no keeper) on a REAL v4 PoolManager, Elysium-shaped: native HYPE
///         (address(0)) as currency0, USDC 6 dp, an 8-dp EQX-like stock, WHYPE ERC-20 for a 2nd pool.
contract PriceReaderV4Test is Test {
    PoolManager pm;
    PoolModifyLiquidityTest lp;
    PoolSwapTest sw;
    COURPriceReaderV4 pr;
    MockERC20 usdc;
    MockERC20 whype;
    MockERC20 stock;
    PoolKey hypeUsdc; // primary HYPE route (native)
    PoolKey whypeUsdc; // secondary HYPE route (WHYPE token)
    PoolKey hypeStock; // stock / native HYPE (primary)
    PoolKey stockUsdc; // stock / USDC (secondary)
    PoolKey none;
    address owner = makeAddr("owner");

    function setUp() public {
        pm = new PoolManager(address(this));
        lp = new PoolModifyLiquidityTest(IPoolManager(address(pm)));
        sw = new PoolSwapTest(IPoolManager(address(pm)));
        usdc = new MockERC20("USDC", "USDC", 6);
        whype = new MockERC20("WHYPE", "WHYPE", 18);
        stock = new MockERC20("EQNVDA", "EQNVDA", 8);
        vm.deal(address(this), 1e30);
        MockERC20[3] memory ts = [usdc, whype, stock];
        for (uint256 i; i < 3; ++i) {
            ts[i].mint(address(this), 1e30);
            ts[i].approve(address(lp), type(uint256).max);
            ts[i].approve(address(sw), type(uint256).max);
        }
        // HYPE = $25 ; 1 STOCK = 4 HYPE = $100
        hypeUsdc = _pool(address(0), address(usdc), _sqrt(25e6, 1e18), 5e15);
        hypeStock = _pool(address(0), address(stock), _sqrt(25e6, 1e18), 5e15);
        whypeUsdc = _pool(address(usdc), address(whype), _sqrtInv(address(whype), address(usdc), 25e6, 1e18), 5e15);
        stockUsdc = _pool(address(stock), address(usdc), _sqrtInv(address(stock), address(usdc), 100e6, 1e8), 5e13);
        pr = new COURPriceReaderV4(owner, IPoolManager(address(pm)), address(usdc), address(whype));
        vm.startPrank(owner);
        pr.setRoute(address(whype), hypeUsdc, address(usdc), whypeUsdc, address(usdc), 300);
        pr.setRoute(address(stock), hypeStock, address(0), stockUsdc, address(usdc), 300);
        vm.stopPrank();
    }

    function _sqrt(uint256 num, uint256 den) internal pure returns (uint160) {
        return uint160(FixedPointMathLib.sqrt((num << 192) / den));
    }

    /// sqrtP for "`den` raw of `a` = `num` raw of `b`", whatever the sort order
    function _sqrtInv(address a, address b, uint256 num, uint256 den) internal pure returns (uint160) {
        return a < b ? _sqrt(num, den) : _sqrt(den, num);
    }

    function _pool(address a, address b, uint160 sqrtP, int256 liq) internal returns (PoolKey memory k) {
        (address c0, address c1) = a < b ? (a, b) : (b, a);
        k = PoolKey(Currency.wrap(c0), Currency.wrap(c1), 3000, 60, IHooks(address(0)));
        pm.initialize(k, sqrtP);
        lp.modifyLiquidity{ value: c0 == address(0) ? 1e27 : 0 }(
            k, ModifyLiquidityParams(TickMath.minUsableTick(60), TickMath.maxUsableTick(60), liq, 0), ""
        );
    }

    function _swapHypeIn(PoolKey memory k, uint256 amt) internal {
        sw.swap{ value: amt }(k, SwapParams(true, -int256(amt), TickMath.MIN_SQRT_PRICE + 1), PoolSwapTest.TestSettings(false, false), "");
    }

    function _near(uint256 a, uint256 b, uint256 bps) internal pure returns (bool) {
        uint256 d = a > b ? a - b : b - a;
        return d * 10_000 <= b * bps;
    }

    // ------------------------------------------------------------------ pricing

    function test_spot_prices_no_keeper() public view {
        (uint256 h, uint8 s1) = pr.stockUsd(address(whype));
        (uint256 s, uint8 s2) = pr.stockUsd(address(stock));
        assertEq(s1, 3);
        assertEq(s2, 3);
        assertTrue(_near(h, 25e18, 10), "HYPE ~ $25 from the native/USDC pool");
        assertTrue(_near(s, 100e18, 10), "8-dp stock ~ $100 via HYPE");
    }

    function test_depth_from_primary_pool() public view {
        assertTrue(_near(pr.refLiquidityUsd(address(whype)), 50_000, 50), "25K USDC in range -> ~$50K");
        assertTrue(_near(pr.refLiquidityUsd(address(stock)), 50_000, 50), "1000 HYPE x $25 x 2");
        assertGt(pr.legDepthUsd(address(stock), true), 5_000, "secondary deep enough to cross-check");
    }

    // ------------------------------------------------------------------ guards

    function test_cross_check_reverts_when_pools_disagree() public {
        _swapHypeIn(hypeStock, 100e18); // primary moves ~20%; secondary does not
        vm.expectRevert(COURPriceReaderV4.PriceDeviation.selector);
        pr.stockUsd(address(stock));
    }

    function test_owner_turns_cross_check_off() public {
        vm.prank(owner);
        pr.setCrossCheck(address(stock), false); // e.g. the 2nd pool was abandoned
        _swapHypeIn(hypeStock, 100e18);
        (uint256 s,) = pr.stockUsd(address(stock)); // priced from the moved primary, no revert
        assertGt(s, 100e18);
    }

    function test_cross_check_fails_closed_when_secondary_unpriceable() public {
        vm.prank(owner);
        pr.setFrozen(address(whype), true); // the stock's secondary is USDC-quoted, but the primary is HYPE-quoted
        vm.expectRevert(COURPriceReaderV4.Frozen.selector);
        pr.stockUsd(address(stock));
        vm.prank(owner);
        pr.setFrozen(address(whype), false);
        vm.prank(owner);
        pr.setRoute(address(stock), hypeStock, address(0), none, address(0), 300);
        vm.prank(owner);
        vm.expectRevert(COURPriceReaderV4.BadParams.selector);
        pr.setCrossCheck(address(stock), true);
    }

    function test_frozen_reverts_and_unfreezes() public {
        vm.prank(owner);
        pr.setFrozen(address(stock), true);
        vm.expectRevert(COURPriceReaderV4.Frozen.selector);
        pr.stockUsd(address(stock));
        vm.prank(owner);
        pr.setFrozen(address(stock), false);
        pr.stockUsd(address(stock));
    }

    function test_unconfigured_asset() public {
        MockERC20 x = new MockERC20("X", "X", 18);
        assertEq(pr.refLiquidityUsd(address(x)), 0);
        vm.expectRevert(COURPriceReaderV4.NotConfigured.selector);
        pr.stockUsd(address(x));
    }

    function test_setRoute_rejects_wrong_pool_and_derives_orientation() public {
        vm.startPrank(owner);
        vm.expectRevert(COURPriceReaderV4.BadParams.selector);
        pr.setRoute(address(stock), hypeUsdc, address(usdc), none, address(0), 300); // pool lacks the stock
        vm.expectRevert(COURPriceReaderV4.BadParams.selector);
        pr.setRoute(address(stock), hypeStock, address(usdc), none, address(0), 300); // wrong quote
        vm.expectRevert(COURPriceReaderV4.BadParams.selector);
        pr.setRoute(address(stock), hypeStock, address(0), none, address(0), 0); // bad tolerance
        vm.stopPrank();
        COURPriceReaderV4.Route memory r = pr.routeOf(address(stock));
        assertFalse(r.primary.assetIs0, "stock is currency1 of HYPE/stock");
    }

    function test_only_owner_admin() public {
        vm.expectRevert();
        pr.setFrozen(address(stock), true);
        vm.expectRevert();
        pr.setRoute(address(stock), hypeStock, address(0), none, address(0), 300);
    }

    // ---------------------------------------------------------- manipulation (accepted risk: measured)

    /// owner accepted: a big swap in the launch tx moves the launch price. This measures by how much.
    function test_big_swap_moves_the_spot_price_report() public {
        vm.prank(owner);
        pr.setRoute(address(stock), hypeStock, address(0), none, address(0), 300); // no cross-check
        (uint256 p0,) = pr.stockUsd(address(stock));
        uint256[3] memory sizes = [uint256(10e18), 100e18, 1000e18]; // ~1%, 10%, 100% of the HYPE side
        for (uint256 i; i < 3; ++i) {
            _swapHypeIn(hypeStock, sizes[i]);
            (uint256 p1,) = pr.stockUsd(address(stock));
            emit log_named_uint("HYPE swapped in, cumulative step (whole)", sizes[i] / 1e18);
            emit log_named_uint("price change vs start (bps)", ((p1 - p0) * 10_000) / p0);
        }
    }

    // ------------------------------------------------------------- external source (HyperCore later)

    function test_external_source_fresh_stale_and_deviation() public {
        vm.warp(1_800_000_000);
        MockSource src = new MockSource();
        vm.prank(owner);
        pr.setExternalSource(address(whype), address(src), 600);
        src.set(address(whype), 25.2e18, block.timestamp);
        (uint256 p, uint8 s) = pr.stockUsd(address(whype));
        assertEq(p, 25.2e18);
        assertEq(s, 4);
        src.set(address(whype), 25e18, block.timestamp - 601);
        vm.expectRevert(COURPriceReaderV4.PriceStale.selector);
        pr.stockUsd(address(whype));
        src.set(address(whype), 27e18, block.timestamp); // +8% vs the pool
        vm.expectRevert(COURPriceReaderV4.PriceDeviation.selector);
        pr.stockUsd(address(whype));
        vm.prank(owner);
        pr.setExternalSource(address(whype), address(0), 0); // back to spot
        (, s) = pr.stockUsd(address(whype));
        assertEq(s, 3);
    }

    receive() external payable { }
}
