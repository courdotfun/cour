// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Vm } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { FixedPointMathLib } from "solady/utils/FixedPointMathLib.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IUnlockCallback } from "v4-core/interfaces/callback/IUnlockCallback.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { ModifyLiquidityParams, SwapParams } from "v4-core/types/PoolOperation.sol";
import { BalanceDelta } from "v4-core/types/BalanceDelta.sol";

import { COURFactory } from "../../src/COURFactory.sol";
import { COURFeeVault } from "../../src/COURFeeVault.sol";
import { COURHook } from "../../src/COURHook.sol";
import { Errors } from "../../src/libraries/Errors.sol";
import { ForkBase } from "../utils/ForkBase.sol";
import { MockERC20, MockFeeOnTransfer } from "../utils/Mocks.sol";

contract CoreForkTest is ForkBase, IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    address constant KNTQ = 0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0;
    address constant EQNVDA = 0x5CeFf5C7316067b81B537a9aE011d6882f0A558A;

    uint8 internal cbMode; // unlockCallback: 0 add liquidity, 1 donate, 2 exact-output swap, 3 binding limit, 4 narrow LP
    PoolKey internal cbKey;
    int24 internal cbLo;
    int24 internal cbHi;
    int256 internal cbLiq;

    // ================================================================ launch: pricing + curve shape

    function test_launch_usdPriced_WHYPE_start4k_grad79pct() public {
        if (!on) return;
        vm.recordLogs();
        (address token, PoolKey memory key) = _launch(L(WHYPE, 100, 0, 0, 0, true));
        (uint256 startMcQuote, bool priced) = _launchedInfo(vm.getRecordedLogs());
        (, uint256 px,) = reader.tryUsd(WHYPE);
        uint256 mcUsd = startMcQuote * px / 1e36;
        assertTrue(priced, "WHYPE is USD-priced");
        assertGe(mcUsd, 3_999, "start MC >= $4K");
        assertLe(mcUsd, 4_001, "start MC ~ $4K");
        COURHook.PoolState memory s = _state(token);
        assertApproxEqAbs(s.curveTokens * 10_000 / S, 7946, 1, "curve = 79.46 % of supply");
        assertEq(_sqrtP(key), s.sqrtStart, "pool starts at P_start");
        assertEq(IERC20(token).totalSupply(), S, "fixed supply");
    }

    function test_launch_unpricedQuotes_6and18decimals_trade() public {
        if (!on) return;
        uint8[2] memory decs = [uint8(6), uint8(18)];
        for (uint256 i; i < 2; ++i) {
            MockERC20 q = new MockERC20("Q", "Q", decs[i]);
            uint256 one = 10 ** decs[i];
            q.mint(creator, 1e12 * one);
            q.mint(bob, 1e12 * one);
            vm.recordLogs();
            (address token, PoolKey memory key) = _launch(L(address(q), 500, 0, 0, 4_000 * one, i == 0));
            (uint256 mc, bool priced) = _launchedInfo(vm.getRecordedLogs());
            assertFalse(priced, "no USD route -> unpriced");
            assertEq(mc, 4_000 * one, "creator start MC in quote units");
            vm.warp(vm.getBlockTimestamp() + 10);
            uint256 got = _buy(bob, key, token, 500 * one);
            assertGt(got, 0);
            assertGt(_sell(bob, key, token, got), 0);
            _buy(bob, key, token, 50_000 * one); // graduates
            assertTrue(hook.graduated(token));
        }
    }

    // ================================================================ quote-asset rules

    function test_quoteRules() public {
        if (!on) return;
        MockERC20 d5 = new MockERC20("D5", "D5", 5);
        MockERC20 d19 = new MockERC20("D19", "D19", 19);
        MockFeeOnTransfer fot = new MockFeeOnTransfer();
        fot.mint(creator, 1e24);
        _expectLaunchRevert(address(d5), 0, Errors.QuoteInvalid.selector);
        _expectLaunchRevert(address(d19), 0, Errors.QuoteInvalid.selector);
        _expectLaunchRevert(makeAddr("eoa"), 0, Errors.QuoteInvalid.selector);
        _expectLaunchRevert(address(fot), 1e21, Errors.QuoteTransferMismatch.selector);
        _expectLaunchRevert(WHYPE, 1e21, Errors.StartMcNotAllowed.selector); // priced: no override
        MockERC20 q = new MockERC20("Q", "Q", 18);
        q.mint(creator, 1e30);
        _expectLaunchRevert(address(q), 1, Errors.BadCurve.selector); // below the precision floor
        vm.prank(owner);
        factory.setQuoteDenied(address(q), true);
        _expectLaunchRevert(address(q), 1e21, Errors.QuoteDenied.selector);
        vm.startPrank(owner);
        factory.setQuoteDenied(address(q), false);
        factory.setCustomQuoteEnabled(false);
        vm.stopPrank();
        _expectLaunchRevert(address(q), 1e21, Errors.QuoteNotAllowed.selector);
        vm.prank(owner);
        factory.setQuoteCurated(address(q), true);
        (address token,) = _launch(L(address(q), 100, 0, 0, 1e21, true)); // curated passes
        _expectLaunchRevert(token, 1e21, Errors.QuoteInvalid.selector); // a COUR token is never a quote
        vm.prank(owner);
        factory.setLaunchesPaused(true);
        _expectLaunchRevert(address(q), 1e21, Errors.LaunchesPaused.selector);
    }

    function test_launchParamRules() public {
        if (!on) return;
        vm.startPrank(creator);
        IERC20(WHYPE).approve(address(factory), type(uint256).max);
        vm.expectRevert(Errors.FeeOutOfRange.selector);
        factory.createToken(_params(WHYPE, 99, 0, 0, 0));
        vm.expectRevert(Errors.FeeOutOfRange.selector);
        factory.createToken(_params(WHYPE, 1001, 0, 0, 0));
        vm.expectRevert(Errors.WrongMode.selector);
        factory.createToken(_params(WHYPE, 100, 4, 0, 0));
        vm.stopPrank();
        vm.expectRevert(); // only the owner gates launches
        factory.setLaunchesPaused(true);
    }

    // ================================================================ initial buy

    function test_initialBuy_feeYes_taxNo_cap() public {
        if (!on) return;
        uint256 b = IERC20(WHYPE).balanceOf(creator);
        (address token,) = _launch(L(WHYPE, 1000, 0, 50 ether, 0, true)); // same second as the launch
        assertEq(b - IERC20(WHYPE).balanceOf(creator), 50 ether, "initial buy fully used");
        assertGt(IERC20(token).balanceOf(creator), 0, "tokens to the fee recipient");
        assertEq(_claims(address(vault), WHYPE), 5 ether, "10 % fee, no anti-snipe tax");
        // > 50 % of the supply (but below graduation) → refused
        vm.startPrank(creator);
        vm.expectRevert(Errors.InitialBuyTooLarge.selector);
        factory.createToken(_params(WHYPE, 100, 0, 140 ether, 0));
        vm.stopPrank();
        // a graduating initial buy → refused by the hook (wrapped)
        vm.startPrank(creator);
        vm.expectRevert();
        factory.createToken(_params(WHYPE, 100, 0, 10_000 ether, 0));
        vm.stopPrank();
    }

    // ================================================================ curve-phase protections

    function test_curvePhase_noLiquidity_noDonate_noExactOut_noForeignInit() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 100, 0, 0, 0, true));
        cbKey = key;
        cbMode = 0;
        assertTrue(_cbReverts(Errors.CurvePhase.selector), "third-party liquidity refused");
        cbMode = 1;
        assertTrue(_cbReverts(Errors.CurvePhase.selector), "donate refused");
        cbMode = 2;
        assertTrue(_cbReverts(Errors.ExactOutputNotSupported.selector), "exact output refused");
        // nobody else can create a pool with this hook
        PoolKey memory other = PoolKey(Currency.wrap(address(0)), Currency.wrap(token), 0, 60, IHooks(address(hook)));
        vm.expectRevert();
        PM.initialize(other, TickMath.getSqrtPriceAtTick(0));
        // after graduation: third-party liquidity is welcome
        vm.warp(vm.getBlockTimestamp() + 10);
        _buy(bob, key, token, 2_000 ether);
        cbMode = 0;
        deal(token, address(this), 1e24);
        IERC20(token).approve(address(PM), type(uint256).max);
        PM.unlock(abi.encode(true));
    }

    function test_clamp_freeSellAtStartIsReverted() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 100, 0, 1 ether, 0, false));
        vm.warp(vm.getBlockTimestamp() + 10);
        uint256 creatorTokens = IERC20(token).balanceOf(creator);
        _sell(creator, key, token, creatorTokens); // sells everything back (rounding leaves it a hair above)
        // nothing left to buy back: another "sell" consumes 0 and would move the price for free → clamped
        deal(token, alice, 1e21);
        vm.prank(alice);
        IERC20(token).approve(PERMIT2, type(uint256).max);
        _sell(alice, key, token, 1e21);
        assertEq(_sqrtP(key), _state(token).sqrtStart, "clamped to P_start");
        assertGe(IERC20(token).balanceOf(alice), 1e21 - 1e9, "nothing (but rounding dust) was taken");
    }

    // ================================================================ modes + claims + buyback

    function test_mode_creator_and_platform_claims() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 1000, 0, 0, 0, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        _buy(bob, key, token, 100 ether);
        uint256 owed = vault.tokenData(token).creatorOwed;
        assertEq(owed, 8 ether, "80 % of 10 ether");
        uint256 b = IERC20(WHYPE).balanceOf(creator);
        vm.prank(creator);
        vault.claim(token);
        assertEq(IERC20(WHYPE).balanceOf(creator) - b, owed, "creator paid in WHYPE");
        vm.expectRevert(Errors.OnlyRecipient.selector);
        vault.claim(token);
        uint256 t = IERC20(WHYPE).balanceOf(treasury);
        vault.claimPlatform(WHYPE);
        assertEq(IERC20(WHYPE).balanceOf(treasury) - t, 2 ether, "20 % to the treasury");
        assertEq(_claims(address(vault), WHYPE), 0, "all claims redeemed");
    }

    function test_mode_holders_dividends() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 1000, 1, 0, 0, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        _buy(alice, key, token, 50 ether); // no eligible holder yet → creator bucket (folded next block)
        vm.roll(block.number + 1);
        _buy(bob, key, token, 50 ether); // alice and bob hold at the next block → both share bob's fee
        vm.roll(block.number + 1);
        uint256 pa = vault.pendingHolder(token, alice);
        assertGt(pa, 0, "alice earns from later volume");
        uint256 b = IERC20(WHYPE).balanceOf(alice);
        vm.prank(alice);
        vault.claimHolder(token);
        assertEq(IERC20(WHYPE).balanceOf(alice) - b, pa, "holder paid");
        assertEq(vault.pendingHolder(token, address(hook)), 0, "hook (unsold supply) never earns");
        assertEq(vault.pendingHolder(token, address(PM)), 0, "PoolManager never earns");
        // self-transfer does not create dividends
        uint256 before = vault.pendingHolder(token, bob);
        uint256 bobBal = IERC20(token).balanceOf(bob);
        vm.prank(bob);
        IERC20(token).transfer(bob, bobBal);
        assertEq(vault.pendingHolder(token, bob), before, "self-transfer neutral");
        // over-spending reverts with the standard ERC-20 error (wallet-friendly), not a panic
        vm.expectRevert(abi.encodeWithSignature("ERC20InsufficientBalance(address,uint256,uint256)", carol, 0, 1));
        vm.prank(carol);
        IERC20(token).transfer(alice, 1);
    }

    function test_mode_buyback_guards_bothPhases() public {
        if (!on) return;
        for (uint8 m = 2; m <= 3; ++m) {
            (address token, PoolKey memory key) = _launch(L(WHYPE, 1000, m, 0, 0, true));
            vm.warp(vm.getBlockTimestamp() + 10);
            _buy(bob, key, token, 200 ether); // 20 WHYPE fee → 16 WHYPE buyback budget
            uint256 minBb = vault.tokenData(token).minBuyback;
            vm.startPrank(creator);
            vm.expectRevert(Errors.BuybackTooSmall.selector);
            vault.executeBuyback(token, minBb - 1, 0);
            vm.expectRevert(Errors.TwapWindowNotReady.selector);
            vault.executeBuyback(token, minBb, 0);
            vm.stopPrank();
            _settleTwap(key, token);
            vm.startPrank(creator);
            vm.expectRevert(Errors.BuybackTooLarge.selector);
            vault.executeBuyback(token, 16 ether, 0); // > 2 % of the curve's quote reserve
            address to = m == 2 ? creator : DEAD;
            uint256 tb = IERC20(token).balanceOf(to);
            (uint256 used, uint256 out) = vault.executeBuyback(token, minBb, 0);
            vm.stopPrank();
            assertEq(used, minBb);
            assertEq(IERC20(token).balanceOf(to) - tb, out, m == 2 ? "tokens to creator" : "tokens burned");
            // pool phase too
            _buy(carol, key, token, 3_000 ether);
            assertTrue(hook.graduated(token));
            _settleTwap(key, token);
            uint256 minPool = vault.tokenData(token).minBuyback;
            vm.prank(creator);
            vault.executeBuyback(token, minPool, 0);
        }
    }

    // ================================================================ real Elysium quote assets

    function test_realQuotes_KNTQ_EQNVDA_USDC() public {
        if (!on) return;
        address[3] memory qs = [KNTQ, EQNVDA, USDC];
        for (uint256 i; i < qs.length; ++i) {
            uint8 dec = MockERC20(qs[i]).decimals();
            uint256 one = 10 ** dec;
            try this.dealExt(qs[i], creator, 1e9 * one) { }
            catch {
                emit log_named_address("deal() unsupported, skipped", qs[i]);
                continue;
            }
            this.dealExt(qs[i], bob, 1e9 * one);
            (address token, PoolKey memory key) = _launch(L(qs[i], 200, 0, 0, qs[i] == USDC ? 0 : 4_000 * one, i % 2 == 0));
            vm.warp(vm.getBlockTimestamp() + 10);
            uint256 got = _buy(bob, key, token, 100 * one);
            assertGt(got, 0);
            assertGt(_sell(bob, key, token, got / 2), 0);
            _buy(bob, key, token, 100_000 * one);
            assertTrue(hook.graduated(token), "graduates in this quote");
            emit log_named_uint("graduated, quote decimals", dec);
        }
    }

    function dealExt(address t, address to, uint256 amt) external {
        deal(t, to, amt);
        require(IERC20(t).balanceOf(to) == amt, "deal");
    }

    // ================================================================ fuzz: random trading keeps the invariants

    /// forge-config: default.fuzz.runs = 24
    function testFuzz_tradeSequence_invariants(uint256 seed) public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 250, 0, 0, 0, seed % 2 == 0));
        vm.warp(vm.getBlockTimestamp() + 10);
        COURHook.PoolState memory s0 = _state(token);
        address[3] memory us = [alice, bob, carol];
        uint256 feesSeen;
        for (uint256 i; i < 12; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            address u = us[seed % 3];
            uint256 c0 = _claims(address(vault), WHYPE);
            if (seed % 5 < 3 || IERC20(token).balanceOf(u) == 0) {
                _buy(u, key, token, 1e15 + (seed >> 8) % 400 ether);
            } else {
                _sell(u, key, token, 1 + (seed >> 8) % IERC20(token).balanceOf(u));
            }
            feesSeen += _claims(address(vault), WHYPE) - c0;
            COURHook.PoolState memory s = _state(token);
            uint160 p = _sqrtP(key);
            if (s.phase == COURHook.Phase.CURVE) {
                bool inRange = s.tokenIsZero ? (p >= s0.sqrtStart && p < s0.sqrtGrad) : (p <= s0.sqrtStart && p > s0.sqrtGrad);
                assertTrue(inRange, "curve price stays in [P_start, P_grad)");
            }
            // supply conservation: every token is with a user, the hook, the PoolManager or 0x…dEaD
            uint256 sum = IERC20(token).balanceOf(address(hook)) + IERC20(token).balanceOf(address(PM))
                + IERC20(token).balanceOf(DEAD) + IERC20(token).balanceOf(alice) + IERC20(token).balanceOf(bob)
                + IERC20(token).balanceOf(carol);
            assertEq(sum, S, "supply conserved");
        }
        COURFeeVault.TokenData memory td = vault.tokenData(token);
        assertLe(td.creatorOwed + vault.platformOwed(WHYPE), _claims(address(vault), WHYPE), "owed <= claims");
        assertGe(feesSeen, td.creatorOwed, "creator owed <= fees");
    }

    // ================================================================ fixes after the internal audit

    /// D-C: a buy with a non-extreme price limit is refused (fee/tax must never be charged on unfilled input)
    function test_buyWithBindingPriceLimitReverts() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 100, 0, 0, 0, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        cbKey = key;
        cbMode = 3;
        assertTrue(_cbReverts(Errors.PriceLimitNotSupported.selector), "binding limit refused");
        _buy(bob, key, token, 1 ether); // the official router (extreme limit) works
    }

    /// fail closed: WHYPE has a route; if it cannot be priced the launch reverts (never "unpriced")
    function test_launch_failClosed_whenRouteCannotPrice() public {
        if (!on) return;
        vm.prank(owner);
        reader.setFrozen(WHYPE, true);
        vm.startPrank(creator);
        IERC20(WHYPE).approve(address(factory), type(uint256).max);
        vm.expectRevert(Errors.QuotePriceUnavailable.selector);
        factory.createToken(_params(WHYPE, 100, 0, 0, 1e21)); // even with a creator start MC
        vm.stopPrank();
    }

    /// USDC is priced at $1: start MC = $4,000 exactly, the creator cannot override it
    function test_usdcPricedAtOneDollar() public {
        if (!on) return;
        this.dealExt(USDC, creator, 1e12);
        vm.recordLogs();
        _launch(L(USDC, 100, 0, 0, 0, true));
        (uint256 mc, bool priced) = _launchedInfo(vm.getRecordedLogs());
        assertTrue(priced);
        assertEq(mc, 4_000e6, "$4,000 in USDC raw units");
        _expectLaunchRevert(USDC, 1e9, Errors.StartMcNotAllowed.selector);
    }

    /// tick guard: an 8-decimal quote (raw price far below 1e-18) can run buybacks again
    function test_buyback_lowDecimalQuote_works() public {
        if (!on) return;
        MockERC20 q8 = new MockERC20("Q8", "Q8", 8);
        q8.mint(creator, 1e20);
        q8.mint(bob, 1e20);
        q8.mint(alice, 1e20);
        (address token, PoolKey memory key) = _launch(L(address(q8), 1000, 2, 0, 4e6, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        _buy(bob, key, token, 5e6); // 10 % fee → buyback budget
        for (uint256 i; i < 3; ++i) {
            _buy(alice, key, token, 1e3);
            vm.warp(vm.getBlockTimestamp() + 400);
        }
        uint256 cap = hook.poolQuoteReserve(token) * 200 / 10_000;
        vm.prank(creator);
        (uint256 used,) = vault.executeBuyback(token, cap, 0);
        assertGt(used, 0, "buyback ran for an 8-decimal quote");
    }

    /// TWAP records the POST-swap tick: after one buy and a quiet period the mean is the exact time-weighted
    /// mix of the start tick (before the buy) and the post-buy tick, floored toward -inf. Both token orders
    /// (positive and negative ticks).
    function test_twap_recordsPostSwapTick_exactMean() public {
        if (!on) return;
        for (uint256 o; o < 2; ++o) {
            (address token, PoolKey memory key) = _launch(L(WHYPE, 100, 0, 0, 0, o == 0));
            (int24 startTick,) = hook.tickInfo(token);
            vm.warp(vm.getBlockTimestamp() + 10);
            _buy(bob, key, token, 200 ether);
            (int24 postTick,) = hook.tickInfo(token);
            assertGt(_absDiff(postTick, startTick), 296, "the buy moved the price beyond the guard band");
            vm.warp(vm.getBlockTimestamp() + 600);
            (int24 spot, int24 mean) = hook.tickInfo(token);
            assertEq(spot, postTick);
            int256 num = int256(startTick) * 10 + int256(postTick) * 600;
            int256 expected = num / 610;
            if (num < 0 && num % 610 != 0) expected--;
            assertEq(int256(mean), expected, "mean = time-weighted post-swap ticks, floored");
            // a pre-swap recorder would still report the start tick here
            assertTrue(mean != startTick, "mean moved with the post-swap tick");
        }
    }

    /// buyback floor = min(minBuyback, 2 % cap): a thin curve (reserve < 20 % of the raise) no longer locks the
    /// budget — the cap amount itself is accepted even though it is below minBuyback
    function test_buyback_floorIsMinOfMinBuybackAndCap() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 1000, 2, 0, 0, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        _buy(bob, key, token, 20 ether); // 2 WHYPE fee → 1.6 WHYPE budget; curve reserve ≈ 18 → cap ≈ 0.36 < min ≈ 0.77
        _settleTwap(key, token);
        uint256 minBb = vault.tokenData(token).minBuyback;
        uint256 cap = hook.poolQuoteReserve(token) * 200 / 10_000;
        assertLt(cap, minBb, "precondition: cap below minBuyback (old rule = budget locked)");
        assertGe(vault.tokenData(token).buybackOwed, cap, "budget covers the cap");
        vm.startPrank(creator);
        vm.expectRevert(Errors.BuybackTooLarge.selector);
        vault.executeBuyback(token, cap + 1, 0);
        vm.expectRevert(Errors.BuybackTooSmall.selector);
        vault.executeBuyback(token, cap - 1, 0);
        (uint256 used, uint256 out) = vault.executeBuyback(token, cap, 0);
        vm.stopPrank();
        assertEq(used, cap, "cap accepted as the floor");
        assertGt(out, 0);
    }

    /// the 2 % buyback cap is computed from the hook's own locked full-range LP only: a third party's large
    /// narrow position around the price (which multiplies the pool's active liquidity) does not lift it
    function test_poolQuoteReserve_ignoresThirdPartyNarrowLiquidity() public {
        if (!on) return;
        (address token, PoolKey memory key) = _launch(L(WHYPE, 100, 2, 0, 0, true));
        vm.warp(vm.getBlockTimestamp() + 10);
        _buy(carol, key, token, 3_000 ether);
        assertTrue(hook.graduated(token));
        uint128 lp = _state(token).lpLiquidity;
        uint256 reserveBefore = hook.poolQuoteReserve(token);
        assertEq(PM.getLiquidity(key.toId()), lp, "only the locked LP before");

        (, int24 tick,,) = PM.getSlot0(key.toId());
        int24 base = tick >= 0 ? (tick / 60) * 60 : ((tick - 59) / 60) * 60;
        cbLo = base - 60;
        cbHi = base + 120;
        cbLiq = int256(uint256(lp)) * 100;
        deal(token, address(this), type(uint128).max);
        deal(WHYPE, address(this), type(uint128).max);
        cbKey = key;
        cbMode = 4;
        PM.unlock(abi.encode(true));

        assertEq(PM.getLiquidity(key.toId()), uint256(lp) * 101, "active liquidity x101");
        assertEq(hook.poolQuoteReserve(token), reserveBefore, "reserve (and the 2 % cap) unchanged");
    }

    function _absDiff(int24 a, int24 b) internal pure returns (uint256) {
        return a > b ? uint256(int256(a) - int256(b)) : uint256(int256(b) - int256(a));
    }

    // ================================================================ helpers

    function _params(address quote, uint16 fee, uint8 mode, uint256 initialBuy, uint256 startMc)
        internal
        view
        returns (COURFactory.CreateParams memory)
    {
        return COURFactory.CreateParams({
            name: "T",
            symbol: "T",
            metadataURI: "",
            quote: quote,
            creatorFeeBps: fee,
            creatorMode: mode,
            feeRecipient: creator,
            initialBuyQuote: initialBuy,
            minInitialTokens: 0,
            startMcQuote: startMc,
            salt: bytes32(saltSeed + 1_000_000)
        });
    }

    function _expectLaunchRevert(address quote, uint256 startMc, bytes4 sel) internal {
        vm.startPrank(creator);
        if (quote.code.length > 0) IERC20(quote).approve(address(factory), type(uint256).max);
        vm.expectRevert(sel);
        factory.createToken(_params(quote, 100, 0, 0, startMc));
        vm.stopPrank();
    }

    function _launchedInfo(Vm.Log[] memory logs) internal view returns (uint256 mc, bool priced) {
        bytes32 sig = keccak256(
            "TokenLaunched(address,bytes32,address,address,uint16,uint8,address,uint160,uint256,uint256,bool,string)"
        );
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(factory) && logs[i].topics[0] == sig) {
                (,,,,, mc,, priced,) =
                    abi.decode(logs[i].data, (address, uint16, uint8, address, uint160, uint256, uint256, bool, string));
                return (mc, priced);
            }
        }
        revert("no TokenLaunched");
    }

    function _cbReverts(bytes4 sel) internal returns (bool) {
        try PM.unlock(abi.encode(false)) {
            return false;
        } catch (bytes memory err) {
            for (uint256 i; i + 4 <= err.length; ++i) {
                if (err[i] == sel[0] && err[i + 1] == sel[1] && err[i + 2] == sel[2] && err[i + 3] == sel[3]) return true;
            }
            return false;
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        bool settle = abi.decode(data, (bool));
        PoolKey memory key = cbKey;
        if (cbMode == 0) {
            (BalanceDelta d,) = PM.modifyLiquidity(key, ModifyLiquidityParams(-887220, 887220, 1e18, 0), "");
            if (settle) {
                _pay(key.currency0, d.amount0());
                _pay(key.currency1, d.amount1());
            }
        } else if (cbMode == 1) {
            PM.donate(key, 1, 1, "");
        } else if (cbMode == 3) {
            bool t0buy = false; // token is currency0 in that test → buy = oneForZero
            (uint160 p,,,) = PM.getSlot0(key.toId());
            PM.swap(key, SwapParams(t0buy, -1e18, p + 1), "");
        } else if (cbMode == 4) {
            (BalanceDelta d,) = PM.modifyLiquidity(key, ModifyLiquidityParams(cbLo, cbHi, cbLiq, bytes32(0)), "");
            _pay(key.currency0, d.amount0());
            _pay(key.currency1, d.amount1());
        } else {
            PM.swap(key, SwapParams(true, 1e18, TickMath.MIN_SQRT_PRICE + 1), "");
        }
        return "";
    }

    function _pay(Currency c, int128 v) internal {
        if (v >= 0) return;
        PM.sync(c);
        IERC20(Currency.unwrap(c)).transfer(address(PM), uint256(uint128(-v)));
        PM.settle();
    }

    /// @dev small trades + waits so the 5-min TWAP window is full and reflects the current price
    function _settleTwap(PoolKey memory key, address token) internal {
        for (uint256 i; i < 3; ++i) {
            _buy(alice, key, token, 0.01 ether);
            vm.warp(vm.getBlockTimestamp() + 400);
        }
    }
}
