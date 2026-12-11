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
type PoolCfg = { maxDevBps?: number; symbol: string; asset: Hex; decimals: number; poolId: Hex; quote: Hex; quoteSymbol: string; assetIs0: boolean; ref: { kind: 'mid' | 'xyz' | 'pool'; coin: string } | null };
const cfgFile = JSON.parse(fs.readFileSync(new URL('../keeper-assets.json', import.meta.url), 'utf8')) as { assets: string[]; pools: PoolCfg[] };
const assets: Hex[] = (env('KEEPER_ASSETS')?.split(',') ?? cfgFile.assets) as Hex[];
const poolOf = new Map(cfgFile.pools.map((p) => [p.asset.toLowerCase(), p]));
// ANCHOR: before a sample is recorded, the pool spot must agree with an independent market price
// (Hyperliquid: HYPE mid, HIP-3 'xyz' stock oracle prices). A pool pushed away from the market —
// e.g. by someone ordering trades around this keeper's tx — is NOT recorded; the pair goes stale
// (launches revert, fail closed) and the owner is alerted. Assets without a reference (KNTQ, SPY,
// QQQ) are recorded on the pool alone.
const ANCHOR_BPS = num('KEEPER_ANCHOR_BPS', 0); // 0 = per-asset maxDevBps (keeper-assets.json)
const JITTER_MS = num('KEEPER_JITTER_MS', 45_000);
const STATE_VIEW = (env('ELYSIUM_STATE_VIEW') ?? '0x27ed73ae0652fdcf71d6793412a7525f32be9dfe') as Hex;
const HL = env('HL_INFO_URL') ?? 'https://api.hyperliquid.xyz/info';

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
const svAbi = parseAbi(['function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)']);

async function hl(body: unknown): Promise<unknown> {
  const r = await fetch(HL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('hyperliquid ' + r.status);
  return r.json();
}
/** reference USD prices by coin: { HYPE: mid, 'xyz:NVDA': oraclePx, … } (null when unavailable) */
async function references(): Promise<Map<string, number> | null> {
  try {
    const [mids, xyz] = (await Promise.all([hl({ type: 'allMids' }), hl({ type: 'metaAndAssetCtxs', dex: 'xyz' })])) as [Record<string, string>, [{ universe: { name: string }[] }, { oraclePx?: string }[]]];
    const m = new Map<string, number>();
    if (mids.HYPE) m.set('HYPE', Number(mids.HYPE));
    xyz[0].universe.forEach((u, i) => { const px = Number(xyz[1][i]?.oraclePx); if (px > 0) m.set(u.name, px); });
    return m;
  } catch (e) {
    logger.warn('anchor: Hyperliquid unavailable — referenced assets are NOT recorded this tick (fail closed)', { error: String((e as Error).message).slice(0, 120) });
    return new Map();
  }
}
/** pool spot of `p` in USD (quote USDC = $1; quote HYPE valued at the reference HYPE price) */
async function spotUsd(p: PoolCfg, hypeUsd: number | undefined): Promise<number | null> {
  const s0 = (await pc.readContract({ address: STATE_VIEW, abi: svAbi, functionName: 'getSlot0', args: [p.poolId] })) as readonly [bigint, number, number, number];
  const sq = Number(s0[0]) / 2 ** 96;
  if (!(sq > 0)) return null;
  const raw = p.assetIs0 ? sq * sq : 1 / (sq * sq); // quote raw per asset raw
  const qDec = p.quoteSymbol === 'USDC' ? 6 : 18;
  const inQuote = raw * 10 ** (p.decimals - qDec);
  if (p.quoteSymbol === 'USDC') return inQuote;
  return hypeUsd ? inQuote * hypeUsd : null;
}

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
    let due = assets.filter((_, i) => flags[i]);
    if (due.length) {
      // jitter: no fixed schedule to prepare trades around
      await new Promise((res) => setTimeout(res, Math.floor(Math.random() * JITTER_MS)));
      const refs = await references();
      if (refs) {
        const hype = refs.get('HYPE');
        const keep: Hex[] = [];
        for (const a of due) {
          const p = poolOf.get(a.toLowerCase());
          if (!p || !p.ref) { keep.push(a); continue; } // no reference for this asset
          let ref: number | null | undefined = undefined;
          if (p.ref.kind === 'pool') {
            // cross-pool anchor: the same underlying in an independent Elysium pool
            const other = cfgFile.pools.find((x) => x.symbol === p.ref!.coin);
            ref = other ? await spotUsd(other, hype).catch(() => null) : null;
          } else ref = refs.get(p.ref.coin);
          if (!ref) { // reference missing (Hyperliquid down / pool unreadable): fail closed
            await sendAlert({ severity: 'warn', title: `Anchor: no reference for ${p.symbol} — sample skipped`, dedupeKey: `keeper-noref-${p.symbol}` });
            continue;
          }
          const sp = await spotUsd(p, hype);
          if (sp == null) { keep.push(a); continue; }
          const devBps = Math.abs(sp / ref - 1) * 10_000;
          if (devBps > (ANCHOR_BPS || p.maxDevBps || 300)) {
            await sendAlert({ severity: 'warn', title: `Anchor: ${p.symbol} pool is ${(devBps / 100).toFixed(1)}% off the market — sample skipped`, dedupeKey: `keeper-anchor-${p.symbol}`, data: { poolUsd: sp, refUsd: ref, ref: p.ref.coin } });
            continue;
          }
          keep.push(a);
        }
        due = keep;
      }
    }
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
