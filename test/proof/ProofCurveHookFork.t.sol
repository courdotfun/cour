// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test, Vm } from "forge-std/Test.sol";
import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { TickMath } from "v4-core/libraries/TickMath.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { IPositionManager } from "v4-periphery/src/interfaces/IPositionManager.sol";
import { IV4Quoter } from "v4-periphery/src/interfaces/IV4Quoter.sol";
import { IV4Router } from "v4-periphery/src/interfaces/IV4Router.sol";
import { Actions } from "v4-periphery/src/libraries/Actions.sol";

import { ProofCurveHook } from "./ProofCurveHook.sol";

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IWHYPE {
    function deposit() external payable;
}

contract ProofToken is ERC20 {
    constructor() ERC20("Proof", "PRF") {
        _mint(msg.sender, 1_000_000_000e18);
    }
}

/// @notice Stage-2a proof on an Elysium fork (official PoolManager, PositionManager, Universal Router,
///         V4Quoter, Permit2, WHYPE). Skips without ELY_RPC_URL.
contract ProofCurveHookForkTest is Test {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    IPoolManager constant PM = IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1);
    IPositionManager constant POSM = IPositionManager(0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518);
    IUniversalRouter constant UR = IUniversalRouter(0xA13f7611115752DEB2B13813BDDE16A5073e4b45);
    IV4Quoter constant QUOTER = IV4Quoter(0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5);
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 constant S = 1_000_000_000e18;
    int24 constant TS = 60;
    int24 constant Q_TICKS = 27060; // 1.0001^27060 ≈ 14.97 (Q = 15 rounded down to the 60-tick grid)
    int24 constant START_TICK_ABS = 157800; // token price ≈ 1.4e-7 WHYPE (≈ $4K MC)

    bool on;
    ProofCurveHook hook;
    address feeSink = makeAddr("feeSink");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");

    function setUp() public {
        string memory rpc = vm.envOr("ELY_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        on = true;
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_DONATE_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        address at = address(uint160(0xC0C0 << 144) | flags);
        deployCodeTo("ProofCurveHook.sol:ProofCurveHook", abi.encode(PM, POSM, address(this), feeSink), at);
        hook = ProofCurveHook(at);
        address[3] memory users = [alice, bob, carol];
        for (uint256 i; i < 3; ++i) {
            vm.deal(users[i], 1_000_000 ether);
            vm.prank(users[i]);
            IWHYPE(WHYPE).deposit{ value: 500_000 ether }();
        }
    }

    // ------------------------------------------------------------------ scenario

    function test_proof_tokenIsCurrency0() public {
        if (!on) return;
        _run(true);
    }

    function test_proof_tokenIsCurrency1() public {
        if (!on) return;
        _run(false);
    }

    function _run(bool wantToken0) internal {
        (PoolKey memory key, address token, uint256 curveTokens) = _launch(wantToken0);
        bool t0 = Currency.unwrap(key.currency0) == token;
        Currency cq = t0 ? key.currency1 : key.currency0;
        Currency ct = t0 ? key.currency0 : key.currency1;
        bool buyZ = !t0; // zeroForOne for a buy (quote -> token)
        PoolId id = key.toId();
        (,,,,,, uint160 sqrtStart, uint160 sqrtGrad,,,) = hook.pools(id);
        _approve(alice, token);
        _approve(bob, token);
        _approve(carol, token);

        // (a) third-party liquidity is rejected during the curve
        _expectThirdPartyMintReverts(key, token);

        // (b) CLAMP: at launch nothing is bought; a "sell" consumes 0 tokens but would push the price for free
        vm.recordLogs();
        _swap(alice, key, !buyZ, 1e18, ct, cq);
        assertEq(_sqrtP(id), sqrtStart, "clamp: price back on P_start");
        assertTrue(_sawClamp(), "clamp event");

        // (c) normal buy through the official Universal Router, quoted by the official V4Quoter
        uint256 qBuy = _quote(key, buyZ, 10 ether);
        uint256 tokBefore = IERC20(token).balanceOf(alice);
        _swap(alice, key, buyZ, 10 ether, cq, ct);
        uint256 got = IERC20(token).balanceOf(alice) - tokBefore;
        assertEq(got, qBuy, "quoter == router result");
        assertEq(PM.balanceOf(feeSink, cq.toId()), 0.1 ether, "1% fee as 6909 claim");
        assertGt(hook.progressTokens(key), 0);

        // (d) sell half, then everything back: price returns to the curve start and never below it
        _swap(alice, key, !buyZ, uint128(got / 2), ct, cq);
        _swap(alice, key, !buyZ, uint128(IERC20(token).balanceOf(alice)), ct, cq);
        uint160 p = _sqrtP(id);
        assertTrue(t0 ? p >= sqrtStart : p <= sqrtStart, "never beyond P_start");

        // (e) GRADUATION inside a third-party-router swap; quote first
        uint128 big = 1_000 ether; // ≈ 2.3x what the rest of the curve needs (~431 WHYPE at this start price)
        uint256 qGrad = _quote(key, buyZ, big);
        uint256 qBefore = IERC20(Currency.unwrap(cq)).balanceOf(bob);
        vm.recordLogs();
        _swap(bob, key, buyZ, big, cq, ct);
        uint160 sqrtAtMint = _lpMintPrice();
        uint256 spent = qBefore - IERC20(Currency.unwrap(cq)).balanceOf(bob);
        uint256 bobTokens = IERC20(token).balanceOf(bob);
        (,,, bool grad,,,,,,, uint256 positionId) = hook.pools(id);
        assertTrue(grad, "graduated in the same swap");
        assertEq(bobTokens, qGrad, "quoter == router result (graduating swap)");
        assertEq(spent, big, "full fill: the whole input is used");
        assertEq(sqrtAtMint, sqrtGrad, "LP minted exactly at P_grad");
        assertEq(IERC721Min(address(POSM)).ownerOf(positionId), DEAD, "LP NFT owned by 0xdEaD");
        uint128 posLiq = POSM.getPositionLiquidity(positionId);
        assertGt(posLiq, 0, "locked LP has liquidity");
        assertEq(PM.getLiquidity(id), posLiq, "only the locked LP is active");
        assertGt(bobTokens, curveTokens, "curve tokens + the remainder filled on the new pool");
        uint160 pAfter = _sqrtP(id);
        assertTrue(t0 ? pAfter > sqrtGrad : pAfter < sqrtGrad, "remainder moved the pool past P_grad");

        emit log_named_uint("curve tokens (sold at graduation)", curveTokens);
        emit log_named_decimal_uint("sold % of supply", curveTokens * 1e4 / S, 2);
        emit log_named_decimal_uint("bob spent WHYPE", spent, 18);
        emit log_named_decimal_uint("bob tokens (curve + pool remainder)", bobTokens, 18);
        emit log_named_uint("hook token dust after graduation", IERC20(token).balanceOf(address(hook)));
        emit log_named_uint("hook quote dust after graduation", IERC20(Currency.unwrap(cq)).balanceOf(address(hook)));

        // (f) pool phase: plain v4 trades through the Universal Router, fee still charged
        uint256 feeBefore = PM.balanceOf(feeSink, cq.toId());
        _swap(carol, key, buyZ, 1 ether, cq, ct);
        _swap(carol, key, !buyZ, uint128(IERC20(token).balanceOf(carol)), ct, cq);
        assertGt(PM.balanceOf(feeSink, cq.toId()), feeBefore, "fees after graduation");
    }

    /// afterSwap graduation path (partial fill, kept as a fallback): price lands beyond P_grad in a
    /// zero-liquidity region, the hook removes the curve, self-swaps back to P_grad and mints the LP NFT.
    function test_proof_afterSwapGraduation_bothOrientations() public {
        if (!on) return;
        for (uint256 k; k < 2; ++k) {
            hook.setCrossInBeforeSwap(false);
            (PoolKey memory key, address token,) = _launch(k == 0);
            bool t0 = Currency.unwrap(key.currency0) == token;
            Currency cq = t0 ? key.currency1 : key.currency0;
            Currency ct = t0 ? key.currency0 : key.currency1;
            _approve(bob, token);
            PoolId id = key.toId();
            (,,,,,,, uint160 sqrtGrad,,,) = hook.pools(id);
            // the official V4Quoter refuses partial fills (NotEnoughLiquidity) -> why v2 uses the full-fill path
            vm.expectRevert();
            this.quoteExt(key, !t0, 1_000 ether);
            uint256 qBefore = IERC20(Currency.unwrap(cq)).balanceOf(bob);
            vm.recordLogs();
            _swap(bob, key, !t0, 1_000 ether, cq, ct);
            assertEq(_lpMintPrice(), sqrtGrad, "afterSwap path: LP minted exactly at P_grad");
            (,,, bool grad,,,,,,, uint256 positionId) = hook.pools(id);
            assertTrue(grad, "afterSwap path: graduated");
            assertEq(_sqrtP(id), sqrtGrad, "afterSwap path: price restored to P_grad");
            assertEq(IERC721Min(address(POSM)).ownerOf(positionId), DEAD, "afterSwap path: NFT to dEaD");
            assertLt(qBefore - IERC20(Currency.unwrap(cq)).balanceOf(bob), 1_000 ether, "partial fill");
        }
        hook.setCrossInBeforeSwap(true);
    }

    function quoteExt(PoolKey memory key, bool z, uint128 a) external returns (uint256) {
        return _quote(key, z, a);
    }

    // ------------------------------------------------------------------ helpers

    function _launch(bool wantToken0) internal returns (PoolKey memory key, address token, uint256 curveTokens) {
        ProofToken t;
        for (uint256 i; i < 64; ++i) {
            t = new ProofToken();
            if ((address(t) < WHYPE) == wantToken0) break;
        }
        require((address(t) < WHYPE) == wantToken0, "ordering");
        token = address(t);
        bool t0 = token < WHYPE;
        key = PoolKey({
            currency0: Currency.wrap(t0 ? token : WHYPE),
            currency1: Currency.wrap(t0 ? WHYPE : token),
            fee: 0,
            tickSpacing: TS,
            hooks: IHooks(address(hook))
        });
        // pool price = currency1 per currency0. token0: price = WHYPE/token (rises on buys)
        int24 tickStart = t0 ? -START_TICK_ABS : START_TICK_ABS;
        int24 tickGrad = t0 ? tickStart + Q_TICKS : tickStart - Q_TICKS;
        uint256 a = TickMath.getSqrtPriceAtTick(tickStart);
        uint256 b = TickMath.getSqrtPriceAtTick(tickGrad);
        // exact v1 identity on the rounded grid: curve = S * max(√a,√b) / (√a+√b)  (≈ 79.48 % at Q=15)
        curveTokens = S * (a > b ? a : b) / (a + b);
        IERC20(token).transfer(address(hook), S);
        hook.launch(key, token, tickStart, tickGrad, curveTokens);
    }

    function _swap(address user, PoolKey memory key, bool zeroForOne, uint128 amountIn, Currency cin, Currency cout)
        internal
    {
        bytes memory actions =
            abi.encodePacked(uint8(Actions.SWAP_EXACT_IN_SINGLE), uint8(Actions.SETTLE_ALL), uint8(Actions.TAKE_ALL));
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(
            IV4Router.ExactInputSingleParams({
                poolKey: key,
                zeroForOne: zeroForOne,
                amountIn: amountIn,
                amountOutMinimum: 0,
                minHopPriceX36: 0,
                hookData: ""
            })
        );
        params[1] = abi.encode(cin, uint256(amountIn));
        params[2] = abi.encode(cout, uint256(0));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
        vm.prank(user);
        UR.execute(abi.encodePacked(uint8(0x10)), inputs, block.timestamp + 60);
    }

    function _quote(PoolKey memory key, bool zeroForOne, uint128 amt) internal returns (uint256 out) {
        (out,) = QUOTER.quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams({ poolKey: key, zeroForOne: zeroForOne, exactAmount: amt, hookData: "" })
        );
    }

    function _approve(address user, address token) internal {
        vm.startPrank(user);
        IERC20(token).approve(PERMIT2, type(uint256).max);
        IERC20(WHYPE).approve(PERMIT2, type(uint256).max);
        IAllowanceTransfer(PERMIT2).approve(token, address(UR), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(WHYPE, address(UR), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(token, address(POSM), type(uint160).max, type(uint48).max);
        IAllowanceTransfer(PERMIT2).approve(WHYPE, address(POSM), type(uint160).max, type(uint48).max);
        vm.stopPrank();
    }

    function _expectThirdPartyMintReverts(PoolKey memory key, address token) internal {
        vm.prank(address(hook));
        IERC20(token).transfer(carol, 1_000e18); // carol gets a few tokens out of band (test only)
        bytes memory actions = abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR));
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(key, int24(-887220), int24(887220), uint256(1e15), type(uint128).max, type(uint128).max, carol, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1);
        vm.prank(carol);
        vm.expectRevert();
        POSM.modifyLiquidities(abi.encode(actions, params), block.timestamp + 60);
        vm.prank(carol);
        IERC20(token).transfer(address(hook), 1_000e18); // give them back
    }

    function _sqrtP(PoolId id) internal view returns (uint160 p) {
        (p,,,) = PM.getSlot0(id);
    }

    function _lpMintPrice() internal returns (uint160) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == ProofCurveHook.LpMinted.selector) {
                return abi.decode(logs[i].data, (uint160));
            }
        }
        revert("no LpMinted");
    }

    function _sawClamp() internal returns (bool) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == ProofCurveHook.Clamped.selector) return true;
        }
        return false;
    }
}

interface IERC721Min {
    function ownerOf(uint256) external view returns (address);
}
