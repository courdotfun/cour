// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { IUnlockCallback } from "v4-core/interfaces/callback/IUnlockCallback.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { PoolManager } from "v4-core/PoolManager.sol";
import { PoolSwapTest } from "v4-core/test/PoolSwapTest.sol";
import { BalanceDelta } from "v4-core/types/BalanceDelta.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { ModifyLiquidityParams, SwapParams } from "v4-core/types/PoolOperation.sol";

import { COURFactory } from "../../src/COURFactory.sol";
import { COURFeeVault } from "../../src/COURFeeVault.sol";
import { COURHook } from "../../src/COURHook.sol";
import { COURPriceReader } from "../../src/COURPriceReader.sol";
import { COURToken } from "../../src/COURToken.sol";
import { ICOURFeeVault } from "../../src/interfaces/ICOURFeeVault.sol";
import { ICOURHook } from "../../src/interfaces/ICOURHook.sol";
import { ICOURPriceReader } from "../../src/interfaces/ICOURPriceReader.sol";
import { MockERC20 } from "../utils/Mocks.sol";

/// @notice Tries every way an outsider could touch the locked LP or the curve: its own unlock that removes a
///         position with the hook's LP_SALT (affects only the attacker's own position key), direct calls into
///         the hook's unlockCallback / launch, third-party liquidity and donations.
contract Attacker is IUnlockCallback {
    IPoolManager internal immutable pm;
    PoolKey internal key;
    uint8 internal mode;

    constructor(IPoolManager pm_) {
        pm = pm_;
    }

    function run(PoolKey calldata k, uint8 m) external returns (bool ok) {
        key = k;
        mode = m;
        try pm.unlock("") {
            ok = true;
        } catch { }
    }

    function unlockCallback(bytes calldata) external returns (bytes memory) {
        int24 lo = -887220;
        int24 hi = 887220;
        if (mode == 0) {
            // remove liquidity "from" the LP position key (owner = msg.sender = this contract, not the hook)
            pm.modifyLiquidity(key, ModifyLiquidityParams(lo, hi, -1, bytes32(uint256(0x1F))), "");
        } else if (mode == 1) {
            pm.modifyLiquidity(key, ModifyLiquidityParams(lo, hi, 1e9, bytes32(uint256(0x1F))), ""); // add (unpaid)
        } else if (mode == 2) {
            pm.donate(key, 1, 1, "");
        } else {
            // forward a crafted seed callback to the hook (it must only accept the PoolManager during its own launch)
            IUnlockCallback(address(key.hooks)).unlockCallback(abi.encode(key));
        }
        return "";
    }
}

/// @notice borrows COUR tokens from the PoolManager, buys in the same unlock, returns the borrowed tokens
contract FlashBorrower is IUnlockCallback {
    IPoolManager internal immutable pm;
    uint256 public bought;
    constructor(IPoolManager pm_) { pm = pm_; }

    function run(PoolKey calldata key, address token, address quote, uint256 borrow, uint256 spend) external {
        pm.unlock(abi.encode(key, token, quote, borrow, spend));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (PoolKey memory key, address token, address quote, uint256 borrow, uint256 spend) =
            abi.decode(data, (PoolKey, address, address, uint256, uint256));
        Currency ct = Currency.wrap(token);
        Currency cq = Currency.wrap(quote);
        pm.take(ct, address(this), borrow); // flash: becomes an "eligible" balance for a moment
        bool t0 = Currency.unwrap(key.currency0) == token;
        BalanceDelta d = pm.swap(
            key, SwapParams(!t0, -int256(spend), !t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1), ""
        );
        int128 dq = t0 ? d.amount1() : d.amount0();
        int128 dt = t0 ? d.amount0() : d.amount1();
        pm.sync(cq);
        IERC20(quote).transfer(address(pm), uint256(uint128(-dq)));
        pm.settle();
        // the swap output nets against the borrow; repay only the borrowed part, keep what was bought
        uint256 out = uint256(uint128(dt));
        pm.sync(ct);
        IERC20(token).transfer(address(pm), borrow);
        pm.settle();
        pm.take(ct, address(this), out);
        bought = out;
        return "";
    }
}

