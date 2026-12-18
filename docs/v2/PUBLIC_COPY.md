# Public copy for the new COUR contracts (staged — ship at go-live)

Internal file. These texts replace the matching sections of `app/lib/docs/v2.ts` (Fees, Fee modes) and
`docs/INTEGRATION_KIT.md` (→ `node app/scripts/gen-docs-kit.mjs`) **when the new contracts go live**, not before:
today the public docs describe the contracts that are live. Rule: the public copy says "COUR", never v1/v2.
Source of truth for every number: `src/libraries/Constants.sol`, `src/COURHook.sol`, `src/COURFeeVault.sol`.

## Fees — anti-snipe tax (owner decision D-B)

> **Owner rule 2026-12-19:** every public anti-snipe number comes from the contract — buys blocked in the first second,
> then 25.95 % / 4.61 % / 0.40 %, 0 from t=4. Never "99 % → 0 over 5 s". Short form: "buys blocked in the first
> second, tax fades to 0 by 4s".

> **Anti-snipe tax.** For the first 5 seconds after a launch, buys pay an extra tax on top of the creator fee:
> 99 % × ((5 − t) / 5)^6 of the buy, where t is whole seconds since launch, rounded down to whole basis points
> (t=0: buys revert · t=1: 25.95 % · t=2: 4.61 % · t=3: 0.40 % · from t=4: 0). **100 % of the anti-snipe tax goes to the COUR
> platform treasury.** It is not shared with the creator, the holders or buybacks. The creator's own initial buy
> in the launch transaction pays the creator fee but no tax.
>
> The creator fee itself is split as always: 80 % to the creator side (creator, holders or buybacks — the
> token's fee mode) and 20 % to the COUR protocol.

## Integration kit — price limits on buys (owner decision D-C)

> **Buys must use the extreme price limit.** A buy (quote → token) swap must pass
> `sqrtPriceLimitX96 = MIN_SQRT_PRICE + 1` when `zeroForOne`, or `MAX_SQRT_PRICE − 1` otherwise. Any other value
> reverts with `PriceLimitNotSupported()`. Reason: the fee and the anti-snipe tax are charged on the whole input
> before the swap, so a swap that stopped early at a custom limit would overpay.
>
> Protect yourself with a minimum output instead: quote with the official Uniswap **V4Quoter** and set
> `amountOutMinimum` in the official **Universal Router** `V4_SWAP` action. Both already use the extreme limits.
> Exact-output swaps are not supported. Sells are not restricted.

## HOLDERS mode (owner decision D-A + D-D)

> **How holder rewards are shared.** In Holders mode the creator side of every fee (80 %) goes to the token's
> holders, pro rata to their balance. The fee collected in a block is shared **one block later**, over the
> balances held at that moment. So:
> - tokens borrowed and returned within one transaction (flash loans) earn nothing;
> - when you sell, you do not earn from the fee of your own sale;
> - a holder who buys earns from fees collected from the next block on.
>
> Claim with `FeeVault.claimHolder(token)`, from the address that holds the tokens. `pendingHolder(token, holder)`
> shows the amount, including fees waiting for the next block.
>
> **Not eligible:** the Uniswap PoolManager, the PositionManager, the COUR hook, the FeeVault, `0x0` and
> `0x…dEaD`. While nobody eligible holds the token, the share goes to the fee recipient.
>
> **Tokens held by contracts.** A contract holder (for example a liquidity pool on another DEX, a bridge or a
> vault) earns rewards like any holder, but if it cannot call `claimHolder` those rewards stay unclaimed in the
> FeeVault forever. They are not redistributed to other holders. Hold your tokens in a wallet you control to
> receive your share.

## Verified facts for buyback copy (checked against the deployed source, 2026-12-19)

> Anti-snipe table above corrected 2026-12-19: the contract uses integer basis points (LaunchTax.taxBps), so t=2 is
> 461 bps (4.61 %), t=3 is 40 bps (0.40 %) and t=4 is 0 — the NatSpec's "~4.62 % / ~0.41 % / ~0.0063 %" are the
> unrounded values. Proven by app/test/trade-math.test.ts.

Only these statements may be used. Source: `src/COURFeeVault.sol` `executeBuyback`, `src/COURFactory.sol` (registerToken
call), `src/libraries/Constants.sol`, `src/COURHook.sol` (`_updateObs`, `_meanTick`, `twapWindowFull`).

- **Who triggers:** only the token's fee recipient (`OnlyRecipient` otherwise). Budget = the creator side (80 %) of
  the fees of a BUYBACK / BUYBACK_BURN token, accumulated in the FeeVault.
- **Where the bought tokens go:**
  - mode **BUYBACK**: to the token's **fee recipient** (the creator unless changed with `setFeeRecipient`).
  - mode **BUYBACK_BURN**: to the burn address `0x000000000000000000000000000000000000dEaD` (tokens out of
    circulation). **Owner decision 2026-12-19:** docs: "burned (sent to 0x…dEaD, verifiable on the explorer)";
    UI: "burned". Never mix with LP copy — LP is "locked forever in the COUR hook" (never burned, never 0x…dEaD).
- **TWAP guard window:** time-based, **300 seconds** (`HOOK_TWAP_WINDOW`, block timestamps — not a block count). A
  buyback needs at least 300 s of price history since the reference anchor (`TwapWindowNotReady` otherwise); the
  mean is taken over **at least the last 300 s** (longer after quiet periods — anchors move only on swaps).
- **Price guard:** spot tick within **296 ticks** of the mean tick (`PriceDeviation`): price at most **+3.00 % /
  −2.92 %** from the TWAP. (The constant `BUYBACK_MAX_DEVIATION_BPS = 300` is unused; the tick bound is what applies.)
- **Per-call cap:** at most **2 %** of the quote reserve held by the COUR position (curve before graduation; the
  hook's locked full-range LP after — third-party liquidity is not counted).
- **Minimum per buyback:** per token, fixed at launch = **0.40 % of the token's graduation raise** (the quote needed
  to move the curve to the graduation price), in the token's quote asset — **but never more than the 2 % cap** (the
  effective minimum is `min(minBuyback, cap)`). It is not a fixed USD or HYPE amount; read it per token with
  `FeeVault.tokenData(token).minBuyback`. Example (mainnet, CTEST, WHYPE quote): `minBuyback` = 0.754018805201277625
  WHYPE.
