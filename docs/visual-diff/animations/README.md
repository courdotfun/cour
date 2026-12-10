# Animation parity recordings — app vs v8

Short screen recordings (Chrome, 1280×800) comparing the live app (cour.fun) against
`design/cour-v8.html` for the key animations. Pairs: `<name>_app.webm` vs `<name>_v8.webm`.

| name | what |
|---|---|
| orbit | hero coin-orbit animation (home promo) |
| carousel | promo carousel slide transitions (next × 3) |
| oink | Oink mascot → chat panel open |
| modal | risk/welcome modal entrance |

Captured 2026-12-10. Re-record: `node app/scripts/record-anims.mjs app` and `… v8`.
Toast recording pending (toasts not yet ported — see V8_FEATURE_CHECKLIST.md).
