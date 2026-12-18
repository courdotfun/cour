// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { Test, Vm } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";
import { IHooks } from "v4-core/interfaces/IHooks.sol";
import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { Hooks } from "v4-core/libraries/Hooks.sol";
import { SqrtPriceMath } from "v4-core/libraries/SqrtPriceMath.sol";
import { StateLibrary } from "v4-core/libraries/StateLibrary.sol";
import { Currency } from "v4-core/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "v4-core/types/PoolId.sol";
import { PoolKey } from "v4-core/types/PoolKey.sol";
import { IPositionManager } from "v4-periphery/src/interfaces/IPositionManager.sol";
import { IV4Quoter } from "v4-periphery/src/interfaces/IV4Quoter.sol";
import { IV4Router } from "v4-periphery/src/interfaces/IV4Router.sol";
import { Actions } from "v4-periphery/src/libraries/Actions.sol";

import { COURFactory } from "../../src/COURFactory.sol";
import { COURFeeVault } from "../../src/COURFeeVault.sol";
import { COURHook } from "../../src/COURHook.sol";
import { COURPriceReader } from "../../src/COURPriceReader.sol";
import { COURToken } from "../../src/COURToken.sol";
import { ICOURHook } from "../../src/interfaces/ICOURHook.sol";
import { ICOURFeeVault } from "../../src/interfaces/ICOURFeeVault.sol";
import { ICOURPriceReader } from "../../src/interfaces/ICOURPriceReader.sol";

interface IUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IWHYPE {
    function deposit() external payable;
}

interface IERC721Min {
    function ownerOf(uint256) external view returns (address);
}

