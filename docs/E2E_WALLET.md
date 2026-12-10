# Wallet E2E (real app UI, injected wallet, anvil fork of 4663)

Proves the on-chain flows through the UI — not just the feature functions.

```bash
# 1. fork Robinhood Chain (chainId must stay 4663)
anvil --fork-url "$RH_RPC_URL" --chain-id 4663 --port 8545
# 2. fork-only setup: allowlist the test account by impersonating the owner Safe ON THE FORK
#    (anvil local state — NOT a Safe transaction) + buy NVDA through the router's v3 path
cd app && node test/e2e-wallet/setup-fork.mjs
# 3. build + serve the app pointed at the fork (loopback RPC is allowed by the CSP only then)
bash test/e2e-wallet/serve-fork.sh build && bash test/e2e-wallet/serve-fork.sh start   # :3101
# 4. run (Chrome by default; BROWSER_CHANNEL=msedge for Edge)
node test/e2e-wallet/wallet-flow.mjs
```

Injected wallet = EIP-1193 provider + EIP-6963 announce in the page; Node answers each
request (anvil dev key #0 signs SIWE + txs; everything else goes to the fork RPC).
`/api/upload` is intercepted so no test data is pinned to IPFS.

Flow (11 steps, all must PASS): connect → network signature (SIWE chainId 4663 via the
header network menu; Elysium listed but disabled) → buyWithETH → buy with NVDA (approve +
buy) → sell 50% (proceeds in NVDA) → launch CREATOR → claim → launch HOLDERS + claimHolder →
launch BUYBACK + executeBuyback → graduate (buy through the curve end) → buy + sell on the v4 pool.

Last run 2026-12-11: **ALL PASS in Chrome and Edge, 0 JS console errors.**
Notes: anvil only mines on txs, so the test mines a block after waiting out the 5 s
anti-snipe window (mainnet has ~10 blocks/s). Buyback needs the 2%-of-liquidity cap to exceed
the on-chain $50 minimum, hence a 4 ETH buy first.