- **Slippage:** the caller passes `minTokensOut` (`Slippage` otherwise). Buyback swaps pay no fee and no tax.

## Buyback copy (owner 2026-12-19 — use as written; every number checked against the deployed contracts)

> **Buybacks are not automatic.** In the Buyback and Buyback & burn modes, the creator side of the fee (80 %) builds a
> buyback budget in the FeeVault. A buyback runs only when the token's **fee recipient** (by default the creator)
> calls it — in both modes, nobody else can.
>
> - **Buyback:** the bought tokens go to the fee recipient.
> - **Buyback & burn:** the bought tokens are burned (sent to 0x…dEaD, verifiable on the explorer). *(UI: "burned".)*
>
> **Guards on every buyback** (the contract refuses it otherwise):
> - **Minimum:** 0.40 % of the token's graduation raise, but never more than the cap below.
> - **Maximum per buyback:** 2 % of the quote reserve held by the COUR position (the curve before graduation, the
>   locked LP after).
> - **Price check:** the pool price must be within ±3 % of its 5-minute TWAP (exact contract band: +3.00 % / −2.92 %,
>   296 ticks).
> - **Price history:** at least 5 minutes of pool price history (300 seconds) before the first buyback.
> - The caller sets a minimum number of tokens out (slippage protection). Buybacks pay no fee and no anti-snipe tax.

Never: "automatic buyback", "auto-buyback", or any wording that implies buybacks run by themselves. LP copy stays
"locked forever in the COUR hook" — never mixed with the burn address.

Source: `src/COURFeeVault.sol` `executeBuyback` (`msg.sender != t.feeRecipient → OnlyRecipient` for BUYBACK and
BUYBACK_BURN alike; recipient = `t.feeRecipient` or `Constants.DEAD`), `src/libraries/Constants.sol`
(`MIN_BUYBACK_BPS_OF_RAISE = 40`, `BUYBACK_MAX_POOL_BPS = 200`, `BUYBACK_MAX_DEVIATION_TICKS = 296`,
`HOOK_TWAP_WINDOW = 300`).
