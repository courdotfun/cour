// Fork test: every SDK quote must equal what the contracts actually do, before AND after graduation.
//   anvil --fork-url https://rpc.elysium.kinetiq.xyz --chain-id 99901 --port 8547
//   FORK_RPC=http://127.0.0.1:8547 [TOKEN=0x…] npx tsx test/fork.test.ts      (default TOKEN: the E2E token CTEST)
// Fork-only: a random throwaway key funded with anvil_setBalance; the owner is impersonated ON THE FORK ONLY to open
// launches for the fresh-token section (mainnet launches stay paused). Never touches mainnet.
import { createPublicClient, createTestClient, createWalletClient, decodeEventLog, http, parseAbi, parseEther, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  ELYSIUM, TOPICS, buy, buyWithHype, erc20Abi, eventsAbi, factoryAbi, getTokenState, hypeToPairAsset,
  isGraduated, pairAssetToHype, quoteBuy, quoteHypeToPairAsset, quotePairAssetToHype, quoteSell, sell, sellToHype,
} from "../src/index.js";

const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8547";
const TOKEN = (process.env.TOKEN ?? "0x46eee12d9a6054a39bc8d32eb17ec1d8d2ca3912") as Address;
const chain = { id: 99901, name: "elysium-fork", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } } as const;
const pc = createPublicClient({ chain, transport: http(RPC) });
const tc = createTestClient({ chain, mode: "anvil", transport: http(RPC) });
// fresh random key per run (anvil dev key #0 has delegated sweeper code on Elysium mainnet: native HYPE sent to it is forwarded away)
const me = privateKeyToAccount(generatePrivateKey());
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });

let fails = 0;
const ok = (n: string, c: boolean, i?: unknown) => { if (!c) fails++; console.log(`${c ? "PASS" : "FAIL"} ${n}${i !== undefined ? " — " + JSON.stringify(i, (_, v) => (typeof v === "bigint" ? v.toString() : v)) : ""}`); };
const bal = (t: Address, b?: bigint) => pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [me.address], blockNumber: b });
async function mined(hash: Hex) { const r = await pc.waitForTransactionReceipt({ hash }); if (r.status !== "success") throw new Error("reverted " + hash); return r; }
function tradeEvent(logs: { topics: Hex[]; data: Hex; address: Address }[]) {
  const l = logs.find((x) => x.topics[0] === TOPICS.Trade && x.address.toLowerCase() === ELYSIUM.hook.toLowerCase())!;
  return decodeEventLog({ abi: eventsAbi, ...l, topics: l.topics as [Hex, ...Hex[]] }).args as { tokenAmount: bigint; quoteAmount: bigint; fee: bigint; tax: bigint };
}

if ((await pc.getChainId()) !== 99901) throw new Error("not an Elysium fork");
await tc.setBalance({ address: me.address, value: parseEther("100000") });

// ── 1. live token on its curve (CTEST by default)
const s = await getTokenState(pc, TOKEN);
const onchainPoolId = await pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "poolIdOf", args: [TOKEN] });
ok("getPoolKey: poolId = Factory.poolIdOf(token)", s.poolId === onchainPoolId, { sdk: s.poolId, factory: onchainPoolId });
ok("getTokenState: curve state read", !s.graduated && s.progressBps >= 0 && s.sqrtPriceX96 > 0n && s.priceInStock > 0, { stock: s.stock, progressBps: s.progressBps, price: s.priceInStock, mc: s.marketCapInStock });

const q0 = await quoteHypeToPairAsset(pc, s.stock, parseEther("1"));
const leg = await hypeToPairAsset(pc, wc, s.stock, parseEther("1"));
ok("HYPE → pair asset (v4 via Universal Router): received = quote", leg.received === q0 && leg.received > 0n, { quote: q0, received: leg.received });

const qb = await quoteBuy(pc, TOKEN, leg.received);
const b = await buy(pc, wc, TOKEN, leg.received, { slippageBps: 0 });
const rb = await mined(b.hash);
const tb = tradeEvent(rb.logs as never);
ok("quoteBuy (curve) = tokens actually bought, to the wei", tb.tokenAmount === qb.tokensOut && tb.fee === qb.fee && tb.tax === qb.tax, { quote: qb, got: tb.tokenAmount, fee: tb.fee });