/// @notice Deploys the production COUR set on an Elysium fork next to the OFFICIAL Uniswap v4 contracts.
///         Every test is skipped (returns) when ELY_RPC_URL is not set.
abstract contract ForkBase is Test {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    IPoolManager constant PM = IPoolManager(0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1);
    IPositionManager constant POSM = IPositionManager(0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518);
    IUniversalRouter constant UR = IUniversalRouter(0xA13f7611115752DEB2B13813BDDE16A5073e4b45);
    IV4Quoter constant QUOTER = IV4Quoter(0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5);
    address constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address constant WHYPE = 0xbA876237B0F021A6c6D852d6c26E107997cC5E81;
    address constant USDC = 0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65;
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 constant S = 1_000_000_000e18;

    bool internal on;
    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    COURFeeVault internal vault;
    COURPriceReader internal reader;
    COURHook internal hook;
    COURFactory internal factory;
    uint256 internal saltSeed;

    function setUp() public virtual {
        string memory rpc = vm.envOr("ELY_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        on = true;

        vault = new COURFeeVault(owner, treasury, PM, address(POSM));
        reader = new COURPriceReader(owner, PM, USDC, WHYPE);
        address predictedFactory = makeAddr("COURFactory"); // fixed test address (no nonce dependence)
        uint160 flags = uint160(
            Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG
                | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_DONATE_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
                | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG
        );
        address hookAt = address(uint160(0xC0DE << 144) | flags);
        deployCodeTo(_hookArtifact(), abi.encode(PM, predictedFactory, address(vault)), hookAt);
        hook = COURHook(hookAt);
        deployCodeTo(
            "COURFactory.sol:COURFactory",
            abi.encode(owner, PM, ICOURHook(hookAt), ICOURFeeVault(address(vault)), ICOURPriceReader(address(reader))),
            predictedFactory
        );
        factory = COURFactory(predictedFactory);
        vm.prank(owner);
        vault.wire(address(factory), hookAt);

        // WHYPE is USD-priced through the official native HYPE/USDC 0.3 % pool
        PoolKey memory hypeUsdc = PoolKey(Currency.wrap(address(0)), Currency.wrap(USDC), 3000, 60, IHooks(address(0)));
        PoolKey memory none;
        vm.prank(owner);
        reader.setRoute(WHYPE, hypeUsdc, USDC, none, address(0), 300);

        address[5] memory users = [creator, alice, bob, carol, address(this)];
        for (uint256 i; i < users.length; ++i) {
            vm.deal(users[i], 10_000_000 ether);
            vm.prank(users[i]);
            IWHYPE(WHYPE).deposit{ value: 5_000_000 ether }();
        }
    }

    function _hookArtifact() internal virtual returns (string memory) {
        return "COURHook.sol:COURHook";
    }

    // ------------------------------------------------------------------ launch

    struct L {
        address quote;
        uint16 feeBps;
        uint8 mode;
        uint256 initialBuy;
        uint256 startMc; // 0 for USD-priced quotes
        bool wantToken0;
    }

    function _launch(L memory l) internal returns (address token, PoolKey memory key) {
        address hr = l.mode == 1 ? address(vault) : address(0);
        bytes32 salt;
        for (uint256 i; i < 400; ++i) {
            salt = bytes32(++saltSeed);
            address predicted = _predict(creator, salt, l.quote, hr);
            if ((predicted < l.quote) == l.wantToken0) break;
        }
        vm.startPrank(creator);
        IERC20(l.quote).approve(address(factory), type(uint256).max);
        (token,) = factory.createToken(
            COURFactory.CreateParams({
                name: "Test",
                symbol: "TST",
                metadataURI: "ipfs://test",
                quote: l.quote,
                creatorFeeBps: l.feeBps,
                creatorMode: l.mode,
                feeRecipient: creator,
                initialBuyQuote: l.initialBuy,
                minInitialTokens: 0,
                startMcQuote: l.startMc,
                salt: salt
            })
        );
        vm.stopPrank();
        require((token < l.quote) == l.wantToken0, "token ordering");
        key = hook.poolKeyOf(token);
        _approveAll(token, l.quote);
    }

    function _predict(address c, bytes32 salt, address quote, address hr) internal view returns (address) {
        bytes memory init = abi.encodePacked(
            type(COURToken).creationCode, abi.encode("Test", "TST", "ipfs://test", quote, c, hr, address(hook))
        );
        return vm.computeCreate2Address(keccak256(abi.encode(c, salt)), keccak256(init), address(factory));
    }

    function _approveAll(address token, address quote) internal {
        address[4] memory users = [creator, alice, bob, carol];
        for (uint256 i; i < users.length; ++i) {
            vm.startPrank(users[i]);
            IERC20(token).approve(PERMIT2, type(uint256).max);
            IERC20(quote).approve(PERMIT2, type(uint256).max);
            IAllowanceTransfer(PERMIT2).approve(token, address(UR), type(uint160).max, type(uint48).max);
            IAllowanceTransfer(PERMIT2).approve(quote, address(UR), type(uint160).max, type(uint48).max);
            vm.stopPrank();
        }
    }

    // ------------------------------------------------------------------ trading via the official router

    function _buy(address user, PoolKey memory key, address token, uint256 amountIn) internal returns (uint256 out) {
        bool t0 = Currency.unwrap(key.currency0) == token;
        uint256 b = IERC20(token).balanceOf(user);
        _ur(user, key, !t0, uint128(amountIn));
        out = IERC20(token).balanceOf(user) - b;
    }

    function _sell(address user, PoolKey memory key, address token, uint256 amountIn) internal returns (uint256 out) {
        bool t0 = Currency.unwrap(key.currency0) == token;
        address q = Currency.unwrap(t0 ? key.currency1 : key.currency0);
        uint256 b = IERC20(q).balanceOf(user);
        _ur(user, key, t0, uint128(amountIn));
        out = IERC20(q).balanceOf(user) - b;
    }

    function _ur(address user, PoolKey memory key, bool zeroForOne, uint128 amountIn) internal {
        bytes memory actions =
            abi.encodePacked(uint8(Actions.SWAP_EXACT_IN_SINGLE), uint8(Actions.SETTLE_ALL), uint8(Actions.TAKE_ALL));
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(IV4Router.ExactInputSingleParams(key, zeroForOne, amountIn, 0, 0, ""));
        (Currency cin, Currency cout) = zeroForOne ? (key.currency0, key.currency1) : (key.currency1, key.currency0);
        params[1] = abi.encode(cin, uint256(amountIn));
        params[2] = abi.encode(cout, uint256(0));
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
        vm.prank(user);
        UR.execute(abi.encodePacked(uint8(0x10)), inputs, block.timestamp + 60);
    }

    function _quoteBuy(PoolKey memory key, address token, uint256 amountIn) internal returns (uint256 out) {
        bool t0 = Currency.unwrap(key.currency0) == token;
        (out,) = QUOTER.quoteExactInputSingle(
            IV4Quoter.QuoteExactSingleParams({ poolKey: key, zeroForOne: !t0, exactAmount: uint128(amountIn), hookData: "" })
        );
    }

    // ------------------------------------------------------------------ curve helpers

    function _state(address token) internal view returns (COURHook.PoolState memory) {
        return hook.poolState(token);
    }

    /// @dev net quote that moves the curve exactly to P_grad (same math as the hook; protocol fee 0 on Elysium)
    function _needed(address token) internal view returns (uint256) {
        COURHook.PoolState memory s = _state(token);
        (uint160 sqrtP,,,) = PM.getSlot0(hook.poolKeyOf(token).toId());
        return s.tokenIsZero
            ? SqrtPriceMath.getAmount1Delta(sqrtP, s.sqrtGrad, s.liquidity, true)
            : SqrtPriceMath.getAmount0Delta(s.sqrtGrad, sqrtP, s.liquidity, true);
    }

    /// @dev liquidity of the locked graduation LP read from the PoolManager (owner = hook, full range, LP_SALT)
    function _lockedLp(address token) internal view returns (uint128 liq) {
        (int24 lo, int24 hi, bytes32 salt,) = hook.lpPosition(token);
        (liq,,) = PM.getPositionInfo(hook.poolKeyOf(token).toId(), address(hook), lo, hi, salt);
    }

    function _sqrtP(PoolKey memory key) internal view returns (uint160 p) {
        (p,,,) = PM.getSlot0(key.toId());
    }

    function _claims(address a, address currency) internal view returns (uint256) {
        return PM.balanceOf(a, uint256(uint160(currency)));
    }

    function _countGraduated(Vm.Log[] memory logs) internal view returns (uint256 n) {
        bytes32 sig = keccak256("Graduated(address,bytes32,uint256,uint256,uint128)");
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(hook) && logs[i].topics[0] == sig) n++;
        }
    }
}
