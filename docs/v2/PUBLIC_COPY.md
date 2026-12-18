# Public copy for the new COUR contracts (staged — ship at go-live)

Internal file. These texts replace the matching sections of `app/lib/docs/v2.ts` (Fees, Fee modes) and
`docs/INTEGRATION_KIT.md` (→ `node app/scripts/gen-docs-kit.mjs`) **when the new contracts go live**, not before:
today the public docs describe the contracts that are live. Rule: the public copy says "COUR", never v1/v2.
Source of truth for every number: `src/libraries/Constants.sol`, `src/COURHook.sol`, `src/COURFeeVault.sol`.

## Fees — anti-snipe tax (owner decision D-B)

> **Anti-snipe tax.** For the first 5 seconds after a launch, buys pay an extra tax on top of the creator fee:
> 99 % × ((5 − t) / 5)^6 of the buy, where t is whole seconds since launch (t=0: buys revert · t=1: 25.95 % ·
> t=2: 4.62 % · t=3: 0.41 % · t=4: 0.006 % · from t=5: 0). **100 % of the anti-snipe tax goes to the COUR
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