const held = await bal(TOKEN);
const qs = await quoteSell(pc, TOKEN, held);
const sl = await sell(pc, wc, TOKEN, held, { slippageBps: 0 });
const rs = await mined(sl.hash);
const ts = tradeEvent(rs.logs as never);
ok("quoteSell (curve) = quote asset actually received, to the wei (Trade.quoteAmount is after the fee)", ts.quoteAmount === qs.stockOut, { quote: qs, event: ts });
const stockAfterSell = (await bal(s.stock, rs.blockNumber)) - (await bal(s.stock, rs.blockNumber - 1n));
ok("sell: wallet received exactly quoteSell.stockOut", stockAfterSell === qs.stockOut, { got: stockAfterSell, quote: qs.stockOut });
ok("topic0 Trade matches the hook's log", rb.logs.some((l) => l.topics[0] === TOPICS.Trade && l.address.toLowerCase() === ELYSIUM.hook.toLowerCase()));
ok("topic0 FeeTaken matches the emitted log (FeeVault)", rb.logs.some((l) => l.topics[0] === TOPICS.FeeTaken && l.address.toLowerCase() === ELYSIUM.feeVault.toLowerCase()));

// ── 2. launch a fresh WHYPE-paired token on the fork, check TokenLaunched + anti-snipe tax, buy it to graduation
const ownerAbi = parseAbi(["function owner() view returns (address)", "function setLaunchesPaused(bool)", "function launchFee() view returns (uint256)"]);
if (await pc.readContract({ address: ELYSIUM.factory, abi: factoryAbi, functionName: "launchesPaused" })) {
  // FORK ONLY: impersonate the Factory owner to open launches for this test
  const owner = await pc.readContract({ address: ELYSIUM.factory, abi: ownerAbi, functionName: "owner" });
  await tc.impersonateAccount({ address: owner });
  await tc.setBalance({ address: owner, value: parseEther("1") });
  const wo = createWalletClient({ chain, account: owner, transport: http(RPC) });
  await mined(await wo.writeContract({ address: ELYSIUM.factory, abi: ownerAbi, functionName: "setLaunchesPaused", args: [false] }));
  await tc.stopImpersonatingAccount({ address: owner });
}
const createAbi = parseAbi(["function createToken((string name,string symbol,string metadataURI,address quote,uint16 creatorFeeBps,uint8 creatorMode,address feeRecipient,uint256 initialBuyQuote,uint256 minInitialTokens,uint256 startMcQuote,bytes32 salt) p) payable returns (address token, bytes32 poolId)"]);
const salt = ("0x" + Date.now().toString(16).padStart(64, "0")) as Hex;
const launchFee = await pc.readContract({ address: ELYSIUM.factory, abi: ownerAbi, functionName: "launchFee" });
// the Factory pulls 0.01 of the quote (returned in the same tx) when there is no initial buy: balance + allowance
await mined(await wc.writeContract({ address: ELYSIUM.whype, abi: parseAbi(["function deposit() payable"]), functionName: "deposit", value: parseEther("0.01") }));
await mined(await wc.writeContract({ address: ELYSIUM.whype, abi: erc20Abi, functionName: "approve", args: [ELYSIUM.factory, parseEther("0.01")] }));
const wBeforeLaunch = await bal(ELYSIUM.whype);
const hC = await wc.writeContract({ address: ELYSIUM.factory, abi: createAbi, functionName: "createToken", value: launchFee, args: [{ name: "SDK Test", symbol: "SDKT", metadataURI: "", quote: ELYSIUM.whype, creatorFeeBps: 200, creatorMode: 0, feeRecipient: me.address, initialBuyQuote: 0n, minInitialTokens: 0n, startMcQuote: 0n, salt }] });
const rC = await mined(hC);
const L = rC.logs.find((l) => l.topics[0] === TOPICS.TokenLaunched);
ok("topic0 TokenLaunched matches the Factory log", !!L && L.address.toLowerCase() === ELYSIUM.factory.toLowerCase());
const NEW = ("0x" + L!.topics[1]!.slice(26)) as Address;
ok("launch without initial buy: the 0.01 WHYPE probe is returned in the same tx", (await bal(ELYSIUM.whype, rC.blockNumber)) === wBeforeLaunch);
const q0s = await quoteBuy(pc, NEW, parseEther("1"));
ok("anti-snipe: launch second → quote says nothing can be bought (99 % tax + fee > 100 %)", q0s.launchSecond === true && q0s.tokensOut === 0n, q0s);
await tc.increaseTime({ seconds: 1 }); await tc.mine({ blocks: 1 });
const qTax = await quoteBuy(pc, NEW, parseEther("1"));
ok("anti-snipe: second 1 → the quote shows the launch tax (~26 %)", qTax.tax > 0n && !qTax.launchSecond, qTax);
await tc.increaseTime({ seconds: 6 }); await tc.mine({ blocks: 1 });
const qNoTax = await quoteBuy(pc, NEW, parseEther("1"));
ok("anti-snipe: no tax after 5 s", qNoTax.tax === 0n, qNoTax);

