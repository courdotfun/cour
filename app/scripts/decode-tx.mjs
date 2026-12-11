// Decode a COUR tx receipt (all protocol ABIs + ERC20) — used for on-chain evidence files.
// usage: node scripts/decode-tx.mjs <rpcUrl> <txHash>
import { createPublicClient, http, decodeEventLog, decodeFunctionData, parseAbi } from "viem";
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../deployments/abi");
const abi = [];
for (const f of fs.readdirSync(dir)) for (const x of JSON.parse(fs.readFileSync(path.join(dir, f)))) if (!abi.some(y => JSON.stringify(y) === JSON.stringify(x))) abi.push(x);
abi.push(...parseAbi(["event Transfer(address indexed from,address indexed to,uint256 value)","event Approval(address indexed owner,address indexed spender,uint256 value)","event Swap(address indexed sender,address indexed recipient,int256 amount0,int256 amount1,uint160 sqrtPriceX96,uint128 liquidity,int24 tick)","event Deposit(address indexed dst,uint256 wad)","event Withdrawal(address indexed src,uint256 wad)"]));
const [rpc, hash] = process.argv.slice(2);
const c = createPublicClient({ transport: http(rpc) });
const tx = await c.getTransaction({ hash }); const r = await c.getTransactionReceipt({ hash });
const blk = await c.getBlock({ blockNumber: r.blockNumber });
const j = (o) => JSON.stringify(o, (_, v) => typeof v === "bigint" ? v.toString() : v);
let call = null; try { call = decodeFunctionData({ abi, data: tx.input }); } catch { call = { raw: tx.input.slice(0, 10) }; }
const out = { hash, status: r.status, block: r.blockNumber, timestamp: new Date(Number(blk.timestamp) * 1000).toISOString(), from: tx.from, to: tx.to, value: tx.value, gasUsed: r.gasUsed, call, logs: [] };
for (const l of r.logs) { let d; try { const e = decodeEventLog({ abi, data: l.data, topics: l.topics }); d = { event: e.eventName, args: e.args }; } catch { d = { topic0: l.topics[0] }; } out.logs.push({ address: l.address, ...d }); }
console.log(JSON.stringify(JSON.parse(j(out)), null, 1));