contract Handler is Test {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    struct Snap {
        uint160 sqrtP;
        uint128 poolLiq;
        uint128 lpLiq;
        uint256 reserve;
        uint256 creatorOwed;
        uint256 buybackOwed;
        uint256 acc;
        uint8 phase;
    }

    IPoolManager public pm;
    PoolSwapTest public router;
    COURHook public hook;
    COURFeeVault public vault;
    Attacker public attacker;
    address public creator;
    address[] public actors;
    address[] public tokens;
    PoolKey[] internal keys;
    address[] public quotes; // unique quotes

    mapping(address => uint128) public lpHigh; // highest LP liquidity ever seen per token
    bool public lpDecreased;
    bool public isolationBroken;
    string public isolationWhy;
    bool public phaseWentBack;
    bool public attackerSucceeded;
    mapping(address => uint8) public lastPhase;
    mapping(bytes32 => uint256) public calls;

    constructor(
        IPoolManager pm_,
        PoolSwapTest router_,
        COURHook hook_,
        COURFeeVault vault_,
        address creator_,
        address[] memory actors_,
        address[] memory tokens_,
        address[] memory quotes_
    ) {
        pm = pm_;
        router = router_;
        hook = hook_;
        vault = vault_;
        creator = creator_;
        actors = actors_;
        tokens = tokens_;
        quotes = quotes_;
        for (uint256 i; i < tokens_.length; ++i) keys.push(hook_.poolKeyOf(tokens_[i]));
        attacker = new Attacker(pm_);
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function keyOf(uint256 i) external view returns (PoolKey memory) {
        return keys[i];
    }

    // ------------------------------------------------------------------ actions

    function buy(uint256 pi, uint256 ai, uint256 amt) external {
        pi = pi % tokens.length;
        address u = actors[ai % actors.length];
        address q = _quoteOf(pi);
        uint256 one = 10 ** MockERC20(q).decimals();
        amt = bound(amt, one / 1000, 1_500 * one);
        _act(pi, keccak256("buy"), u, _swapCall(pi, true, amt));
    }

    function sell(uint256 pi, uint256 ai, uint256 frac) external {
        pi = pi % tokens.length;
        address u = actors[ai % actors.length];
        uint256 bal = IERC20(tokens[pi]).balanceOf(u);
        if (bal == 0) return;
        uint256 amt = (bal * bound(frac, 1, 10_000)) / 10_000;
        if (amt == 0) return;
        _act(pi, keccak256("sell"), u, _swapCall(pi, false, amt));
    }

    function transfer(uint256 pi, uint256 ai, uint256 bi, uint256 amt) external {
        pi = pi % tokens.length;
        address a = actors[ai % actors.length];
        address b = actors[bi % actors.length];
        uint256 bal = IERC20(tokens[pi]).balanceOf(a);
        amt = bound(amt, 0, bal);
        _act(pi, keccak256("transfer"), a, abi.encodeCall(IERC20.transfer, (b, amt)), tokens[pi]);
    }

    function warp(uint256 s) external {
        uint256 dt = bound(s, 1, 900);
        vm.warp(vm.getBlockTimestamp() + dt);
        vm.roll(vm.getBlockNumber() + dt); // HOLDERS accrual folds in a later block
        calls[keccak256("warp")]++;
    }

    function claimCreator(uint256 pi) external {
        pi = pi % tokens.length;
        _act(pi, keccak256("claimCreator"), creator, abi.encodeCall(COURFeeVault.claim, (tokens[pi])), address(vault));
    }

    function claimHolder(uint256 pi, uint256 ai) external {
        pi = pi % tokens.length;
        address u = actors[ai % actors.length];
        _act(pi, keccak256("claimHolder"), u, abi.encodeCall(COURFeeVault.claimHolder, (tokens[pi])), address(vault));
    }

    function claimPlatform(uint256 qi) external {
        // platform is one bucket per QUOTE (shared by design): no isolation check here
        address q = quotes[qi % quotes.length];
        try vault.claimPlatform(q) { calls[keccak256("claimPlatform")]++; } catch { }
        _checkLp();
    }

    function buyback(uint256 pi, uint256 amt) external {
        pi = pi % tokens.length;
        bytes memory cd = abi.encodeCall(COURFeeVault.executeBuyback, (tokens[pi], bound(amt, 0, 1e30), 0));
        _act(pi, keccak256("buyback"), creator, cd, address(vault));
    }

    function attack(uint256 pi, uint8 mode) external {
        pi = pi % tokens.length;
        mode = mode % 4;
        Snap[] memory before = _snapAll();
        bool ok = attacker.run(keys[pi], mode);
        // mode 0 (remove) and 3 (forged callback) must never succeed; 1/2 (add/donate) only in pool phase are
        // harmless (the add stays unpaid → whole unlock reverts anyway)
        if (ok && (mode == 0 || mode == 3)) attackerSucceeded = true;
        _compare(before, type(uint256).max, "attack");
        calls[keccak256("attack")]++;
        _checkLp();
    }

    // ------------------------------------------------------------------ helpers

    function _swapCall(uint256 pi, bool isBuy, uint256 amt) internal view returns (bytes memory) {
        PoolKey memory key = keys[pi];
        bool t0 = Currency.unwrap(key.currency0) == tokens[pi];
        bool z = isBuy ? !t0 : t0;
        return abi.encodeCall(
            PoolSwapTest.swap,
            (
                key,
                SwapParams(z, -int256(amt), z ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1),
                PoolSwapTest.TestSettings(false, false),
                ""
            )
        );
    }

    function _act(uint256 pi, bytes32 tag, address who, bytes memory cd) internal {
        _act(pi, tag, who, cd, address(router));
    }

    function _act(uint256 pi, bytes32 tag, address who, bytes memory cd, address target) internal {
        Snap[] memory before = _snapAll();
        vm.prank(who);
        (bool ok,) = target.call(cd);
        if (ok) calls[tag]++;
        _compare(before, pi, string(abi.encodePacked(tag)));
        _checkLp();
    }

    function _quoteOf(uint256 pi) internal view returns (address) {
        PoolKey memory key = keys[pi];
        return Currency.unwrap(key.currency0) == tokens[pi] ? Currency.unwrap(key.currency1) : Currency.unwrap(key.currency0);
    }

    function _snap(uint256 i) internal view returns (Snap memory s) {
        PoolId id = keys[i].toId();
        (s.sqrtP,,,) = pm.getSlot0(id);
        s.poolLiq = pm.getLiquidity(id);
        (int24 lo, int24 hi, bytes32 salt,) = hook.lpPosition(tokens[i]);
        (s.lpLiq,,) = pm.getPositionInfo(id, address(hook), lo, hi, salt);
        COURHook.PoolState memory ps = hook.poolState(tokens[i]);
        s.reserve = ps.reserve;
        s.phase = uint8(ps.phase);
        COURFeeVault.TokenData memory td = vault.tokenData(tokens[i]);
        s.creatorOwed = td.creatorOwed;
        s.buybackOwed = td.buybackOwed;
        s.acc = td.accPerShare;
    }

    function _snapAll() internal view returns (Snap[] memory a) {
        a = new Snap[](tokens.length);
        for (uint256 i; i < tokens.length; ++i) a[i] = _snap(i);
    }

    /// @dev I-6: an action on pool `pi` never changes any OTHER pool (price, liquidity, LP, reserve, fee accounting)
    function _compare(Snap[] memory before, uint256 pi, string memory what) internal {
        for (uint256 i; i < tokens.length; ++i) {
            if (i == pi) continue;
            Snap memory a = _snap(i);
            Snap memory b = before[i];
            if (
                a.sqrtP != b.sqrtP || a.poolLiq != b.poolLiq || a.lpLiq != b.lpLiq || a.reserve != b.reserve
                    || a.creatorOwed != b.creatorOwed || a.buybackOwed != b.buybackOwed || a.acc != b.acc
                    || a.phase != b.phase
            ) {
                isolationBroken = true;
                isolationWhy = what;
            }
        }
    }

    function _checkLp() internal {
        for (uint256 i; i < tokens.length; ++i) {
            Snap memory s = _snap(i);
            if (s.lpLiq < lpHigh[tokens[i]]) lpDecreased = true;
            if (s.lpLiq > lpHigh[tokens[i]]) lpHigh[tokens[i]] = s.lpLiq;
            if (s.phase < lastPhase[tokens[i]]) phaseWentBack = true;
            lastPhase[tokens[i]] = s.phase;
        }
    }
}

/// @notice Stateful invariants on a LOCAL PoolManager (no RPC): profile `audit` runs 10,000 sequences.
contract COURInvariantsTest is Test {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    uint256 constant S = 1_000_000_000e18;

    PoolManager pm;
    PoolSwapTest router;
    COURFeeVault vault;
    COURHook hook;
    COURFactory factory;
    Handler handler;
    MockERC20 quoteA; // shared by two pools (isolation)
    MockERC20 quoteB;
    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address creator = makeAddr("creator");
    address[] actors;
    address[] tokens;
    uint256 saltSeed;

    function setUp() public {
        pm = new PoolManager(address(this));
        router = new PoolSwapTest(pm);
        MockERC20 usd = new MockERC20("USD", "USD", 6);
        quoteA = new MockERC20("QA", "QA", 18);
        quoteB = new MockERC20("QB", "QB", 6);
        vault = new COURFeeVault(owner, treasury, pm, makeAddr("positionManager"));
        COURPriceReader reader = new COURPriceReader(owner, pm, address(usd), address(quoteA));
        address factoryAt = makeAddr("COURFactory");
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_DONATE_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        address hookAt = address(uint160(0xC0DE << 144) | flags);
        deployCodeTo("COURHook.sol:COURHook", abi.encode(pm, factoryAt, address(vault)), hookAt);
        hook = COURHook(hookAt);
        deployCodeTo(
            "COURFactory.sol:COURFactory",
            abi.encode(owner, pm, ICOURHook(hookAt), ICOURFeeVault(address(vault)), ICOURPriceReader(address(reader))),
            factoryAt
        );
        factory = COURFactory(factoryAt);
        vm.prank(owner);
        vault.wire(factoryAt, hookAt);

        for (uint256 i; i < 4; ++i) actors.push(makeAddr(string.concat("actor", vm.toString(i))));
        address[] memory everyone = new address[](5);
        for (uint256 i; i < 4; ++i) everyone[i] = actors[i];
        everyone[4] = creator;
        for (uint256 i; i < everyone.length; ++i) {
            quoteA.mint(everyone[i], 1e30);
            quoteB.mint(everyone[i], 1e18);
        }

        // pool 0: quote A, CREATOR, token = currency0 · pool 1: quote A, HOLDERS, token = currency1 (same quote!)
        // pool 2: quote B (6 dec), BUYBACK_BURN, token = currency0
        tokens.push(_launch(address(quoteA), 0, 1_000e18, true));
        tokens.push(_launch(address(quoteA), 1, 1_000e18, false));
        tokens.push(_launch(address(quoteB), 3, 1_000e6, true));
        vm.warp(vm.getBlockTimestamp() + 10);

        for (uint256 i; i < everyone.length; ++i) {
            vm.startPrank(everyone[i]);
            quoteA.approve(address(router), type(uint256).max);
            quoteB.approve(address(router), type(uint256).max);
            for (uint256 t; t < tokens.length; ++t) IERC20(tokens[t]).approve(address(router), type(uint256).max);
            vm.stopPrank();
        }
        address[] memory qs = new address[](2);
        qs[0] = address(quoteA);
        qs[1] = address(quoteB);
        handler = new Handler(pm, router, hook, vault, creator, actors, tokens, qs);
        targetContract(address(handler));
    }

    function _launch(address quote, uint8 mode, uint256 startMc, bool wantToken0) internal returns (address token) {
        address hr = mode == 1 ? address(vault) : address(0);
        bytes32 salt;
        for (uint256 i; i < 400; ++i) {
            salt = bytes32(++saltSeed);
            bytes memory init = abi.encodePacked(
                type(COURToken).creationCode, abi.encode("Inv", "INV", "", quote, creator, hr, address(hook))
            );
            address p = vm.computeCreate2Address(keccak256(abi.encode(creator, salt)), keccak256(init), address(factory));
            if ((p < quote) == wantToken0) break;
        }
        vm.startPrank(creator);
        IERC20(quote).approve(address(factory), type(uint256).max);
        (token,) = factory.createToken(
            COURFactory.CreateParams("Inv", "INV", "", quote, 300, mode, creator, 0, 0, startMc, salt)
        );
        vm.stopPrank();
        require((token < quote) == wantToken0, "ordering");
    }

    /// regression: a 1-wei eligible supply when a large fee is folded must not brick HOLDERS transfers
    function test_holders_tinyEligibleSupply_noOverflowDoS() public {
        address h = tokens[1]; // HOLDERS pool, quote A
        PoolKey memory key = hook.poolKeyOf(h);
        bool t0 = Currency.unwrap(key.currency0) == h;
        SwapParams memory buySmall = SwapParams(!t0, -1e18, !t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1);
        SwapParams memory buyBig = SwapParams(!t0, -900e18, !t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1);
        address a0 = actors[0];
        address a1 = actors[1];
        address a2 = actors[2];
        vm.prank(a0);
        router.swap(key, buySmall, PoolSwapTest.TestSettings(false, false), "");
        uint256 b0 = IERC20(h).balanceOf(a0);
        vm.prank(a0);
        IERC20(h).transfer(address(0xdEaD), b0 - 1);
        // block N: a big buy queues a big fee, and the buyer burns its tokens → eligible supply = 1 wei
        vm.prank(a1);
        router.swap(key, buyBig, PoolSwapTest.TestSettings(false, false), "");
        uint256 b1 = IERC20(h).balanceOf(a1);
        vm.prank(a1);
        IERC20(h).transfer(address(0xdEaD), b1);
        assertEq(vault.tokenData(h).eligibleSupply, 1);
        // block N+1: the next buy folds the queue over 1 wei → huge accPerShare
        vm.roll(vm.getBlockNumber() + 1);
        vm.prank(a2);
        router.swap(key, buyBig, PoolSwapTest.TestSettings(false, false), "");
        assertGt(vault.tokenData(h).accPerShare, 1e54, "accPerShare exploded (old a*b/1e36 would overflow)");
        uint256 b2 = IERC20(h).balanceOf(a2);
        vm.prank(a2);
        IERC20(h).transfer(actors[3], b2 / 2); // must not overflow
        vm.prank(a2);
        router.swap(key, SwapParams(t0, -int256(b2 / 4), t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1), PoolSwapTest.TestSettings(false, false), "");
        vm.prank(a0);
        vault.claimHolder(h); // the 1-wei holder collects what it was entitled to
        vm.roll(vm.getBlockNumber() + 1);
        _solvent(address(quoteA));
    }

    /// D-A: tokens borrowed from the PoolManager inside one unlock earn nothing from the fee of that unlock
    function test_holders_flashBorrowGetsNoDividend() public {
        address h = tokens[1]; // HOLDERS, quote A
        PoolKey memory key = hook.poolKeyOf(h);
        bool t0 = Currency.unwrap(key.currency0) == h;
        // an honest holder first
        vm.prank(actors[0]);
        router.swap(key, SwapParams(!t0, -10e18, !t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1), PoolSwapTest.TestSettings(false, false), "");
        vm.roll(vm.getBlockNumber() + 1);
        FlashBorrower fb = new FlashBorrower(IPoolManager(address(pm)));
        quoteA.mint(address(fb), 1_000e18);
        uint256 borrow = IERC20(h).balanceOf(address(pm)) / 2; // ~400M unsold curve tokens
        fb.run(key, h, address(quoteA), borrow, 500e18);
        assertEq(IERC20(h).balanceOf(address(fb)), fb.bought(), "borrowed tokens returned");
        vm.roll(vm.getBlockNumber() + 1);
        uint256 pf = vault.pendingHolder(h, address(fb));
        uint256 ph = vault.pendingHolder(h, actors[0]);
        uint256 creatorSide = (500e18 * 300 / 10_000) - (500e18 * 300 / 10_000) * 2000 / 10_000;
        uint256 hb = IERC20(h).balanceOf(actors[0]);
        uint256 fbb = fb.bought();
        // the borrower earns only on the tokens it really kept across the block, never on the borrowed amount
        assertLe(pf, creatorSide * fbb / (hb + fbb) + 1, "no dividend on borrowed balance");
        assertGe(ph + 1, creatorSide * hb / (hb + fbb), "honest holder keeps its share");
    }

    /// D-A: a seller gets no part of the fee of its own sale
    function test_holders_sellerGetsNoShareOfOwnSellFee() public {
        address h = tokens[1];
        PoolKey memory key = hook.poolKeyOf(h);
        bool t0 = Currency.unwrap(key.currency0) == h;
        int256 buy = -100e18;
        vm.prank(actors[0]);
        router.swap(key, SwapParams(!t0, buy, !t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1), PoolSwapTest.TestSettings(false, false), "");
        vm.prank(actors[1]);
        router.swap(key, SwapParams(!t0, buy, !t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1), PoolSwapTest.TestSettings(false, false), "");
        vm.roll(vm.getBlockNumber() + 1);
        vm.prank(actors[1]);
        vault.claimHolder(h); // settle everything before the sale
        uint256 before1 = vault.pendingHolder(h, actors[1]);
        uint256 before0 = vault.pendingHolder(h, actors[0]);
        uint256 q0 = quoteA.balanceOf(address(pm));
        uint256 bal = IERC20(h).balanceOf(actors[1]);
        vm.prank(actors[1]);
        router.swap(key, SwapParams(t0, -int256(bal), t0 ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1), PoolSwapTest.TestSettings(false, false), "");
        q0;
        vm.roll(vm.getBlockNumber() + 1);
        assertEq(vault.pendingHolder(h, actors[1]), before1, "seller earns nothing from its own sell fee");
        assertGt(vault.pendingHolder(h, actors[0]), before0, "the remaining holder gets the fee");
    }

    // ------------------------------------------------------------------ invariants

    /// LP_SALT: the locked LP never loses liquidity — no path calls modifyLiquidity(-L) on it
    function invariant_lockedLpNeverDecreases() public view {
        assertFalse(handler.lpDecreased(), "locked LP liquidity decreased");
        for (uint256 i; i < tokens.length; ++i) {
            COURHook.PoolState memory s = hook.poolState(tokens[i]);
            (int24 lo, int24 hi, bytes32 salt,) = hook.lpPosition(tokens[i]);
            (uint128 l,,) = IPoolManager(address(pm)).getPositionInfo(hook.poolKeyOf(tokens[i]).toId(), address(hook), lo, hi, salt);
            assertEq(l, s.lpLiquidity, "PoolManager LP == recorded LP");
            if (s.phase != COURHook.Phase.POOL) assertEq(l, 0, "no LP before graduation");
            else assertGt(l, 0, "LP after graduation");
        }
    }

    function invariant_outsidersNeverTouchLpOrCurve() public view {
        assertFalse(handler.attackerSucceeded(), "attacker removed liquidity or forged the seed callback");
    }

    /// I-6: actions on one pool never change another pool (incl. two pools sharing one quote asset)
    function invariant_poolIsolation() public view {
        assertFalse(handler.isolationBroken(), handler.isolationWhy());
    }

    function invariant_phaseMonotonic_graduateOnce() public view {
        assertFalse(handler.phaseWentBack(), "phase went back");
    }

    /// I-1: fixed supply, every token accounted for
    function invariant_supplyConserved() public view {
        for (uint256 t; t < tokens.length; ++t) {
            IERC20 tk = IERC20(tokens[t]);
            assertEq(tk.totalSupply(), S, "totalSupply");
            uint256 sum = tk.balanceOf(address(hook)) + tk.balanceOf(address(pm)) + tk.balanceOf(address(0xdEaD))
                + tk.balanceOf(creator);
            for (uint256 i; i < actors.length; ++i) sum += tk.balanceOf(actors[i]);
            assertEq(sum, S, "supply conserved");
        }
    }

    /// the hook holds exactly the graduation reserve in tokens, and never any quote or claims
    function invariant_hookHoldsOnlyItsReserve() public view {
        for (uint256 t; t < tokens.length; ++t) {
            COURHook.PoolState memory s = hook.poolState(tokens[t]);
            assertEq(IERC20(tokens[t]).balanceOf(address(hook)), s.reserve, "hook token balance == reserve");
            if (s.phase == COURHook.Phase.POOL) assertEq(s.reserve, 0);
        }
        assertEq(quoteA.balanceOf(address(hook)), 0);
        assertEq(quoteB.balanceOf(address(hook)), 0);
        assertEq(pm.balanceOf(address(hook), uint256(uint160(address(quoteA)))), 0);
        assertEq(pm.balanceOf(address(hook), uint256(uint160(address(quoteB)))), 0);
    }

    /// I-9: curve-phase price stays in [P_start, P_grad)
    function invariant_curvePriceInRange() public view {
        for (uint256 t; t < tokens.length; ++t) {
            COURHook.PoolState memory s = hook.poolState(tokens[t]);
            if (s.phase != COURHook.Phase.CURVE) continue;
            (uint160 p,,,) = IPoolManager(address(pm)).getSlot0(hook.poolKeyOf(tokens[t]).toId());
            if (s.tokenIsZero) assertTrue(p >= s.sqrtStart && p < s.sqrtGrad, "curve price range (t0)");
            else assertTrue(p <= s.sqrtStart && p > s.sqrtGrad, "curve price range (t1)");
        }
    }

    /// I-3: the vault's claims per quote cover everything it owes in that quote
    function invariant_vaultSolvent() public view {
        _solvent(address(quoteA));
        _solvent(address(quoteB));
    }

    function _solvent(address q) internal view {
        uint256 owed = vault.platformOwed(q);
        for (uint256 t; t < tokens.length; ++t) {
            COURFeeVault.TokenData memory td = vault.tokenData(tokens[t]);
            if (td.quote != q) continue;
            owed += td.creatorOwed + td.buybackOwed;
            uint256 shares;
            for (uint256 i; i < actors.length; ++i) shares += vault.pendingHolder(tokens[t], actors[i]);
            shares += vault.pendingHolder(tokens[t], creator);
            // pendingHolder already includes a foldable queue; an unfoldable queue is still owed in full
            owed += shares + (td.eligibleSupply == 0 || vm.getBlockNumber() <= td.queuedBlock ? td.queued : 0);
        }
        assertLe(owed, pm.balanceOf(address(vault), uint256(uint160(q))), "vault claims cover all owed");
    }

    function invariant_callSummary() public view {
        // keeps the run visible in -vv output; no assertion
        handler.tokenCount();
    }
}