const g = await buyWithHype(pc, wc, NEW, parseEther("3000"), { slippageBps: 0 });
const rG = await mined(g.leg2.hash);
const G = rG.logs.find((l) => l.topics[0] === TOPICS.Graduated);
const sNew = await getTokenState(pc, NEW);
ok("topic0 Graduated matches the hook's log; poolId topic = SDK poolId", !!G && G.address.toLowerCase() === ELYSIUM.hook.toLowerCase() && G.topics[2] === sNew.poolId, { topic: G?.topics[2], sdk: sNew.poolId });
ok("isGraduated() = true after the graduating buy", await isGraduated(pc, NEW));
const sg = await getTokenState(pc, NEW);
ok("getTokenState after graduation: pool price read", sg.graduated && sg.priceInStock > 0, { price: sg.priceInStock, mc: sg.marketCapInStock });

// ── 3. after graduation: same pool, now the locked LP; quotes from the V4Quoter
const w0 = await hypeToPairAsset(pc, wc, ELYSIUM.whype, parseEther("5"));
const qpb = await quoteBuy(pc, NEW, w0.received);
const before = await bal(NEW);
const pb = await buy(pc, wc, NEW, w0.received, { slippageBps: 0 });
const rpb = await mined(pb.hash);
const gotT = (await bal(NEW, rpb.blockNumber)) - before;
ok("quoteBuy (pool, V4Quoter) = tokens received via the Universal Router after graduation", qpb.venue === "pool" && gotT === qpb.tokensOut, { quote: qpb.tokensOut, got: gotT });
ok("pool buy emits FeeTaken from the FeeVault", rpb.logs.some((l) => l.topics[0] === TOPICS.FeeTaken && l.address.toLowerCase() === ELYSIUM.feeVault.toLowerCase()));
const qps = await quoteSell(pc, NEW, gotT);
const wBefore = await bal(ELYSIUM.whype);
const ps = await sell(pc, wc, NEW, gotT, { slippageBps: 0 });
const rps = await mined(ps.hash);
const gotW = (await bal(ELYSIUM.whype, rps.blockNumber)) - wBefore;
ok("quoteSell (pool) = quote asset received via the Universal Router after graduation", gotW === qps.stockOut, { quote: qps.stockOut, got: gotW });

// ── 4. a USDC-routed pair asset both ways (HYPE → USDC → EQNVDA → HYPE)
const EQ = "0x5ceff5c7316067b81b537a9ae011d6882f0a558a" as Address;
const qe = await quoteHypeToPairAsset(pc, EQ, parseEther("2"));
const e1 = await hypeToPairAsset(pc, wc, EQ, parseEther("2"));
ok("HYPE → EQNVDA (2 hops) received = quote", e1.received === qe && qe > 0n, { quote: qe, got: e1.received });
// HYPE actually received by a swap tx = balance change in its block + the gas it paid
async function hypeIn(hash: Hex) {
  const r = await pc.getTransactionReceipt({ hash });
  return (await pc.getBalance({ address: me.address, blockNumber: r.blockNumber })) - (await pc.getBalance({ address: me.address, blockNumber: r.blockNumber - 1n })) + r.gasUsed * r.effectiveGasPrice;
}
const qh = await quotePairAssetToHype(pc, EQ, e1.received);
const back = await pairAssetToHype(pc, wc, EQ, e1.received, { slippageBps: 0 });
const gotH = await hypeIn(back.hash);
ok("EQNVDA → HYPE (Permit2 + v4, 2 hops): HYPE received = quote", gotH === qh && qh > 0n, { quote: qh, got: gotH });

// ── 5. buyWithHype → sellToHype on the live token
const b2 = await buyWithHype(pc, wc, TOKEN, parseEther("0.5"));
await mined(b2.leg2.hash);
const rt = await sellToHype(pc, wc, TOKEN, await bal(TOKEN));
const gotRt = await hypeIn(rt.leg2.hash);
ok("buyWithHype 0.5 HYPE → sellToHype returns HYPE (fees + price impact only)", gotRt > parseEther("0.4") && gotRt < parseEther("0.5"), { back: gotRt });

console.log(fails ? `RESULT: ${fails} FAIL` : "RESULT: ALL PASS");
process.exit(fails ? 1 : 0);
