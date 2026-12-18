#!/usr/bin/env node
// Verify COUR contracts on the Kinetiq Elysium explorer (Blockscout, Etherscan-compatible API) with an explicit
// MIT licence (licenseType=3): the explorer does not read the SPDX line, and `forge verify-contract` does not send
// a licence, so contracts verified with forge show "License: None".
//
// Usage
//   node script/verify/verify.mjs --address 0x… --contract src/COURHook.sol:COURHook [--args 0x…] [--dry-run]
//   node script/verify/verify.mjs --token 0x…  [--dry-run]     # a token launched by COURFactory (args read on-chain)
//
// Profiles: COURHook is compiled with the `hook` profile (optimizer runs 2000); everything else with `default`.
// Env: EXPLORER_API (default https://elysium.kinetiq.xyz/explorer/api), RPC_URL (default public Elysium RPC).
// Needs Foundry (forge, cast). Sends nothing in --dry-run. No secrets are used or needed.
import { execFileSync } from "node:child_process";

const API = process.env.EXPLORER_API || "https://elysium.kinetiq.xyz/explorer/api";
const RPC = process.env.RPC_URL || "https://rpc.elysium.kinetiq.xyz";
const COMPILER = "v0.8.26+commit.8a97fa7a";
const LICENSE_MIT = "3";

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const flag = (k) => argv.includes(k);
const dry = flag("--dry-run");
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(a || "");

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const cast = (...a) => run("cast", a);

function standardJson(address, contract, profile) {
  return run("forge", [
    "verify-contract", address, contract, "--show-standard-json-input",
    "--compiler-version", "0.8.26", "--chain", "99901", "--compilation-profile", profile,
  ]);
}

/** constructor args of a COURToken, rebuilt from its own immutables + the factory's hook */
function tokenArgs(token) {
  const call = (sig) => cast("call", token, sig, "--rpc-url", RPC);
  const name = JSON.parse(call("name()(string)"));
  const symbol = JSON.parse(call("symbol()(string)"));
  const uri = JSON.parse(call("metadataURI()(string)"));
  const quote = call("quote()(address)");
  const creator = call("creator()(address)");
  const holderRewards = call("holderRewards()(address)");
  const factory = call("factory()(address)");
  const hook = cast("call", factory, "hook()(address)", "--rpc-url", RPC);
  return cast("abi-encode", "constructor(string,string,string,address,address,address,address)",
    name, symbol, uri, quote, creator, holderRewards, hook);
}

async function submit({ address, contract, profile, args }) {
  const source = standardJson(address, contract, profile);
  const body = new URLSearchParams({
    module: "contract",
    action: "verifysourcecode",
    contractaddress: address,
    sourceCode: source,
    codeformat: "solidity-standard-json-input",
    contractname: contract,
    compilerversion: COMPILER,
    constructorArguements: (args || "").replace(/^0x/, ""), // (sic) Etherscan field name
    licenseType: LICENSE_MIT,
  });
  const summary = { address, contract, profile, compiler: COMPILER, licenseType: "3 (MIT)",
    sourceBytes: source.length, constructorArgsBytes: ((args || "").length - 2) / 2 };
  if (dry) { console.log("DRY RUN — nothing sent:", JSON.stringify({ ...summary, constructorArgs: args || "0x" }, null, 2)); return; }
  const r = await fetch(API, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } });
  const j = await r.json().catch(() => ({}));
  if (j.status !== "1") throw new Error(`submit failed (${r.status}): ${JSON.stringify(j)}`);
  const guid = j.result;
  console.log("submitted", address, "guid", guid);
  for (let i = 0; i < 40; i++) {
    await new Promise((res) => setTimeout(res, 3000));
    const s = await (await fetch(`${API}?module=contract&action=checkverifystatus&guid=${encodeURIComponent(guid)}`)).json();
    console.log("  status:", s.result);
    if (/pass|verified/i.test(s.result || "")) return;
    if (/fail|unable/i.test(s.result || "")) throw new Error(`verification failed: ${s.result}`);
  }
  throw new Error("timed out waiting for the explorer");
}

const token = opt("--token");
const address = token || opt("--address");
if (!isAddr(address)) { console.error("give --address 0x… --contract path:Name, or --token 0x…"); process.exit(2); }
const contract = token ? "src/COURToken.sol:COURToken" : opt("--contract");
if (!contract) { console.error("--contract path:Name is required"); process.exit(2); }
const profile = opt("--profile") || (contract.endsWith(":COURHook") ? "hook" : "default");
const args = token ? tokenArgs(token) : opt("--args");
if (args && !/^0x([0-9a-fA-F]{2})*$/.test(args)) { console.error("--args must be 0x-prefixed hex"); process.exit(2); }

submit({ address, contract, profile, args }).catch((e) => { console.error(e.message); process.exit(1); });
