#!/usr/bin/env node
// config.yaml must match src/deployment.json (generated from deployments/99901-next.json): addresses + start block.
// Exit 1 on any mismatch. Run: node scripts/check-config.mjs (from hyperindex/).
import { readFileSync } from "node:fs";

const yaml = readFileSync(new URL("../config.yaml", import.meta.url), "utf8").toLowerCase();
const dep = JSON.parse(readFileSync(new URL("../src/deployment.json", import.meta.url), "utf8"));
let bad = 0;
const want = (cond, msg) => { console.log((cond ? "ok   " : "FAIL ") + msg); if (!cond) bad++; };
for (const [name, key] of [["courfactory", "factory"], ["courhook", "hook"], ["courfeevault", "feeVault"]]) {
  const re = new RegExp(`- name: ${name}\\s+address: "(0x[0-9a-f]{40})"`);
  const m = yaml.match(re);
  want(m && m[1] === dep[key], `${name} address = deployment.json ${key}`);
}
const sb = yaml.match(/start_block: \$\{envio_start_block_99901:-(\d+)\}/);
want(sb && Number(sb[1]) === dep.startBlock, `start_block = ${dep.startBlock}`);
want(!/4663|robinhood|courrouter|courcurve/.test(yaml), "no removed network / previous contract names");
process.exit(bad ? 1 : 0);
