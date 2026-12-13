# Launch day log

## 2026-12-11 — launches opened to everyone (openAllowlist EXECUTED)

| | |
|---|---|
| Action | Safe 2-of-3 `0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2` → `COURFactory.setLaunchAllowlistEnabled(false)` |
| Tx | [`0xefa2615494660d8e8073fed96579e1509def42021cf413475ec9e7816f134a33`](https://robin.etherscan.io/tx/0xefa2615494660d8e8073fed96579e1509def42021cf413475ec9e7816f134a33) |
| Time | 2026-12-11 16:28:04 UTC (23:28:04 WIB), block 135661600 |
| Executor | `0x4e284abb6881c5a62753088bb0e11cb9c447ee0e` |
| Receipt | status 1; logs: `LaunchAllowlistEnabledSet` (factory) + `ExecutionSuccess` (Safe) |
| State after | `launchAllowlistEnabled()` = **false**; Safe `nonce()` 1 → **2** |
| cour.fun | `/api/launch-status` → `{"allowlistEnabled":false}`; the create gate reads the chain (no static cache), so the invite-only gate is gone for every wallet |
| Safe tx file | `script/safe/openAllowlist.safe-tx.json` marked `EXECUTED` |

Next: a real public launch from a non-allowlisted wallet (owner, from the phone) — checklist in the session report.
