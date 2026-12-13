// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IERC20Metadata } from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { SwapParams } from "v4-core/types/PoolOperation.sol";
import { PoolSwapTest } from "v4-core/test/PoolSwapTest.sol";

import { DeployElysiumV4 } from "../../script/elysium/DeployElysiumV4.s.sol";
import { COURPriceReaderV4 } from "../../src/elysium/COURPriceReaderV4.sol";
import { ICOURFactory } from "../../src/interfaces/ICOURFactory.sol";
import { ICOURCurve } from "../../src/interfaces/ICOURCurve.sol";
import { TokenConfig } from "../../src/types/TokenConfig.sol";

/// @notice Elysium (99901) fork, v4 SPOT reader (no keeper): deploy the full set, then launch → buy →
///         sell with EVERY configured pair; graduate on WHYPE (18 dp) and EQNVDA (8 dp); and MEASURE
///         how much a big swap right before a launch moves that launch's price (owner-accepted risk).
///         Skips cleanly without ELY_RPC_URL.
contract ElysiumV4ForkTest is Test {
    uint256 constant DEV_PK = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80; // anvil #0, fork only
    address dev;
    address alice = makeAddr("alice");
    DeployElysiumV4.Out o;
    address[] assets;
    string[] syms;
    uint256 clock;
    bool on;

    function setUp() public {
        string memory rpc = vm.envOr("ELY_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        on = true;
        clock = block.timestamp;
        dev = vm.addr(DEV_PK);
        vm.deal(dev, 100 ether);
        vm.setEnv("DEPLOYER_PK", vm.toString(DEV_PK));
        vm.setEnv("TREASURY", vm.toString(dev));
        // minRefLiqUsd comes from script/config/elysium.json (5000), exactly as the real deploy
        vm.setEnv("ENABLE_PAIRS", "true");
        vm.setEnv("DEPLOY_OUT", "deployments/99901-forktest.json");
        DeployElysiumV4 s = new DeployElysiumV4();
        o = s.run();
        string memory pj = vm.readFile("script/config/elysium-pairs.json");
        uint256 n;
        while (vm.keyExistsJson(pj, string.concat(".routes[", vm.toString(n), "]"))) {
            assets.push(vm.parseJsonAddress(pj, string.concat(".routes[", vm.toString(n), "].asset")));
            syms.push(vm.parseJsonString(pj, string.concat(".routes[", vm.toString(n), "].symbol")));
            n++;
        }
    }

    function _tick(uint256 s) internal {
        clock += s;
        vm.warp(clock);
        vm.roll(block.number + s);
    }

    function _launch(address stock, string memory sym) internal returns (address token, address curve) {
        vm.prank(dev);
        (token, curve) = o.factory.createToken(
            ICOURFactory.CreateParams({
                name: string.concat("Fork ", sym), symbol: "FRK", metadataURI: "ipfs://fork", stock: stock,
                creatorFeeBps: 100, creatorMode: 0, feeRecipient: dev, initialBuyStock: 0, minInitialTokens: 0,
                salt: keccak256(abi.encode(sym, clock, gasleft()))
            })
        );
    }

    function _find(string memory sym) internal view returns (address) {
        for (uint256 i; i < assets.length; ++i) if (keccak256(bytes(syms[i])) == keccak256(bytes(sym))) return assets[i];
        revert("asset");
    }

    function test_every_pair_prices_launches_trades() public {
        if (!on) return;
        for (uint256 i; i < assets.length; ++i) {
            address a = assets[i];
            (uint256 px,) = o.reader.stockUsd(a);
            uint256 depth = o.reader.refLiquidityUsd(a);
            emit log_named_string("pair", syms[i]);
            emit log_named_decimal_uint("  priceUsd", px, 18);
            emit log_named_uint("  depthUsd", depth);
            assertGt(px, 0);
            assertGe(depth, 5000, "depth >= minRefLiq");
            (address token, address curve) = _launch(a, syms[i]);
            _tick(6); // past the 5 s anti-snipe window
            uint8 d = IERC20Metadata(a).decimals();
            uint256 inAmt = (10 ** d) * 50 / (px / 1e18 + 1); // ≈ $50 of the pair asset
            if (inAmt == 0) inAmt = 10 ** d;
            deal(a, alice, inAmt);
            vm.startPrank(alice);
            IERC20(a).approve(address(o.router), inAmt);
            uint256 got = o.router.buy(token, inAmt, 0, clock + 60);
            assertGt(got, 0, "bought");
            IERC20(token).approve(address(o.router), got / 2);
            uint256 back = o.router.sell(token, got / 2, 0, clock + 60);
            vm.stopPrank();
            assertGt(back, 0, "sold");
            assertEq(o.factory.curveOf(token), curve);
        }
    }

    function test_graduation_hype_and_8dp_stock() public {
        if (!on) return;
        _graduate(_find("WHYPE"), "WHYPE"); // 18 dp
        _graduate(_find("EQNVDA"), "EQNVDA"); // 8 dp
    }

    function _graduate(address a, string memory sym) internal {
        (address token, address curve) = _launch(a, sym);
        _tick(6);
        (uint256 px,) = o.reader.stockUsd(a);
        uint8 d = IERC20Metadata(a).decimals();
        uint256 big = (10 ** d) * 200_000 / (px / 1e18 + 1); // ≫ $60K graduation target; the curve refunds the rest
        deal(a, alice, big);
        vm.startPrank(alice);
        IERC20(a).approve(curve, big);
        ICOURCurve(curve).buy(big, 0, alice, clock + 60);
        vm.stopPrank();
        assertTrue(ICOURCurve(curve).graduated(), string.concat("graduated: ", sym));
        deal(a, alice, (10 ** d) * 20 / (px / 1e18 + 1) + 1);
        vm.startPrank(alice);
        IERC20(a).approve(address(o.router), type(uint256).max);
        assertGt(o.router.buy(token, IERC20(a).balanceOf(alice), 0, clock + 60), 0, "pool buy after graduation");
        vm.stopPrank();
    }

    /// accepted risk, MEASURED: big swaps in the real KNTQ/HYPE pool right before a launch. KNTQ has a
    /// second deep pool, so the cross-check refuses the launch beyond maxDevBps (3%); below that the
    /// launch uses the moved spot. Logs the price move and the curve size for each swap.
    function test_big_swap_effect_deep_pool_KNTQ() public {
        if (!on) return;
        address kntq = _find("KNTQ");
        IPoolManager pm = o.reader.poolManager();
        PoolSwapTest sw = new PoolSwapTest(pm);
        PoolKey memory k = PoolKey(Currency.wrap(address(0)), Currency.wrap(kntq), 3000, 60, IHooks(address(0)));
        (uint256 p0,) = o.reader.stockUsd(kntq);
        emit log_named_decimal_uint("KNTQ price before (USD)", p0, 18);
        uint256[4] memory hypeIn = [uint256(10 ether), 100 ether, 500 ether, 2000 ether];
        vm.deal(address(this), 100_000 ether);
        uint256 snap = vm.snapshotState();
        for (uint256 i; i < 4; ++i) {
            vm.revertToState(snap);
            sw.swap{ value: hypeIn[i] }(k, SwapParams(true, -int256(hypeIn[i]), TickMath.MIN_SQRT_PRICE + 1), PoolSwapTest.TestSettings(false, false), "");
            emit log_named_uint("HYPE swapped in (whole)", hypeIn[i] / 1e18);
            try o.reader.stockUsd(kntq) returns (uint256 p1, uint8) {
                emit log_named_uint("  KNTQ launch price move (bps)", ((p1 > p0 ? p1 - p0 : p0 - p1) * 10_000) / p0);
                (, address curve) = _launch(kntq, "MOVED");
                TokenConfig memory cfg = ICOURCurve(curve).config();
                emit log_named_uint("  curve vS0 (raw KNTQ)", cfg.vS0);
            } catch {
                emit log_string("  launch REFUSED (cross-check > 3% vs the second KNTQ pool)");
            }
        }
    }

    /// same question for the 8 thin EQ pools without a second pool (EQTSLA ~ $6.7K): their pools sit
    /// behind dynamic-fee hooks, so the effect is computed from the measured depth (x*y model).
    function test_big_swap_effect_thin_pool_EQTSLA() public {
        if (!on) return;
        address eq = _find("EQTSLA");
        uint256 depth = o.reader.refLiquidityUsd(eq);
        emit log_named_uint("EQTSLA depth (USD)", depth);
        uint256 reserve = depth / 2;
        uint256[3] memory usdIn = [uint256(100), 1000, 5000];
        for (uint256 i; i < 3; ++i) {
            uint256 bps = (((reserve + usdIn[i]) ** 2) * 10_000) / (reserve ** 2) - 10_000;
            emit log_named_uint("USDC swapped in (USD)", usdIn[i]);
            emit log_named_uint("  est. EQTSLA price move (bps)", bps);
        }
    }

    receive() external payable { }
}
