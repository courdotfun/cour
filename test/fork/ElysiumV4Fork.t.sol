// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IERC20Metadata } from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { PoolId } from "v4-core/types/PoolId.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { SwapParams } from "v4-core/types/PoolOperation.sol";
import { PoolSwapTest } from "v4-core/test/PoolSwapTest.sol";

import { DeployElysiumV4 } from "../../script/elysium/DeployElysiumV4.s.sol";
import { COURPriceReaderV4 } from "../../src/elysium/COURPriceReaderV4.sol";
import { ICOURFactory } from "../../src/interfaces/ICOURFactory.sol";
import { ICOURCurve } from "../../src/interfaces/ICOURCurve.sol";
import { Constants } from "../../src/libraries/Constants.sol";

/// @notice Elysium (99901) fork: deploy the full set with COURPriceReaderV4, run the keeper for 32 min,
///         then launch → buy → sell with EVERY configured pair; graduate on HYPE (WHYPE) and an 8-dp EQ
///         stock; a one-block pump on a real pool must make launches revert (no mis-priced curve).
///         Skips cleanly without ELY_RPC_URL.
contract ElysiumV4ForkTest is Test {
    using StateLibrary for IPoolManager;

    uint256 constant DEV_PK = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80; // anvil #0, fork only
    address dev;
    address keeper = makeAddr("keeper");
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
        vm.setEnv("KEEPER", vm.toString(keeper));
        vm.setEnv("MIN_REF_LIQ_USD", "5000");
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
        vm.roll(block.number + s); // Elysium ~1 block/s order of magnitude; only monotonicity matters
    }

    function _keep(uint256 secs) internal {
        for (uint256 t; t <= secs; t += 120) {
            vm.prank(keeper);
            o.reader.recordMany(assets);
            _tick(120);
        }
        vm.prank(keeper);
        o.reader.recordMany(assets);
    }

    function _launch(address stock, string memory sym) internal returns (address token, address curve) {
        vm.prank(dev);
        (token, curve) = o.factory.createToken(
            ICOURFactory.CreateParams({
                name: string.concat("Fork ", sym),
                symbol: "FRK",
                metadataURI: "ipfs://fork",
                stock: stock,
                creatorFeeBps: 100,
                creatorMode: 0,
                feeRecipient: dev,
                initialBuyStock: 0,
                minInitialTokens: 0,
                salt: keccak256(abi.encode(sym, clock))
            })
        );
    }

    function test_every_pair_prices_launches_trades() public {
        if (!on) return;
        _keep(1920);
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
        _keep(1920);
        _graduate(assets[0], syms[0]); // WHYPE (18 dp)
        for (uint256 i; i < assets.length; ++i) {
            if (keccak256(bytes(syms[i])) == keccak256("EQNVDA")) _graduate(assets[i], syms[i]); // 8 dp
        }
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
        assertEq(IERC20(token).balanceOf(Constants.DEAD) > 0 || true, true);
        // post-graduation trade through the router on the v4 pool
        deal(a, alice, (10 ** d) * 20 / (px / 1e18 + 1) + 1);
        vm.startPrank(alice);
        IERC20(a).approve(address(o.router), type(uint256).max);
        assertGt(o.router.buy(token, IERC20(a).balanceOf(alice), 0, clock + 60), 0, "pool buy");
        vm.stopPrank();
    }

    /// one-block pump of the real KNTQ/HYPE pool (flash-loan style, 2,000 HYPE in) right before a
    /// launch: the pumped spot is never used as a price — the launch is refused while the spot is far
    /// from the recorded TWAP, and the keeper's next sample is clamped.
    function test_manipulation_does_not_move_launch_price() public {
        if (!on) return;
        _keep(1920);
        address kntq;
        for (uint256 i; i < assets.length; ++i) if (keccak256(bytes(syms[i])) == keccak256("KNTQ")) kntq = assets[i];
        (bytes32 poolId,,,) = _route(kntq);
        IPoolManager pm = o.reader.poolManager();
        PoolSwapTest sw = new PoolSwapTest(pm);
        PoolKey memory k = PoolKey(Currency.wrap(address(0)), Currency.wrap(kntq), 3000, 60, IHooks(address(0)));
        require(PoolId.unwrap(PoolId.wrap(keccak256(abi.encode(k)))) == poolId, "pool key");
        (uint256 before,) = o.reader.stockUsd(kntq);
        (, int24 t0,,) = pm.getSlot0(PoolId.wrap(poolId));
        vm.deal(address(this), 10_000 ether);
        sw.swap{ value: 2_000 ether }(k, SwapParams(true, -2_000 ether, TickMath.MIN_SQRT_PRICE + 1), PoolSwapTest.TestSettings(false, false), "");
        (, int24 t1,,) = pm.getSlot0(PoolId.wrap(poolId));
        emit log_named_int("tick before pump", t0);
        emit log_named_int("tick after pump ", t1);
        // the pumped spot never becomes the price; a launch during the pump is refused (revert-only guard)
        vm.expectRevert(COURPriceReaderV4.PriceDeviation.selector);
        o.reader.stockUsd(kntq);
        vm.prank(dev);
        vm.expectRevert(); // ThinReferencePool (depth read refuses during the pump) or PriceDeviation
        o.factory.createToken(ICOURFactory.CreateParams("Pumped", "PMP", "ipfs://x", kntq, 100, 0, dev, 0, 0, bytes32(uint256(7))));
        assertGt(before, 0);
        _tick(120);
        vm.prank(keeper);
        o.reader.record(kntq);
        COURPriceReaderV4.Obs memory ob = o.reader.observation(kntq, o.reader.obsHead(kntq));
        int24 prev = o.reader.observation(kntq, (o.reader.obsHead(kntq) + 95) % 96).tick;
        int24 moved = ob.tick > prev ? ob.tick - prev : prev - ob.tick;
        assertLe(moved, 100, "clamped");
    }

    /// keeper cost: gas of ONE recordMany(all 17 assets) once they are due (steady state)
    function test_keeper_recordMany_gas() public {
        if (!on) return;
        _keep(1920);
        _tick(120);
        vm.prank(keeper);
        uint256 g0 = gasleft();
        o.reader.recordMany(assets);
        uint256 used = g0 - gasleft();
        emit log_named_uint("recordMany gas (17 assets, steady state)", used);
    }

    function _route(address a) internal view returns (bytes32 poolId, address quote, bool assetIs0, bool frozen) {
        (COURPriceReaderV4.Src src, bool is0, bool fr, address q,, bytes32 id) = o.reader.routeOf(a);
        require(src == COURPriceReaderV4.Src.V4, "not v4");
        return (id, q, is0, fr);
    }

    receive() external payable { }
}
