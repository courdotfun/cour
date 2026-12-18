#!/usr/bin/env node
// For each deployed contract: build the standard JSON exactly as script/verify/verify.mjs does, compile it with
// plain solc 0.8.26, and compare the runtime code with the chain (immutables masked). Usage (repo root): node script/verify/match-bytecode.mjs <rpc> <solc-0.8.26 path> "addr|path:Name|profile" ...
import { execFileSync } from "node:child_process";
const [rpc, solc, ...items] = process.argv.slice(2);
const run = (c, a, input) => execFileSync(c, a, { encoding: "utf8", maxBuffer: 256 << 20, input}).trim();
let bad = 0;
for (const it of items) {
  const [address, contract, profile] = it.split("|");
  const sj = run("forge", ["verify-contract", address, contract, "--show-standard-json-input", "--compiler-version", "0.8.26", "--chain", "99901", "--compilation-profile", profile]);
  const input = JSON.parse(sj);
  input.settings.outputSelection = { "*": { "*": ["evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } };
  const out = JSON.parse(run(solc, ["--standard-json"], JSON.stringify(input)));
  const errs = (out.errors || []).filter((e) => e.severity === "error");
  if (errs.length) { console.log(contract, "COMPILE ERROR", errs[0].formattedMessage); bad++; continue; }
  const [file, name] = contract.split(":");
  const c = out.contracts[file][name];
  let local = c.evm.deployedBytecode.object;
  let chain = run("cast", ["code", address, "--rpc-url", rpc]).replace(/^0x/, "");
  for (const refs of Object.values(c.evm.deployedBytecode.immutableReferences || {}))
    for (const { start, length } of refs) {
      const z = "0".repeat(length * 2);
      chain = chain.slice(0, start * 2) + z + chain.slice((start + length) * 2);
      local = local.slice(0, start * 2) + z + local.slice((start + length) * 2);
    }
  const ok = local === chain;
  if (!ok) bad++;
  console.log(ok ? "MATCH " : "DIFF  ", contract.padEnd(42), profile.padEnd(8), "runs", input.settings.optimizer.runs, "viaIR", input.settings.viaIR, "bytes", chain.length / 2, ok ? "" : `local ${local.length / 2}`);
}
process.exit(bad ? 1 : 0);
