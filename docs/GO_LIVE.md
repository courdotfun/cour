# GO LIVE — cour.fun di Elysium (99901) ✅ LIVE 13 Des 2026

| | |
|---|---|
| Promote ke cour.fun + www | **13 Des 2026 15:27 UTC (22:27 WIB)** — deployment `cour-dqu5j8kwo` (master `3ce0e1a`) |
| Produksi sekarang | `cour-50o540c7d-cour1.vercel.app` (`dpl_Gwj3nULK4f7Znayrc226Yym6eis8`, master `67c6189`: + link preview OG, widget demo dihapus) |
| **Rollback** | `npx vercel promote cour-ndw9ntdix-cour1.vercel.app --scope cour1` (app Robinhood lama, master `05d6ea1`). Rollback ringan (Elysium tanpa OG): `cour-dqu5j8kwo-cour1.vercel.app` |
| Env produksi | `INDEXER_URL` → hyperindex-elysium, `RPC_URL_99901` (Alchemy), `PINATA_GATEWAY`; `NEXT_PUBLIC_ENABLE_ROBINHOOD` **tidak di-set** (= mati). Region function sfo1 |
| Kontrak | set `elysium-v1` (tidak diubah): Factory 0x6F0B…ee10, Router 0x6C32…07F6, PriceReaderV4 0xB95A…D006, FeeVault 0x4f07…BB7D; owner 0xBfD4…c488 |

## Preflight (13 Des)
- v8-port bersih & ter-push; typecheck + lint lolos; build Vercel lolos. Merge ke master: konflik hanya `docs/HANDOFF.md` (dua sisi dipertahankan).
- Alchemy Elysium sehat (chainId 99901, ~300 ms). Indexer maju per batch ±50 dtk → selisih 79–474 blok (8–58 dtk). Syarat "< 50 blok" **tidak** terpenuhi; owner memutuskan lanjut dengan batas 120 dtk.
- Git auto-deploy cour-app nonaktif (merge tidak otomatis promote). Alur: `vercel deploy --prod --skip-domain` → cek → `vercel promote`.

## Smoke test produksi (bukti: `docs/evidence/2026-12-13/`)
Script: `app/test/e2e-wallet/golive-smoke.mjs` (Home/stock/Docs/Roadmap, desktop Chrome + WebKit iPhone) dan `golive-connect.mjs` (kunci acak tanpa dana, tanpa transaksi).
- ✅ Judul baru, defaultChainId 99901, switcher Robinhood tersembunyi; 17/17 pair tampil dengan harga; logo tetap setelah reload; tanpa error console (desktop).
- ✅ Connect + SIWE → sesi 99901; wallet mulai di chain 1 → app meminta switch ke 0x1863d.
- ✅ Halaman token (GICOR): harga, market cap $4.0K, recent trades nyata, chart (DOM/SVG). Holders 0 = benar (creator sudah jual semua; saldo on-chain 0).
- ✅ Live trades: 6 trade nyata (35–37 jam lalu). Top users 24h kosong = benar (tidak ada trade 24 jam).
- ✅ Bundle: string demo v9 ("Chad Nvidia", …) dihapus (seam extractor `mock-pair-volume`, `mock-live-launches`).
- ⚠️ Non-kritis: Roadmap memuat teks "Robinhood Chain" (daftar chain rencana, bukan tautan); halaman stock tidak punya label market cap (desain v9); WebKit melaporkan fetch `/api/rpc` yang dibatalkan saat pindah halaman. Beberapa FAIL di log smoke berasal dari selector script (live trades/chart) — sudah dicek manual: data nyata tampil.
- ⏳ Buy/sell nyata di cour.fun: belum. Perlu tes HP owner (Bitget) + tx hash.

## Link preview (13 Des)
Semua halaman v8: tag og/twitter dirender server (`lib/seo/og.ts` via `app/v8doc/route.ts`), gambar `https://cour.fun/og/cour-og.png?v=2`. Halaman token: title `$TICK — paired with PAIR on COUR` + kartu dinamis `/token/<addr>/opengraph-image` (cache 60 dtk, fallback cour-og.png). Diuji dengan UA Twitterbot/TelegramBot/Discordbot: 16 tag di HTML, gambar 200 image/png (219–314 KB).

---

# (Arsip) GO LIVE — Robinhood Chain 4663

