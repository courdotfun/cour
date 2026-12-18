#!/usr/bin/env node
// LOCAL ANVIL FORK ONLY. Applies the proposed COURPriceReader routes (script/owner/routes.json — the exact parameters
// of the admin.html buttons) as the owner ON THE FORK, then launches one token per routed asset as a normal user
// with startMcQuote = 0 and checks: tryUsd ok, Factory accepts the quote as USD-priced, start market cap = $4,000.
// Usage: FORK_RPC=http://127.0.0.1:<port> node scripts/route-apply-check.mjs
import { createPublicClient, createTestClient, createWalletClient, decodeEventLog, http, parseAbi, parseEther, zeroAddress } from "viem";
import { readFileSync } from "node:fs";

const RPC = process.env.FORK_RPC ?? "";
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(RPC)) throw new Error("local anvil fork only");
const dep = JSON.parse(readFileSync(new URL("../lib/chain/deployment-99901.json", import.meta.url), "utf8"));
const routes = process.env.ROUTES_FILE ? JSON.parse(readFileSync(process.env.ROUTES_FILE, "utf8")).routes : JSON.parse(readFileSync(new URL("../../script/owner/routes.json", import.meta.url), "utf8")).routes;
const factoryAbi = JSON.parse(readFileSync(new URL("../lib/chain/abi/COURFactory.json", import.meta.url), "utf8"));
const t = { timeout: 120_000 };
const pc = createPublicClient({ transport: http(RPC, t) });
const tc = createTestClient({ mode: "anvil", transport: http(RPC, t) });
const KEY = "(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)";
const prAbi = parseAbi([
  "function owner() view returns (address)",
  `function setRoute(address asset,${KEY} primary,address primaryQuote,${KEY} secondary,address secondaryQuote,uint16 maxDevBps)`,
  "function tryUsd(address) view returns (bool ok, uint256 priceX18, uint256 depthUsd)",
  "function hasRoute(address) view returns (bool)",
]);
const erc = parseAbi(["function transfer(address,uint256) returns (bool)", "function approve(address,uint256) returns (bool)", "function decimals() view returns (uint8)"]);
const send = async (from, address, abi, functionName, args, value = 0n) => {
  await tc.impersonateAccount({ address: from });
  await tc.setBalance({ address: from, value: parseEther("10") });
  const w = createWalletClient({ account: from, transport: http(RPC, t) });
  const r = await pc.waitForTransactionReceipt({ hash: await w.writeContract({ chain: null, address, abi, functionName, args, value }) });
  if (r.status !== "success") throw new Error(`${functionName} reverted`);
  return r;
};
const NONE = { currency0: zeroAddress, currency1: zeroAddress, fee: 0, tickSpacing: 0, hooks: zeroAddress };
const owner = await pc.readContract({ address: dep.priceReader, abi: prAbi, functionName: "owner" });
const fOwner = await pc.readContract({ address: dep.factory, abi: factoryAbi, functionName: "owner" });
if (await pc.readContract({ address: dep.factory, abi: factoryAbi, functionName: "launchesPaused" })) await send(fOwner, dep.factory, factoryAbi, "setLaunchesPaused", [false]);
const USER = "0x000000000000000000000000000000000000fa11";
let bad = 0;
for (const r of routes) {
  // VERIFY_LIVE=1: check the routes already set on mainnet (no setRoute on the fork)
  if (process.env.VERIFY_LIVE !== "1") await send(owner, dep.priceReader, prAbi, "setRoute", [r.asset, r.primary, r.primaryQuote, r.secondary ?? NONE, r.secondaryQuote ?? zeroAddress, r.maxDevBps]);
  else if (!(await pc.readContract({ address: dep.priceReader, abi: prAbi, functionName: "hasRoute", args: [r.asset] }))) { console.log(`FAIL ${r.symbol} no route on mainnet`); bad++; continue; }
  const [ok, px, depth] = await pc.readContract({ address: dep.priceReader, abi: prAbi, functionName: "tryUsd", args: [r.asset] });
  const dec = Number(await pc.readContract({ address: r.asset, abi: erc, functionName: "decimals" }));
  const probe = 10n ** BigInt(dec) / 100n;
  await send(dep.poolManager, r.asset, erc, "transfer", [USER, probe * 2n]); // fork-only funding for the 0.01 probe
  await send(USER, r.asset, erc, "approve", [dep.factory, probe * 2n]);
  const fee = await pc.readContract({ address: dep.factory, abi: factoryAbi, functionName: "launchFee" });
  const rc = await send(USER, dep.factory, factoryAbi, "createToken", [{ name: `R ${r.symbol}`, symbol: `R${r.symbol.slice(0, 4)}`, metadataURI: "", quote: r.asset, creatorFeeBps: 200, creatorMode: 0, feeRecipient: USER, initialBuyQuote: 0n, minInitialTokens: 0n, startMcQuote: 0n, salt: `0x${(Date.now() + routes.indexOf(r)).toString(16).padStart(64, "0")}` }], fee);
  const log = rc.logs.find((l) => l.address.toLowerCase() === dep.factory.toLowerCase());
  const ev = decodeEventLog({ abi: factoryAbi, data: log.data, topics: log.topics, eventName: "TokenLaunched" }).args;
  const priceUsd = Number(px) / 1e18, mcUsd = (Number(ev.startMcQuote) / 10 ** dec) * priceUsd;
  const pass = ok && ev.usdPriced && Math.abs(mcUsd - 4000) < 4;
  if (!pass) bad++;
  console.log(`${pass ? "PASS" : "FAIL"} ${r.symbol.padEnd(7)} tryUsd ok=${ok} price=$${priceUsd.toPrecision(6)} depth=$${Number(depth).toLocaleString("en-US")} · launch usdPriced=${ev.usdPriced} startMc=${(Number(ev.startMcQuote) / 10 ** dec).toPrecision(6)} ${r.symbol} ≈ $${mcUsd.toFixed(2)}`);
}
process.exit(bad ? 1 : 0);
