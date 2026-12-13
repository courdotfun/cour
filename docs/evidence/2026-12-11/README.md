# Evidence 2026-12-11: phone buy of CSMOKE (Bitget iOS, Robinhood Chain 4663)

Verified on-chain on 2026-12-12 against the archive RPC (`PONDER_RPC_URL_4663`).
Decoded receipt: `csmoke-buy-0xb5de7e51.json` (made with `app/scripts/decode-tx.mjs`).

| Field | Value |
|---|---|
| Tx | [`0xb5de7e51…78da`](https://robin.etherscan.io/tx/0xb5de7e51591c6493d4a31e198fc4a7f483cdf14b17ebbcbfa659d66c1ffb78da) |
| Status / block / time | success / 135,675,080 / 2026-12-11 16:50:54 UTC |
| Wallet (tx.from, trader) | `0x4e284Abb6881C5a62753088bB0e11cb9c447EE0E` |
| Called contract | `0xdb9b1e94…7db3`, `redeemDelegations(bytes[],bytes32[],bytes[])` → emitted `RedeemedDelegation` |
| Wallet type | EIP-7702 delegated EOA (code `0xef0100` + `63c0c19a…dae32b`). The wallet sent the buy as a delegated call, not a plain router call |
| Router call (inner) | `buyWithETH` on router `0x835A…86f9` (deployments/4663.json), value 0.0001 ETH |
| Path | 0.0001 WETH → 0.143226 USDG (v3 `0x52e6…71Ca`) → 0.001134069945005449 NVDA (v3 `0xd4EB…14a3`) |
| Curve | `0x3cA2A107610Ce3186d63D466b12ee4f94b59DF3B` (token `0x9662F473…A7bC` "COUR Smoke" / CSMOKE, stock NVDA, creator = deployer `0x1eb2…030b`) |
| `CurveTrade` | isBuy=true, stockAmount 1,134,069,945,005,449, tokenAmount **54,158.348761611266088288 CSMOKE**, fee 56,703,497,250,273 (NVDA raw), tax 0 |
| `FeeTaken` | stockFee 56,703,497,250,273 → creator side 45,362,797,800,219 / platform 11,340,699,450,054 (80/20) |
| Balance after (read 2026-12-12, block ≈135.69M) | wallet holds **54,158.348761611266088288 CSMOKE**, which equals tokenAmount. No other CSMOKE moves since |
| Curve state now | graduated=false, progressBps=0 (tiny buys), vS=21.3138 NVDA, vT=1.0714e9 |

Verdict: **OK**. The buy hit the right curve and router, the amounts match the events, the fee split is
80/20, and the balance equals the minted output.
