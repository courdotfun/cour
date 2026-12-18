// COUR price-route watch (Elysium) — alerts for the owner, who decides any freeze in script/owner/admin.html.
//
// COURPriceReader routes give pair assets a USD price for LAUNCHES (start market cap $4,000). A route cannot be
// removed; if a route's price check fails, the Factory refuses launches with that asset (fail closed). So:
//   • depth of every route leg (PriceReader.legDepthUsd — the contract's own metric; the Factory refuses below
//     $5,000): WARN < ROUTE_DEPTH_WARN_USD (default $20,000), CRITICAL < ROUTE_DEPTH_CRIT_USD (default $10,000)
//   • PriceReader.tryUsd(asset) fails → CRITICAL (launches with that asset are refused right now)
//   • third-party hooks of route pools (EQSPCX price pool, KNTQ cross-check pool): both are 100-byte EIP-1967 proxies
//     to ONE implementation — any change of the proxy code, the implementation slot or the implementation code →
//     CRITICAL (the pool's behaviour may have changed)
//   • new PriceReader admin events (RouteSet / FrozenSet / CrossCheckSet / ExternalSourceSet) → WARN
// Independent of the Robinhood watchers: own Elysium client (MONITOR_ELYSIUM_RPC_URL, else the public RPC).
// Enabled with ROUTE_WATCH=1.
import { createPublicClient, http, keccak256, parseAbi, parseAbiItem, type Hex } from 'viem';
import { logger } from './logger.js';
import { sendAlert } from './telegram.js';

const PRICE_READER = '0x68b8158366DC8eBE25D03C54c3dc0c090E00d04e' as Hex;
const START_BLOCK = 27_276_822n; // COUR deploy block (deployments/99901-next.json)
const EIP1967_IMPL = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc' as Hex;
const SYMBOLS: Record<string, string> = {
  '0xba876237b0f021a6c6d852d6c26e107997cc5e81': 'WHYPE',
  '0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0': 'KNTQ',
  '0x11265018bf2d5a99fb71efae73ad670203c1df44': 'wNVDAx',
  '0x8264c91cedfe6cc078116083d5a3e198c16b1898': 'EQSPCX',
};
/** Baselines recorded 2026-12-19 (block 27,340,326). Both hooks proxy to the same implementation. */
const HOOKS: { label: string; address: Hex; proxyCodeHash: Hex; impl: Hex; implCodeHash: Hex }[] = [
  {
    label: 'EQSPCX price pool hook',
    address: '0xf14ae20e9a018e5b4b2a549902b2992c3c2c7de3',
    proxyCodeHash: '0x570238f1099aa7a39ff554ca9067cad1b151fa08d7a68d299aa82ad35a52cfec',
    impl: '0xbb1776161aadf73702ca1d2b5dfd44332b5e2ddf',
    implCodeHash: '0xf4e7623a0775eba7af61ff557066cc2360ef23af914d7aad171180b81b1655de',
  },
  {
    label: 'KNTQ cross-check pool hook',
    address: '0xe41df35e1f2eb36ced3639bc817fd2a03afdfde3',
    proxyCodeHash: '0x570238f1099aa7a39ff554ca9067cad1b151fa08d7a68d299aa82ad35a52cfec',
    impl: '0xbb1776161aadf73702ca1d2b5dfd44332b5e2ddf',
    implCodeHash: '0xf4e7623a0775eba7af61ff557066cc2360ef23af914d7aad171180b81b1655de',
  },
];

