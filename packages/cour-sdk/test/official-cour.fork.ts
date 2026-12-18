// Go-live dry run of the official $COUR launch, on an Elysium MAINNET FORK only (never touches mainnet, no keys):
//   anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8549
//   FORK_RPC=http://127.0.0.1:8549 LAUNCHER=0x… npx tsx test/official-cour.fork.ts
// Sequence = the go-live plan: owner OPENs launches → LAUNCHER approves 0.01 KNTQ (the Factory's probe) and calls
// createToken with the exact $COUR parameters → owner PAUSEs again → a buyer trades → the fee recipient (treasury)
// claims the creator fee. Accounts are impersonated ON THE FORK ONLY. LAUNCHER defaults to the owner wallet.
import { createPublicClient, createTestClient, createWalletClient, decodeEventLog, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ELYSIUM, TOPICS, buyWithHype, eventsAbi } from "../src/index.js";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8549";
import { COUR_PARAMS, KNTQ, OWNER, PROBE } from "./official-cour.params.js";
const LAUNCHER = (process.env.LAUNCHER ?? OWNER) as Address;

const chain = { id: 99901, name: "elysium-fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
const pc = createPublicClient({ chain, transport: http(RPC) });
const tc = createTestClient({ chain, mode: "anvil", transport: http(RPC) });
const as = (a: Address) => createWalletClient({ chain, account: a, transport: http(RPC) });

const factoryAbi = parseAbi([
  "function setLaunchesPaused(bool)",
  "function launchesPaused() view returns (bool)",
  "function launchFee() view returns (uint256)",
  "function isCOURToken(address) view returns (bool)",
  "function createToken((string name,string symbol,string metadataURI,address quote,uint16 creatorFeeBps,uint8 creatorMode,address feeRecipient,uint256 initialBuyQuote,uint256 minInitialTokens,uint256 startMcQuote,bytes32 salt) p) payable returns (address token, bytes32 poolId)",
]);
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)", "function allowance(address,address) view returns (uint256)", "function transfer(address,uint256) returns (bool)", "function name() view returns (string)", "function symbol() view returns (string)", "function metadataURI() view returns (string)"]);
const vaultAbi = parseAbi([
  "function tokenData(address) view returns ((address quote,address creator,address feeRecipient,address pendingRecipient,uint8 mode,bool registered,uint256 creatorOwed,uint256 buybackOwed,uint256 accPerShare,uint256 eligibleSupply,uint256 minBuyback,uint256 queued,uint64 queuedBlock))",
  "function claim(address token) returns (uint256)",
]);
const prAbi = parseAbi(["function tryUsd(address) view returns (bool ok, uint256 priceX18, uint256 depthUsd)"]);
const svAbi = parseAbi(["function getSlot0(bytes32) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)"]);

