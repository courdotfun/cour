# INTERNAL — selling the team's Robinhood Chain tokens (not for public docs)

Robinhood is hidden on every frontend until the relaunch (owner decision 12 Dec). The contracts on
Robinhood Chain (4663) keep working; sell directly on the explorer with the wallet that holds the tokens.

Contracts (Robinhood, verified on robin.etherscan.io): Router `0x835Afd54F9BA20b18b6807B44886123E85A586f9`.

1. Open `https://robin.etherscan.io/token/<TOKEN>` → *Contract* → *Write Contract* → **Connect to Web3** (MetaMask on Robinhood Chain 4663).
2. `approve(spender = 0x835Afd54F9BA20b18b6807B44886123E85A586f9, amount = <tokensIn in wei, 18 decimals>)` → confirm.
3. Router `0x835Afd54…86f9` → *Read Contract* → `quoteSell(token, tokensIn)` → note `stockOut`.
4. Router → *Write Contract* → `sell(token, tokensIn, minOut = stockOut × 0.99, deadline = now + 600 (unix seconds))` → confirm.
5. You receive the pair stock token (e.g. NVDA). To turn it into ETH use any Robinhood-chain DEX UI, or keep it.

Graduated tokens trade on their Uniswap v4 pool instead (the router handles both through `sell`).
Check `curve.graduated()` first if `sell` reverts with `Graduated`.