> Kondisi SEKARANG: kontrak live di mainnet, **allowlist launch AKTIF** (hanya deployer yang bisa launch),
> **owner = Safe 2-of-3 `0xDca6…7fA2`** (handover opsi (a) SELESAI 2026-11-16 — tx
> `0xf93b0270b7c3bff8da1fcbe22a15dcd352aec8d1f7eed7cf71bbe2edec121b15`; `DEPLOYER_PK` sudah dihapus dari
> `.env`), param produksi 4000/60000, smoke test sukses (lihat `MAINNET_SMOKE_RESULT.md`). Dokumen ini
> adalah urutan langkah menuju pembukaan publik. Tandai: **[WAJIB]** sebelum publik, **[OPSIONAL]** boleh
> menyusul. "Siapa": 🧑 manusia / 🤖 Claude Code. Biaya gas sangat murah di 4663 (~0.0005 ETH/op).

Alamat: factory `0x8e27C8712FD3Ba21374F8b48A82aAf07E2838D42`, feeVault
`0xE412C7e137b3132b454ca38739ad981F9c90b4EB`, priceReader `0x2e1F9eC3dc1064C31F16a7CebC304b7915d0d4dD`,
router `0x24Caa2B0aa97da71C9359F361e3dD43c2a7B1449`, hook `0xFC1bC2f2C0cEA16509dE1C906C8E5a0a322A20cc`.
> **CATATAN**: alamat di atas usang. Deployment AKTIF ada di `deployments/4663.json` / `AUDIT_REPORT.md §5`.

---

## 0. [PENTING] Status deployment vs kode — ✅ final deploy DONE (2026-11-05)
- **Deployment mainnet AKTIF** = tag **`audit-freeze-v1`** (`deployments/4663.json`). Memuat **C-1/L-1/I-1 +
  L-2/L-3/L-4**. Alamat final di §"Alamat (FINAL)" di bawah. **Semua 7 kontrak terverifikasi** di
  robin.etherscan.io (langkah 3 ✅, `docs/VERIFICATION.md`).
- Allowlist **AKTIF**, **owner = Safe 2-of-3** `0xDca6…7fA2` (✅ handover opsi (a) selesai 2026-11-16;
  `owner()==Safe`, `pendingOwner()==0` di 4 kontrak). Dua deployment lama di-pause & DEPRECATED.
- **Sudah selesai:** amankan key (1 ✅ — `DEPLOYER_PK` dihapus), multisig (4 ✅ — Safe 2-of-3),
  handover ke Safe (opsi a ✅ — **owner final**). **Sisa menuju publik:** audit independen (2), legal (6),
  indexer/frontend (8), monitoring (9) → baru buka allowlist (10). Jika audit minta perubahan →
  `audit-fix-v1` + redeploy (`docs/audit/POST_AUDIT_PLAYBOOK.md`).
- **KEPUTUSAN 2026-12-03 (go-live): Timelock 48 jam TIDAK dipakai.** Safe 2-of-3 `0xDca6…7fA2` tetap
  **owner langsung** keempat kontrak. Langkah 5 (handover Timelock) **dihapus** — bukan ditunda. Alasan +
  risiko: `docs/DECISIONS.md` & `docs/RISKS.md` (2026-12-03).

### Alamat (FINAL, tag audit-freeze-v1)
factory `0x771a90Ff8E9Be8dC9091494D9466C35D162c0f4C`, feeVault `0x69263a34BebDeF24Db3384bfdf9c52794B3a0C76`,
hook `0xD516b7F1F5F8556b731c5eaA1F0B0E19b080A0CC`, router `0x835Afd54F9BA20b18b6807B44886123E85A586f9`,
priceReader `0xF7C914E7B7580a7653DcC3b7574bf041F615e359`, curveImpl `0x7E9dc67a6e0ADF7F35045569efdaE1424D023c00`,
graduationImpl `0xD98f73470D88CDFaCc55a63D34A341bC53efFCc7`.

---

## 1. [✅ WAJIB — SELESAI 2026-11-16] Amankan private key deployer — 🧑
- **Status: SELESAI** — kunci deployer di-backup ke hardware wallet dan **`DEPLOYER_PK` sudah dihapus
  dari `.env`** setelah handover ke Safe terbukti on-chain.
- **Hasil**: admin ops **tidak lagi** butuh `.env`/`DEPLOYER_PK` — semua lewat Safe 2-of-3
  (MetaMask `script/safe/signer.html`, owner tanda tangan `eth_signTypedData_v4`). Tak ada CI/layanan
  yang bergantung pada `DEPLOYER_PK`.

## 2. [WAJIB] Audit pihak ketiga — 🧑
- **Apa**: kirim `docs/AUDIT_SCOPE.md` + repo (commit final) ke auditor. Perbaiki temuan High/Medium
  sebelum publik. Jalankan ulang Slither/Aderyn di mesin Anda.
- **Catatan**: kontrak SUDAH di mainnet (tertutup) tanpa audit — ini risiko yang diterima untuk uji
  terbatas (lihat `RISKS.md`). **Jangan buka allowlist sebelum audit.**