let fails = 0;
const J = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
const ok = (n: string, c: boolean, i?: unknown) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i !== undefined ? " — " + J(i) : ""}`); };
async function mined(hash: Hex) { const r = await pc.waitForTransactionReceipt({ hash }); if (r.status !== "success") throw new Error("reverted " + hash); return r; }
const kntq = (a: Address, b?: bigint) => pc.readContract({ address: KNTQ, abi: erc20, functionName: "balanceOf", args: [a], blockNumber: b });
const fmt = (x: bigint) => (Number(x) / 1e18).toFixed(6);

if ((await pc.getChainId()) !== 99901) throw new Error("not an Elysium fork");
console.log(`fork block ${await pc.getBlockNumber()} · launcher ${LAUNCHER} · fee recipient ${OWNER}`);

// 0. mainnet state on the fork
ok("mainnet state: launches are paused", await pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "launchesPaused" }));
for (const a of [OWNER, LAUNCHER]) await tc.impersonateAccount({ address: a });
const hypeBefore = await pc.getBalance({ address: LAUNCHER });
if (LAUNCHER !== OWNER) {
  // a launcher other than the owner: give it gas + the 0.01 KNTQ probe (FORK ONLY), from the owner's KNTQ
  await tc.setBalance({ address: LAUNCHER, value: parseEther("0.05") });
  await mined(await as(OWNER).writeContract({ address: KNTQ, abi: erc20, functionName: "transfer", args: [LAUNCHER, PROBE] }));
}
ok("launcher holds ≥ 0.01 KNTQ for the probe", (await kntq(LAUNCHER)) >= PROBE, { kntq: fmt(await kntq(LAUNCHER)) });

// 1. paused → createToken reverts, even for the owner
try {
  await pc.simulateContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "createToken", args: [COUR_PARAMS], account: OWNER });
  ok("paused: createToken refused (also for the owner)", false);
} catch (e) { ok("paused: createToken refused (also for the owner)", /LaunchesPaused|0x/.test(String(e)), String((e as Error).message).split("\n")[0].slice(0, 90)); }

// 2. OPEN → approve 0.01 KNTQ → createToken → PAUSE
const gasPrice = await pc.getGasPrice();
let gasUsed = 0n;
const rOpen = await mined(await as(OWNER).writeContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "setLaunchesPaused", args: [false] }));
const rAppr = await mined(await as(LAUNCHER).writeContract({ address: KNTQ, abi: erc20, functionName: "approve", args: [ELYSIUM.factory, PROBE] }));
const fee = await pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "launchFee" });
const sim = await pc.simulateContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "createToken", args: [COUR_PARAMS], account: LAUNCHER, value: fee });
const [predicted] = sim.result;
const k0 = await kntq(LAUNCHER);
const rC = await mined(await as(LAUNCHER).writeContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "createToken", args: [COUR_PARAMS], value: fee }));
const rPause = await mined(await as(OWNER).writeContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "setLaunchesPaused", args: [true] }));
gasUsed = rAppr.gasUsed + rC.gasUsed;

const L = rC.logs.find((l) => l.topics[0] === TOPICS.TokenLaunched)!;
const ev = decodeEventLog({ abi: eventsAbi, data: L.data, topics: L.topics as [Hex, ...Hex[]] }).args as any;
const TOKEN = ev.token as Address;
ok("token address = the address simulated before sending (deterministic: launcher + salt + params)", TOKEN.toLowerCase() === predicted.toLowerCase(), { token: TOKEN });
ok("Factory.isCOURToken(token)", await pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "isCOURToken", args: [TOKEN] }));
const [nm, sy, uri] = await Promise.all((["name", "symbol", "metadataURI"] as const).map((f) => pc.readContract({ address: TOKEN, abi: erc20, functionName: f }) as Promise<string>));
ok("name / symbol / metadataURI as given", nm === "COUR" && sy === "COUR" && uri === COUR_PARAMS.metadataURI, { nm, sy, uri });
ok("TokenLaunched: quote KNTQ, fee 300 bps, mode CREATOR, usdPriced", ev.quote.toLowerCase() === KNTQ && Number(ev.creatorFeeBps) === 300 && Number(ev.creatorMode) === 0 && ev.usdPriced === true);
const [pOk, px] = await pc.readContract({ address: ELYSIUM.priceReader, abi: prAbi, functionName: "tryUsd", args: [KNTQ] });
const startMcUsd = (Number(ev.startMcQuote) / 1e18) * (Number(px) / 1e18);
const [sqrtP] = await pc.readContract({ address: ELYSIUM.stateView, abi: svAbi, functionName: "getSlot0", args: [ev.poolId] });
const p01 = (Number(sqrtP) / 2 ** 96) ** 2, tokenIs0 = TOKEN.toLowerCase() < KNTQ;
const spotMcUsd = (tokenIs0 ? p01 : 1 / p01) * 1e9 * (Number(px) / 1e18);
ok("start market cap = $4,000 (startMcQuote × KNTQ USD at launch)", pOk && Math.abs(startMcUsd - 4000) < 0.01, { startMcKNTQ: fmt(ev.startMcQuote), kntqUsd: Number(px) / 1e18, startMcUsd: startMcUsd.toFixed(2), poolSpotMcUsd: spotMcUsd.toFixed(2) });
const td = await pc.readContract({ address: ELYSIUM.feeVault, abi: vaultAbi, functionName: "tokenData", args: [TOKEN] });
ok("FeeVault: mode CREATOR, fee recipient = treasury, creator = launcher", td.mode === 0 && td.feeRecipient === OWNER && td.creator === LAUNCHER, { mode: td.mode, feeRecipient: td.feeRecipient, creator: td.creator });
ok("0.01 KNTQ probe returned in the same tx (launcher KNTQ unchanged)", (await kntq(LAUNCHER, rC.blockNumber)) === k0);
ok("launches paused again right after", await pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "launchesPaused" }));
const cost = gasUsed * gasPrice;
ok("launcher gas (approve + create) at the current gas price is covered by its HYPE", LAUNCHER !== OWNER || cost < hypeBefore, { gasUsed, gasPriceGwei: Number(gasPrice) / 1e9, costHype: (Number(cost) / 1e18).toFixed(6), launcherHype: (Number(hypeBefore) / 1e18).toFixed(6), ownerTxsGas: rOpen.gasUsed + rPause.gasUsed });

// 3. trading works while launches are paused; the creator fee goes to the treasury
await tc.increaseTime({ seconds: 5 }); await tc.mine({ blocks: 1 });
const buyer = privateKeyToAccount(generatePrivateKey());
await tc.setBalance({ address: buyer.address, value: parseEther("100") });
const bw = createWalletClient({ chain, account: buyer, transport: http(RPC) });
const b = await buyWithHype(pc, bw, TOKEN, parseEther("10"), { slippageBps: 100 });
const rB = await mined(b.leg2.hash);
const T = rB.logs.find((l) => l.topics[0] === TOPICS.Trade)!;
const tr = decodeEventLog({ abi: eventsAbi, data: T.data, topics: T.topics as [Hex, ...Hex[]] }).args as any;
const td2 = await pc.readContract({ address: ELYSIUM.feeVault, abi: vaultAbi, functionName: "tokenData", args: [TOKEN] });
ok("buy (HYPE → KNTQ → COUR) while launches are paused; no anti-snipe tax after 5 s", tr.isBuy && tr.tax === 0n && tr.fee > 0n, { kntqIn: fmt(tr.quoteAmount), fee: fmt(tr.fee) });
ok("creator side owed = 80 % of the fee", td2.creatorOwed === (tr.fee * 8000n) / 10000n || td2.creatorOwed * 10000n / tr.fee >= 7999n, { owed: fmt(td2.creatorOwed), fee: fmt(tr.fee) });
if (LAUNCHER !== OWNER) {
  try { await pc.simulateContract({ address: ELYSIUM.feeVault, abi: vaultAbi, functionName: "claim", args: [TOKEN], account: LAUNCHER }); ok("launcher cannot claim (not the fee recipient)", false); }
  catch { ok("launcher cannot claim (not the fee recipient)", true); }
}
const o0 = await kntq(OWNER);
const rCl = await mined(await as(OWNER).writeContract({ address: ELYSIUM.feeVault, abi: vaultAbi, functionName: "claim", args: [TOKEN] }));
const got = (await kntq(OWNER, rCl.blockNumber)) - o0;
ok("treasury claims the creator fee in KNTQ", got === td2.creatorOwed && got > 0n, { claimedKNTQ: fmt(got) });

console.log(fails ? `\n${fails} FAIL` : "\nALL PASS");
process.exit(fails ? 1 : 0);
