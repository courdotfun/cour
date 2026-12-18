#!/usr/bin/env node
// Single source of truth → app / SDK / indexer. Run from the repo root after `forge build`:
//   node app/scripts/sync-contracts.mjs [--check]
// Reads:  deployments/99901-next.json (deployed COUR set, Elysium) + out/<C>.sol/<C>.json (forge artifacts)
// Writes: app/lib/chain/abi/<C>.json, app/lib/chain/deployment-99901.json, app/lib/chain/excluded-tokens.json
// --check: exits 1 if any written file would change (CI / pre-commit guard). No secrets, no network.
import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from "node:fs";

const CHECK = process.argv.includes("--check");
const CONTRACTS = ["COURFactory", "COURFeeVault", "COURHook", "COURPriceReader", "COURToken"];
const ABI_DIR = "app/lib/chain/abi";

// Uniswap v4 periphery on Elysium — docs/CHAIN_FACTS.md ("re-checked on-chain 2026-12-17").
const PERIPHERY = {
  poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1",
  positionManager: "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518",
  stateView: "0x27ed73ae0652fdcf71d6793412a7525f32be9dfe",
  v4Quoter: "0x379f556c5a748bd7cc9baf0f7a344094ac1814f5",
  universalRouter: "0xa13f7611115752deb2b13813bdde16a5073e4b45",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  whype: "0xba876237b0f021a6c6d852d6c26e107997cc5e81",
  usdc: "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65",
};

const dep = JSON.parse(readFileSync("deployments/99901-next.json", "utf8"));
const firstDeployBlock = Math.min(...dep.txs.deploy.map((t) => t.block));

const files = new Map();
const put = (path, obj) => files.set(path, JSON.stringify(obj, null, 2) + "\n");

for (const c of CONTRACTS) {
  const art = JSON.parse(readFileSync(`out/${c}.sol/${c}.json`, "utf8"));
  if (!Array.isArray(art.abi) || art.abi.length === 0) throw new Error(`no ABI for ${c} — run forge build`);
  put(`${ABI_DIR}/${c}.json`, art.abi);
}

put("app/lib/chain/deployment-99901.json", {
  chainId: dep.chainId,
  block: firstDeployBlock,
  factory: dep.contracts.COURFactory,
  feeVault: dep.contracts.COURFeeVault,
  hook: dep.contracts.COURHook,
  priceReader: dep.contracts.COURPriceReader,
  treasury: dep.treasury,
  ...PERIPHERY,
});

put("app/lib/chain/excluded-tokens.json", {
  note: "Tokens excluded from every listing (market, explore, leaderboard, search, tokenlist, public API lists).",
  tokens: dep.excludeFromListings.map((t) => ({ address: t.token.toLowerCase(), symbol: t.symbol, reason: t.reason })),
});

// ABI files of contracts that are not part of the deployed set are removed.
const stale = readdirSync(ABI_DIR).filter((f) => f.endsWith(".json") && !CONTRACTS.includes(f.replace(/\.json$/, "")));

let changed = 0;
for (const [path, body] of files) {
  const before = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (before === body) continue;
  changed++;
  console.log((CHECK ? "would update " : "updated ") + path);
  if (!CHECK) writeFileSync(path, body);
}
for (const f of stale) {
  changed++;
  console.log((CHECK ? "would remove " : "removed ") + `${ABI_DIR}/${f}`);
  if (!CHECK) unlinkSync(`${ABI_DIR}/${f}`);
}
console.log(changed ? `${changed} change(s)` : "in sync");
if (CHECK && changed) process.exit(1);