const prAbi = parseAbi([
  'function tryUsd(address) view returns (bool ok, uint256 priceX18, uint256 depthUsd)',
  'function legDepthUsd(address asset, bool secondary) view returns (uint256)',
  'function routeOf(address) view returns ((bool set, bool frozen, bool crossOn, uint16 maxDevBps, uint32 maxStale, (bytes32 poolId, bool assetIs0, address quote) primary, (bytes32 poolId, bool assetIs0, address quote) secondary, address source))',
]);
const ADMIN_EVENTS = [
  parseAbiItem('event RouteSet(address indexed asset, bytes32 indexed poolId, bytes32 secondaryPoolId, address quote, uint16 maxDevBps)'),
  parseAbiItem('event FrozenSet(address indexed asset, bool frozen)'),
  parseAbiItem('event CrossCheckSet(address indexed asset, bool on)'),
  parseAbiItem('event ExternalSourceSet(address indexed asset, address source, uint32 maxStale)'),
];

const num = (k: string, d: number) => (Number.isFinite(Number(process.env[k])) && process.env[k] ? Number(process.env[k]) : d);
const WARN_USD = num('ROUTE_DEPTH_WARN_USD', 20_000);
const CRIT_USD = num('ROUTE_DEPTH_CRIT_USD', 10_000);
const INTERVAL_MS = num('ROUTE_WATCH_INTERVAL_MS', 5 * 60_000);
const sym = (a: string) => SYMBOLS[a.toLowerCase()] ?? a;
const usd = (v: bigint | number) => '$' + Number(v).toLocaleString('en-US');

export type RouteWatchState = { at: number; routes: Record<string, unknown>[]; hooks: Record<string, unknown>[]; lastBlock: string };
export const routeWatchState: RouteWatchState = { at: 0, routes: [], hooks: [], lastBlock: '0' };

