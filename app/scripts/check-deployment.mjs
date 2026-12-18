#!/usr/bin/env node
// On-chain consistency check of app/lib/chain/deployment-99901.json (read-only).
//   RPC_URL=… node app/scripts/check-deployment.mjs     (default: public Elysium RPC)
// Fails (exit 1) if any address has no code, the wiring between the COUR contracts is wrong, or the
// periphery does not point at the same PoolManager. Uses viem (installed in app/).
import { createPublicClient, http, parseAbi } from "viem";
import { readFileSync } from "node:fs";

const d = JSON.parse(readFileSync(new URL("../lib/chain/deployment-99901.json", import.meta.url), "utf8"));
const client = createPublicClient({ transport: http(process.env.RPC_URL || "https://rpc.elysium.kinetiq.xyz") });
const read = (address, sig, args = []) =>
  client.readContract({ address, abi: parseAbi([sig]), functionName: sig.match(/function (\w+)/)[1], args });

let bad = 0;
const ok = (cond, msg) => { console.log((cond ? "ok   " : "FAIL ") + msg); if (!cond) bad++; };
const eq = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

if ((await client.getChainId()) !== d.chainId) { console.log("FAIL chainId"); process.exit(1); }
for (const k of ["factory", "feeVault", "hook", "priceReader", "poolManager", "positionManager", "stateView", "v4Quoter", "universalRouter", "permit2", "whype", "usdc"]) {
  const code = await client.getCode({ address: d[k] });
  ok(code && code.length > 2, `${k} has code (${d[k]})`);
}
ok(eq(await read(d.factory, "function hook() view returns (address)"), d.hook), "factory.hook == hook");
ok(eq(await read(d.feeVault, "function factory() view returns (address)"), d.factory), "feeVault.factory == factory");
ok(eq(await read(d.feeVault, "function hook() view returns (address)"), d.hook), "feeVault.hook == hook");
ok(eq(await read(d.feeVault, "function treasury() view returns (address)"), d.treasury), "feeVault.treasury == treasury");
ok(eq(await read(d.v4Quoter, "function poolManager() view returns (address)"), d.poolManager), "v4Quoter.poolManager == poolManager");
ok(eq(await read(d.positionManager, "function poolManager() view returns (address)"), d.poolManager), "positionManager.poolManager == poolManager");
const deployBlockCode = await client.getCode({ address: d.factory, blockNumber: BigInt(d.block) - 1n });
ok(!deployBlockCode || deployBlockCode === "0x", `factory did not exist before block ${d.block} (start block is not too late)`);
console.log(bad ? `${bad} check(s) FAILED` : "deployment-99901.json consistent with the chain");
process.exit(bad ? 1 : 0);