- **Biaya**: biaya auditor.
- **Selesai bila**: laporan audit bersih / temuan tertangani; jika butuh perubahan kontrak → redeploy
  (ulangi langkah deploy di DEPLOY.md, allowlist tetap aktif).

## 3. [WAJIB] Verifikasi kontrak di explorer — 🧑/🤖
- **Apa**: verifikasi semua kontrak di robin.etherscan.io (butuh API key v2) atau UI Blockscout.
- **Perintah**: lihat `MAINNET_SMOKE_RESULT.md` §"Verifikasi kontrak" (perintah + constructor args siap).
- **Biaya**: ~0 (butuh API key gratis dari robin.etherscan.io).
- **Selesai bila**: semua 7 kontrak "verified" di explorer.

## 4. [✅ WAJIB — SELESAI] Buat Safe multisig + handover owner ke Safe (opsi a) — 🧑
- **Status: SELESAI** — Safe v1.4.1 2-of-3 `0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2` live di 4663
  (`07_DeploySafe`). Karena `app.safe.global` tak mendukung 4663, Safe dikendalikan tanpa UI via
  `cast`/MetaMask (`script/safe/`). `MULTISIG` sudah di `.env` + `deployments/4663.json`.
- **Owner handover (opsi a) SELESAI 2026-11-16** — Safe meng-`acceptOwnership()` keempat kontrak
  (MultiSend, safeTxHash `0x50e1…6ed1`), tx `0xf93b0270b7c3bff8da1fcbe22a15dcd352aec8d1f7eed7cf71bbe2edec121b15`
  (block 115869100). `owner()==Safe`, `pendingOwner()==0` terverifikasi on-chain.

## 5. [DIHAPUS 2026-12-03] ~~Hand over ke Timelock 48 jam~~ — Safe tetap owner langsung
- **KEPUTUSAN (user, go-live):** Timelock 48 jam **TIDAK dipakai.** Safe 2-of-3 `0xDca6…7fA2` tetap
  **owner langsung** factory/priceReader/feeVault/router (status final dari opsi a, 2026-11-16). Langkah
  `04_HandOver` **tidak dijalankan**.
- **Alasan**: Safe sudah 2-of-3 (tak ada single-key), allowlist masih jadi gate launch sampai dibuka,
  dan delay 48 jam justru memperlambat respons insiden di minggu-minggu awal live. Trade-off (tak ada
  delay publik terpaksa pada owner ops) diterima untuk launch — lihat `docs/RISKS.md` & `docs/DECISIONS.md`
  (2026-12-03). Timelock bisa dipasang nanti lewat satu Safe tx bila diinginkan.

## 6. [WAJIB] Review legal / geo-block / US persons — 🧑
- **Apa**: pembatasan sekuritas, larangan US persons (token saham Robinhood tidak untuk US persons),
  geo-blocking di frontend, ToS. Ini layer frontend/legal, bukan kontrak.
- **Selesai bila**: nasihat hukum diperoleh; geo-block & disclaimer siap di frontend.

## 7. [OPSIONAL/bertahap] Konfigurasi stock tambahan — 🧑/🤖
- **Apa**: allowlist stock lain (TSLA/AAPL/SPY/…) + set ref pool v3 + `router.setEthInPath` per stock.
- **Perintah per stock** (via multisig/timelock setelah handover):
  ```
  factory.setStock(<stock>, true, <poolV3 stock/USDG>, RefKind.USDG)
  priceReader.bumpCardinality(<pool>, 600)   # bila TWAP belum matang
  router.setEthInPath(<stock>, abi.encodePacked(WETH, 100, USDG, <feeStock>, <stock>))
  ```
- **Enumerasi**: scan event `PoolCreated` v3 Factory `0x1f7d…2EfA` untuk pasangan stock/USDG & stock/WETH.
- **Selesai bila**: tiap stock target allowlisted + TWAP tersedia + path ETH-in terkonfigurasi.

## 8. [WAJIB untuk publik] Indexer + frontend — 🧑/🤖
- **Apa**: indexer (Ponder/Envio) membaca event (`TokenLaunched`, `CurveTrade`, `Graduated`, `FeeTaken`,
  dll — lihat `libraries/Events.sol`) dari alamat mainnet; frontend memanggil `COURRouter` untuk
  buy/sell/buyWithETH dan menampilkan kurva/holders/fee.
- **Selesai bila**: UI bisa launch (saat allowlist dibuka), trade, dan menampilkan data real-time dari 4663.

