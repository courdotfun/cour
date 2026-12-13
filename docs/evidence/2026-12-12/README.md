# Evidence 2026-12-12: public launch + buy from phone (Bitget iOS, preview.cour.fun, chain 4663)

Verified on-chain on 2026-12-12 (archive RPC). Decoded receipts: `tst-launch-0x325cfbce.json` and
`tst-buy-0xa0d6a566.json` (made with `app/scripts/decode-tx.mjs`).

> **Correction to the report:** the tx given as "launch" (`0xa0d6…1957`) is the **buy**. The launch
> is `0x325cfbce…876e`, found from the factory's `TokenLaunched` event for this token.

## Launch
| Field | Value |
|---|---|
| Tx | [`0x325cfbce…876e`](https://robin.etherscan.io/tx/0x325cfbcef4095d6c560304abde97ed6eadb6d624889eb63e5f944232825f876e) |
| Status / block / time | success / 135,683,347 / 2026-12-11 17:05:03 UTC, gas 1,984,325 |
| From = creator | `0x3b4f9a424aeca0F3275981d5eAd349c62ec9BD85` (EIP-7702 delegated EOA, designator → `0x1c08…a174`) |
| To | factory `0x771a…0f4C` (deployments/4663.json, audit-freeze-v1), `createToken` |
| Params | name "TEST", symbol "TST", stock NVDA `0xd060…9EEC`, creatorFeeBps **300**, creatorMode **0** (CREATOR), feeRecipient = creator, initialBuyStock 0, metadataURI `ipfs://Qmc2iZF34HZtonpCdQGJpfa2uSgqgKw4nr5mPqvFnZL7yB` |
| `TokenLaunched` | token `0xE2aBA9566e02f1D85340D143A3FBB3a8Cb7921ad`, curve `0xC632c94b78ef899af40f917CB243a16d7A2bd224`, creator `0x3b4f…BD85`, startPriceX 31,619,973,951 |
| Public launch | `launchAllowlistEnabled() = false` and `launchAllowlist(0x3b4f…) = false`, so the launch came from a **non-allowlisted** wallet: the public launch works |
| Curve views | `creator()` = `0x3b4f…BD85`, `token()` = TST, `stock()` = NVDA, graduated=false |
| FeeVault | `feeRecipient(TST)` = creator, `modeOf(TST)` = 0 (CREATOR) |

## Buy
| Field | Value |
|---|---|
| Tx | [`0xa0d6a566…1957`](https://robin.etherscan.io/tx/0xa0d6a566b05b4111f3fc967bcd5a4ca2efef7731aeb3b5625ed531a010631957) |
| Status / block / time | success / 135,684,699 / 2026-12-11 17:07:22 UTC (2 min 19 s after the launch) |
| From | `0x3b4f…BD85` (same wallet as the creator) → router `0x835A…86f9` `buyWithETH(TST, minTokens 34,650.903…, deadline 2026-12-11 17:27:14 UTC)`, value 0.0001 ETH |
| Path | 0.0001 WETH → 0.144399 USDG → 0.001141484278572068 NVDA |
| `CurveTrade` (curve `0xC632…d224`) | isBuy=true, tokenAmount **35,015.954332659772068998 TST** (≥ minTokens, about 1% slippage headroom), fee 34,244,528,357,163 NVDA raw (**3.0%** = creatorFeeBps 300), tax 0 |
| `FeeTaken` | creator side 27,395,622,685,731 / platform 6,848,905,671,432 (80/20) |
| Only trade so far | `CurveTrade` logs on the curve from the launch block to head: just this one |
| Balance after | wallet holds **35,015.954332659772068998 TST**, which equals tokenAmount |
| Claimable fee | `FeeVault.creatorOwed(TST)` = **27,395,622,685,731 NVDA raw (0.0000273956 NVDA)**, which equals toCreatorSide. Claim path: `FeeVault.claim(TST)` from the fee recipient `0x3b4f…` |

## Note on wallets
The CSMOKE buy (2026-12-11 evidence) came from `0x4e28…EE0E`. This launch and buy came from
`0x3b4f…BD85`. These are two different addresses, both EIP-7702 delegated. Please confirm that both are
your accounts (for example two accounts in Bitget). If they are, everything above checks out.