export function startRouteWatch(): () => void {
  if (process.env.ROUTE_WATCH !== '1') {
    logger.info('route watch disabled (ROUTE_WATCH != 1)');
    return () => {};
  }
  // unbatched client: the public Elysium RPC refuses large JSON-RPC batches (a failed read must not look healthy)
  const c = createPublicClient({ transport: http(process.env.MONITOR_ELYSIUM_RPC_URL || 'https://rpc.elysium.kinetiq.xyz', { retryCount: 2, timeout: 15_000 }) });
  let from = START_BLOCK;
  const assets = new Set<string>();

  async function tick() {
    // 1. admin events (also discovers every routed asset)
    try {
      const head = await c.getBlockNumber();
      for (let lo = from; lo <= head; lo += 50_000n) {
        const hi = lo + 49_999n > head ? head : lo + 49_999n;
        const logs = await c.getLogs({ address: PRICE_READER, events: ADMIN_EVENTS, fromBlock: lo, toBlock: hi });
        for (const l of logs) {
          const a = String((l.args as { asset?: string }).asset ?? '').toLowerCase();
          if (l.eventName === 'RouteSet') assets.add(a);
          if (from !== START_BLOCK) {
            await sendAlert({ severity: 'warn', title: `PriceReader ${l.eventName} — ${sym(a)}`, dedupeKey: `route-ev-${l.transactionHash}-${l.logIndex}`, data: { asset: a, tx: l.transactionHash, block: String(l.blockNumber) } });
          }
        }
      }
      from = head + 1n;
      routeWatchState.lastBlock = head.toString();
    } catch (e) {
      await sendAlert({ severity: 'warn', title: 'Route watch: PriceReader events unreadable', dedupeKey: 'route-ev-read', body: String((e as Error).message).slice(0, 160) });
    }

    // 2. every route: price check + depth of each leg
    const routes: Record<string, unknown>[] = [];
    for (const a of assets) {
      try {
        const [r, [ok, px]] = await Promise.all([
          c.readContract({ address: PRICE_READER, abi: prAbi, functionName: 'routeOf', args: [a as Hex] }),
          c.readContract({ address: PRICE_READER, abi: prAbi, functionName: 'tryUsd', args: [a as Hex] }),
        ]);
        const legs: [string, boolean][] = [['primary', false]];
        if (r.secondary.poolId !== '0x0000000000000000000000000000000000000000000000000000000000000000') legs.push(['cross-check', true]);
        const depths: Record<string, number> = {};
        for (const [name, sec] of legs) {
          const d = Number(await c.readContract({ address: PRICE_READER, abi: prAbi, functionName: 'legDepthUsd', args: [a as Hex, sec] }));
          depths[name] = d;
          const sev = d < CRIT_USD ? 'critical' : d < WARN_USD ? 'warn' : null;
          if (sev) {
            await sendAlert({
              severity: sev,
              title: `Route ${sym(a)}: ${name} pool depth ${usd(d)}`,
              body: `Below ${usd(sev === 'critical' ? CRIT_USD : WARN_USD)}. The Factory refuses launches with ${sym(a)} below $5,000. Owner decides a freeze in admin.html.`,
              dedupeKey: `route-depth-${a}-${name}-${sev}`,
            });
          }
        }
        if (r.frozen) await sendAlert({ severity: 'warn', title: `Route ${sym(a)} is FROZEN — launches with it are refused`, dedupeKey: `route-frozen-${a}` });
        else if (!ok) {
          await sendAlert({ severity: 'critical', title: `Route ${sym(a)}: price check FAILS — launches with ${sym(a)} are refused`, body: 'PriceReader.tryUsd returned false (thin pool, moved pool or cross-check deviation).', dedupeKey: `route-tryusd-${a}` });
        }
        routes.push({ asset: a, symbol: sym(a), ok, frozen: r.frozen, priceUsd: Number(px) / 1e18, depths });
      } catch (e) {
        await sendAlert({ severity: 'warn', title: `Route watch: ${sym(a)} unreadable`, dedupeKey: `route-read-${a}`, body: String((e as Error).message).slice(0, 160) });
        routes.push({ asset: a, symbol: sym(a), error: true });
      }
    }

    // 3. third-party hooks of route pools
    const hooks: Record<string, unknown>[] = [];
    for (const h of HOOKS) {
      try {
        const [code, slot] = await Promise.all([c.getCode({ address: h.address }), c.getStorageAt({ address: h.address, slot: EIP1967_IMPL })]);
        const impl = ('0x' + String(slot ?? '0x').slice(-40)).toLowerCase() as Hex;
        const implCode = await c.getCode({ address: impl });
        const changes: string[] = [];
        if (!code || keccak256(code) !== h.proxyCodeHash) changes.push('proxy code');
        if (impl !== h.impl.toLowerCase()) changes.push(`implementation ${h.impl} → ${impl}`);
        if (!implCode || keccak256(implCode) !== h.implCodeHash) changes.push('implementation code');
        if (changes.length) {
          await sendAlert({
            severity: 'critical',
            title: `${h.label} CHANGED`,
            body: `${changes.join('; ')}. The pool's behaviour may have changed — review before relying on its price (freeze in admin.html if needed).`,
            dedupeKey: `hook-change-${h.address}-${impl}-${changes.join(',')}`,
            data: { hook: h.address, oldImplementation: h.impl, newImplementation: impl },
          });
        }
        hooks.push({ label: h.label, address: h.address, impl, unchanged: changes.length === 0 });
      } catch (e) {
        await sendAlert({ severity: 'warn', title: `Route watch: ${h.label} unreadable`, dedupeKey: `hook-read-${h.address}`, body: String((e as Error).message).slice(0, 160) });
      }
    }
    routeWatchState.at = Date.now();
    routeWatchState.routes = routes;
    routeWatchState.hooks = hooks;
    logger.info('route watch', { routes: routes.length, hooks: hooks.length });
  }

  let busy = false;
  const run = () => {
    if (busy) return;
    busy = true;
    tick().catch((e) => logger.warn('route watch tick failed', { err: String(e) })).finally(() => (busy = false));
  };
  run();
  const id = setInterval(run, INTERVAL_MS);
  logger.info('route watch started', { warnUsd: WARN_USD, critUsd: CRIT_USD, intervalMs: INTERVAL_MS });
  return () => clearInterval(id);
}