### 8.1 [✅ DONE] Promote cour.fun → cour-app (Next.js)
- **Waktu promote: 2026-12-09 19:34 UTC** (= 2026-12-10 02:34 WIB). Domain `cour.fun` + `www.cour.fun`
  dipindah dari project `frontend` (Vite lama) ke `cour-app` (Next.js) via Vercel CLI (`domains add --force`).
  Deploy prod `cour-app` = commit **`34c211b`** (`/api/version` == HEAD).
- **Verifikasi (semua ✅):** `https://cour.fun` 200 + SSL valid; `www.cour.fun` → 308 → apex;
  `/api/version` == HEAD; `/api/upload` GET → 405 (endpoint hidup, tolak GET); risk popup modal muncul
  (Chrome+Edge, 1920+390); **0 CSP violation, 0 console error** desktop + HP; data token/stock tampil
  (NVDA harga nyata ~$131); geo-block **sekarang di-wire** (middleware rewrite → `/blocked`; US diblok per
  brief, list final = keputusan legal — langkah 6). Indikator lag indexer tampil di chart bila > 2 menit.
- **Gate lag indexer di-LONGGARKAN** oleh user (harga & trading baca on-chain langsung; allowlist masih
  tertutup). Perbaikan lag menyusul sebelum allowlist dibuka (langkah 10).
- **Project `frontend` (Vite lama) DIHAPUS 2026-12-11** atas instruksi user, setelah trading/claims live,
  e2e wallet 11/11 PASS (fork 4663, Chrome+Edge) dan smoke prod 32/32 PASS. Vercel kini hanya punya
  **satu project: `cour-app`** (root `app/`, git-connected ke `master`). Sebelumnya `frontend` masih
  tersambung ke repo dan gagal build di setiap push (sumber "20× failed"); sambungan itu diputus dulu,
  lalu project dihapus.
- **Rollback (instan, DNS tak berubah) = deployment sebelumnya di `cour-app`:**
  ```
  cd app
  npx vercel ls cour-app --prod --scope cour1          # pilih deployment Ready yang terakhir sehat
  npx vercel rollback <deployment-url> --scope cour1   # alias cour.fun + www pindah ke deployment itu
  curl -s https://cour.fun/api/version                 # cek sha = commit deployment itu
  ```
  Catatan: setelah `vercel rollback`, auto-promote push berikutnya ditahan Vercel sampai
  `npx vercel promote <url-terbaru> --scope cour1` (atau undo rollback di dashboard). Untuk rollback
  kode yang permanen: `git revert <sha> && git push` (Vercel build ulang dari master).
  Rollback indexer (bila HyperIndex bermasalah): set env `INDEXER_URL` cour-app ke URL Ponder lama
  (selama service Ponder masih ada) lalu `npx vercel redeploy <url-prod> --target production --scope cour1`.

## 9. [WAJIB] Monitoring & respons insiden — 🧑/🤖
- **Apa**: alert on-chain (graduasi, buyback, deviasi harga, fee), dashboard treasury, runbook insiden,
  dan kemampuan `setLaunchesPaused(true)` via multisig bila ada anomali (menghentikan launch baru;
  tidak menyentuh token lama).
- **Selesai bila**: alerting live + prosedur pause teruji di testnet/fork.

## 10. [WAJIB — LANGKAH TERAKHIR] Buka allowlist ke publik — 🧑 (via Safe 2-of-3)
- **Prasyarat**: langkah 1–4, 6, 8, 9 selesai (audit bersih, verifikasi, legal, indexer/frontend,
  monitoring). Ownership sudah di Safe 2-of-3 (final, tanpa Timelock).
- **Apa**: matikan gating allowlist agar siapa pun bisa launch.
- **Perintah** (ditandatangani langsung oleh Safe 2-of-3 — tanpa delay Timelock): `setLaunchAllowlistEnabled(false)`.
  File Safe tx EIP-712 siap tanda tangan: `script/safe/openAllowlist.safe-tx.json` (via `script/safe/signer.html`).
  ```
  factory.setLaunchAllowlistEnabled(false)
  ```
- **Biaya**: ~0.0002 ETH.
- **Selesai bila**: `launchAllowlistEnabled() == false`; gate "invite-only" di UI hilang otomatis
  (dibaca on-chain); peluncuran publik pertama berhasil & termonitor.

---

### Ringkasan wajib-sebelum-publik
Amankan kunci (1) → Audit (2) → Verifikasi (3) → Multisig/owner=Safe (4, final tanpa Timelock) → Legal (6) →
Indexer/Frontend (8) → Monitoring (9) → **baru** Buka allowlist (10, via Safe 2-of-3). Langkah 5
(Timelock) **dihapus**; langkah 7 (stock tambahan) bertahap/opsional. Jangan lewati 2 sebelum 10.
