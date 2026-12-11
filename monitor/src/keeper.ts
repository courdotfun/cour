// Elysium (99901) PriceReaderV4 keeper — its own Railway service (`pnpm keeper`, restart: always).
//
// Every KEEPER_POLL_MS it asks the reader which assets are `due` and sends ONE `recordMany(due)`
// transaction for all of them (one tx per interval, not one per asset). It also measures the
// real cost of every tx (gasUsed × effectiveGasPrice, receipt) and keeps a rolling average, so
// the balance alert is "< KEEPER_MIN_DAYS days of real spend", not a guess.
//
// Alerts (Telegram via ./telegram.ts, console always):
//  - balance covers less than KEEPER_MIN_DAYS (default 2) days at the measured rate
//  - no successful record for > KEEPER_STALL_MS (default 10 min) while assets are configured
//  - a recordMany tx reverts or cannot be sent
// Env: ELYSIUM_RPC_URL (Alchemy, required), ELYSIUM_FALLBACK_RPC_URL (public, optional),
//      KEEPER_PK (keeper key — keeper role only), KEEPER_READER (PriceReaderV4), KEEPER_ASSETS
//      (comma list; default: keeper-assets.json next to package.json).
import fs from 'node:fs';
import { createPublicClient, createWalletClient, defineChain, fallback, formatEther, http, parseAbi, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { logger } from './logger.js';
import { sendAlert } from './telegram.js';

const env = (k: string) => (process.env[k] && process.env[k]!.trim()) || undefined;
const num = (k: string, d: number) => (env(k) ? Number(env(k)) : d);

const RPC = env('ELYSIUM_RPC_URL');
const FALLBACK = env('ELYSIUM_FALLBACK_RPC_URL') ?? 'https://rpc.elysium.kinetiq.xyz';
const PK = env('KEEPER_PK') as Hex | undefined;
const READER = env('KEEPER_READER') as Hex | undefined;
const POLL_MS = num('KEEPER_POLL_MS', 30_000);
const STALL_MS = num('KEEPER_STALL_MS', 600_000);
const MIN_DAYS = num('KEEPER_MIN_DAYS', 2);
const MIN_DEPTH_USD = num('KEEPER_MIN_DEPTH_USD', 5000); // = Factory minRefLiqUsd
const DEPTH_EVERY_MS = num('KEEPER_DEPTH_EVERY_MS', 600_000);

if (!RPC || !PK || !READER) {
  throw new Error('keeper: set ELYSIUM_RPC_URL, KEEPER_PK and KEEPER_READER');
}
const assets: Hex[] = (env('KEEPER_ASSETS')?.split(',') ??
  (JSON.parse(fs.readFileSync(new URL('../keeper-assets.json', import.meta.url), 'utf8')) as { assets: string[] }).assets) as Hex[];

const chain = defineChain({
  id: 99901,
  name: 'Elysium',
  nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const transport = fallback([http(RPC, { timeout: 20_000, retryCount: 2 }), http(FALLBACK, { timeout: 20_000, retryCount: 2 })], { rank: false });
const pc = createPublicClient({ chain, transport });
const account = privateKeyToAccount(PK);
const wc = createWalletClient({ chain, transport, account });
const abi = parseAbi([
  'function due(address) view returns (bool)',
  'function recordMany(address[] assets)',
  'function isKeeper(address) view returns (bool)',
  'function refLiquidityUsd(address) view returns (uint256)',
]);

// rolling cost measurement (real receipts)
const costs: { at: number; wei: bigint; gas: bigint; n: number }[] = [];
let lastOk = Date.now();
let busy = false;

function dailySpendWei(): bigint | null {
  const dayAgo = Date.now() - 86_400_000;
  const recent = costs.filter((c) => c.at >= dayAgo);
  if (recent.length < 3) return null;
  const span = Math.max(Date.now() - recent[0].at, 600_000);
  const sum = recent.reduce((s, c) => s + c.wei, 0n);
  return (sum * 86_400_000n) / BigInt(span);
}

async function tick(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const flags = await Promise.all(assets.map((a) => pc.readContract({ address: READER!, abi, functionName: 'due', args: [a] })));
    const due = assets.filter((_, i) => flags[i]);
    if (due.length) {
      const hash = await wc.writeContract({ address: READER!, abi, functionName: 'recordMany', args: [due] });
      const r = await pc.waitForTransactionReceipt({ hash, timeout: 60_000 });
      if (r.status !== 'success') {
        await sendAlert({ severity: 'critical', title: 'Keeper recordMany reverted', dedupeKey: 'keeper-revert', data: { hash } });
      } else {
        const wei = r.gasUsed * r.effectiveGasPrice;
        costs.push({ at: Date.now(), wei, gas: r.gasUsed, n: due.length });
        while (costs.length > 2000) costs.shift();
        lastOk = Date.now();
        logger.info('keeper recorded', { assets: due.length, gasUsed: r.gasUsed.toString(), costHype: formatEther(wei), hash });
      }
    } else if (Date.now() - lastOk < STALL_MS) {
      // nothing due yet: still healthy
    }
    // stall: nothing recorded successfully for too long while something should be due
    if (Date.now() - lastOk > STALL_MS) {
      await sendAlert({ severity: 'critical', title: 'Keeper stalled (> 10 min without a record)', dedupeKey: 'keeper-stall', data: { lastOk: new Date(lastOk).toISOString() } });
    }
    // balance vs measured daily spend
    const bal = await pc.getBalance({ address: account.address });
    const perDay = dailySpendWei();
    if (perDay && perDay > 0n && bal < perDay * BigInt(MIN_DAYS)) {
      await sendAlert({ severity: 'warn', title: `Keeper balance < ${MIN_DAYS} days`, dedupeKey: 'keeper-balance', data: { balanceHype: formatEther(bal), perDayHype: formatEther(perDay), address: account.address } });
    }
  } catch (e) {
    logger.warn('keeper tick failed', { error: String((e as Error).message).slice(0, 200) });
    if (Date.now() - lastOk > STALL_MS) {
      await sendAlert({ severity: 'critical', title: 'Keeper stalled (> 10 min without a record)', dedupeKey: 'keeper-stall', data: { error: String((e as Error).message).slice(0, 120) } });
    }
  } finally {
    busy = false;
  }
}

async function depthWatch(): Promise<void> {
  try {
    const d = await Promise.all(assets.map((a) => pc.readContract({ address: READER!, abi, functionName: 'refLiquidityUsd', args: [a] })));
    const thin = assets.filter((_, i) => d[i] < BigInt(MIN_DEPTH_USD));
    if (thin.length) {
      await sendAlert({ severity: 'warn', title: `${thin.length} pair(s) below $${MIN_DEPTH_USD} depth (launches closed)`, dedupeKey: `keeper-depth-${thin.join(',')}`, data: { assets: thin.join(',') } });
    }
  } catch (e) {
    logger.warn('depth watch failed', { error: String((e as Error).message).slice(0, 160) });
  }
}

/** last measured costs, for the report: avg gas / tx, avg HYPE / tx, projected HYPE per day */
export function keeperStats() {
  const n = costs.length;
  const avgGas = n ? costs.reduce((s, c) => s + c.gas, 0n) / BigInt(n) : 0n;
  const avgWei = n ? costs.reduce((s, c) => s + c.wei, 0n) / BigInt(n) : 0n;
  return { txs: n, avgGas: avgGas.toString(), avgHype: formatEther(avgWei), perDayHype: dailySpendWei() ? formatEther(dailySpendWei()!) : null };
}

async function main() {
  const id = await pc.getChainId();
  if (id !== 99901) throw new Error(`keeper: RPC chainId ${id} != 99901`);
  const isK = await pc.readContract({ address: READER!, abi, functionName: 'isKeeper', args: [account.address] });
  if (!isK) throw new Error(`keeper: ${account.address} is not a keeper on ${READER}`);
  logger.info('Elysium keeper online', { keeper: account.address, reader: READER, assets: assets.length, pollMs: POLL_MS });
  await sendAlert({ severity: 'info', title: 'Elysium keeper online', dedupeKey: `keeper-up-${Date.now()}`, data: { keeper: account.address, assets: assets.length } });
  void tick();
  setInterval(() => void tick(), POLL_MS);
  setInterval(() => logger.info('keeper stats', keeperStats()), 3_600_000);
  // depth watch: an LP can leave a pool within hours; below the Factory floor the pair closes
  // itself (launches revert ThinReferencePool) — tell the owner so they can re-route it
  setInterval(() => void depthWatch(), DEPTH_EVERY_MS);
}

main().catch((e) => {
  logger.critical('keeper fatal', { error: String((e as Error).message) });
  process.exit(1); // Railway restarts the service (restart policy: always)
});
