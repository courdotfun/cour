import "server-only";
import { parseAbiItem, decodeEventLog, type Hex } from "viem";
import { serverClientFor } from "./chain";
import { getChain } from "@/lib/chains/registry";
import type { StockEntry } from "@/lib/data/stockRegistry";

// Real price HISTORY for Elysium pair assets (v9 stock cards, Top Movers, stock page chart):
// hourly closes rebuilt from the Swap events of each asset's primary Uniswap v4 pool (eth_getLogs
// via the server RPC — Alchemy), valued in USD with the HYPE/USDC pool's own hourly closes for
// HYPE-quoted assets. No swap in an hour = the previous close (the price did not change).
// Cached 10 minutes per pool. Never invents a point: a pool with no readable history → [].

const HOURS = 168; // 7 days of hourly closes (1H / 4H / 1D candles)
const TTL = 10 * 60_000;
const SWAP = parseAbiItem("event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)");
const SWAP_TOPIC = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";

type Pt = { block: bigint; tick: number };
const cache = new Map<string, { at: number; closes: number[] }>();

/** all Swap logs of `poolId` in [from, to] (ticks only) */
async function swapLogs(chainId: number, pm: Hex, poolId: Hex, from: bigint, to: bigint): Promise<Pt[]> {
  return (await swapLogsFull(chainId, pm, poolId, from, to)).map((l) => ({ block: l.block, tick: l.tick }));
}

/** linear block → timestamp map from a few sampled block headers */
async function blockClock(chainId: number, from: bigint, to: bigint) {
  const pc = serverClientFor(chainId);
  const N = 6n, pts: { b: bigint; t: number }[] = [];
  for (let i = 0n; i <= N; i++) {
    const b = from + ((to - from) * i) / N;
    const blk = await pc.getBlock({ blockNumber: b });
    pts.push({ b, t: Number(blk.timestamp) });
  }
  return (b: bigint) => {
    for (let i = 1; i < pts.length; i++) {
      if (b <= pts[i].b) {
        const p = pts[i - 1], q = pts[i];
        return p.t + (Number(b - p.b) / Math.max(1, Number(q.b - p.b))) * (q.t - p.t);
      }
    }
    return pts[pts.length - 1].t;
  };
}

/** hourly closes of a pool as "quote per whole asset" over the last HOURS hours (oldest first) */
async function poolCloses(chainId: number, poolId: Hex, assetIs0: boolean, assetDec: number, quoteDec: number): Promise<number[]> {
  const key = `${chainId}:${poolId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.closes;
  const c = getChain(chainId);
  const pm = c?.contracts?.poolManager;
  const sv = (c?.extra as { v4StateView?: Hex } | undefined)?.v4StateView;
  if (!pm || !sv) return [];
  const pc = serverClientFor(chainId);
  const head = await pc.getBlock();
  const nowT = Number(head.timestamp);
  // ~ blocks per hour from the last 10,000 blocks
  const back = await pc.getBlock({ blockNumber: head.number - 10_000n });
  const bph = 10_000 / Math.max(1, (nowT - Number(back.timestamp)) / 3600);
  const from = head.number - BigInt(Math.ceil(bph * (HOURS + 1)));
  const [logs, clock, slot0] = await Promise.all([
    swapLogs(chainId, pm, poolId, from, head.number),
    blockClock(chainId, from, head.number),
    pc.readContract({ address: sv, abi: [parseAbiItem("function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)")], functionName: "getSlot0", args: [poolId] }),
  ]);
  const toPrice = (tick: number) => {
    const raw = Math.pow(1.0001, tick); // currency1 raw per currency0 raw
    return (assetIs0 ? raw : 1 / raw) * Math.pow(10, assetDec - quoteDec);
  };
  const startHour = Math.floor(nowT / 3600) - HOURS + 1;
  const byHour = new Map<number, number>();
  for (const l of logs.sort((a, b) => (a.block < b.block ? -1 : 1))) byHour.set(Math.floor(clock(l.block) / 3600), toPrice(l.tick));
  // the price before the window = the first swap's price (or the spot when no swap at all)
  const spot = toPrice(Number(slot0[1]));
  let last = logs.length ? toPrice(logs[0].tick) : spot;
  const closes: number[] = [];
  for (let h = startHour; h <= startHour + HOURS - 1; h++) {
    if (byHour.has(h)) last = byHour.get(h)!;
    closes.push(last);
  }
  closes[closes.length - 1] = spot; // the current hour closes at the live spot
  cache.set(key, { at: Date.now(), closes });
  return closes;
}

/** USD hourly closes for a v4 stock entry (oldest first), [] when unreadable */
export async function v4HistoryUsd(e: StockEntry, all: StockEntry[]): Promise<number[]> {
  if (!e.v4) return [];
  try {
    const qDec = e.v4.quote === "USDC" ? 6 : 18;
    const own = await poolCloses(e.chainId, e.v4.poolId as Hex, e.v4.assetIs0, e.tokenDecimals, qDec);
    if (e.v4.quote === "USDC" || !own.length) return own;
    const w = all.find((x) => x.chainId === e.chainId && x.sym === "WHYPE" && x.v4);
    if (!w || !w.v4) return [];
    const hype = await poolCloses(e.chainId, w.v4.poolId as Hex, w.v4.assetIs0, 18, 6);
    if (hype.length !== own.length) return [];
    return own.map((v, i) => v * hype[i]);
  } catch (err) {
    console.error("[v4history]", e.sym, String((err as Error)?.message ?? err).slice(0, 300));
    return [];
  }
}

// ---------------------------------------------------------------------------------------------
// REALTIME points (1s … 5m candles): every Swap of the pool as {t, price, volume}, kept
// incrementally per pool (first read = the last POINT_HOURS hours, then only new blocks).
const POINT_HOURS = 13; // 150 five-minute candles
const POINT_TTL = 3_000;
// q = asset amount from the swapper's side (> 0: bought the asset), h = tx hash (Recent trades)
type Swap = { t: number; p: number; v: number; q?: number; h?: string };
const pstate = new Map<string, { at: number; last: bigint; pts: Swap[]; busy?: Promise<void> }>();

async function poolPoints(chainId: number, poolId: Hex, assetIs0: boolean, assetDec: number, quoteDec: number): Promise<Swap[]> {
  const key = `${chainId}:${poolId}`;
  let st = pstate.get(key);
  if (st && Date.now() - st.at < POINT_TTL) return st.pts;
  if (st?.busy) { await st.busy; return st.pts; }
  const c = getChain(chainId);
  const pm = c?.contracts?.poolManager;
  if (!pm) return [];
  const pc = serverClientFor(chainId);
  const run = (async () => {
    const head = await pc.getBlock();
    const toPrice = (tick: number) => (assetIs0 ? Math.pow(1.0001, tick) : 1 / Math.pow(1.0001, tick)) * Math.pow(10, assetDec - quoteDec);
    let from: bigint;
    let clock: (b: bigint) => number;
    if (!st) {
      const back = await pc.getBlock({ blockNumber: head.number - 10_000n });
      const bph = 10_000 / Math.max(1, (Number(head.timestamp) - Number(back.timestamp)) / 3600);
      from = head.number - BigInt(Math.ceil(bph * POINT_HOURS));
      clock = await blockClock(chainId, from, head.number);
    } else {
      from = st.last + 1n;
      if (from > head.number) { st.at = Date.now(); return; }
      const t0 = await pc.getBlock({ blockNumber: from });
      const a = Number(t0.timestamp), b = Number(head.timestamp), span = Number(head.number - from) || 1;
      clock = (x: bigint) => a + (Number(x - from) / span) * (b - a);
    }
    const logs = await swapLogsFull(chainId, pm, poolId, from, head.number);
    const pts = logs.map((l) => {
      const p = toPrice(l.tick);
      const q = Number(assetIs0 ? l.a0 : l.a1) / Math.pow(10, assetDec);
      return { t: Math.round(clock(l.block)), p, v: Math.abs(q) * p, q, h: l.tx };
    });
    const cut = Math.floor(Date.now() / 1000) - POINT_HOURS * 3600;
    const all = (st ? st.pts : []).concat(pts).filter((x) => x.t >= cut);
    st = { at: Date.now(), last: head.number, pts: all };
    pstate.set(key, st);
  })();
  if (st) st.busy = run;
  try { await run; } finally { if (st) st.busy = undefined; }
  return pstate.get(key)?.pts ?? [];
}

type RawLog = { blockNumber: Hex; data: Hex; topics: Hex[]; transactionHash?: Hex };
async function getLogsRaw(chainId: number, pm: Hex, poolId: Hex, from: bigint, to: bigint): Promise<RawLog[]> {
  // plain JSON-RPC (no viem batching: 3 big log pages in one body overflow the HTTP size limit)
  const url = process.env[`RPC_URL_${chainId}`] ?? getChain(chainId)?.rpcUrl;
  if (!url) throw new Error("no rpc");
  const r = await fetch(url, { method: "POST", cache: "no-store", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ address: pm, topics: [SWAP_TOPIC, poolId], fromBlock: "0x" + from.toString(16), toBlock: "0x" + to.toString(16) }] }) });
  const j = (await r.json()) as { result?: RawLog[]; error?: { message?: string } };
  if (j.error || !j.result) throw new Error(j.error?.message ?? "getLogs failed " + r.status);
  return j.result;
}
/**
 * Swap logs over any range. Alchemy caps a response at 10K logs and its error names a range that
 * works ("[0xA, 0xB]"): the rest is read in chunks of that size, 3 at a time (no request storm).
 */
async function swapLogsFull(chainId: number, pm: Hex, poolId: Hex, from: bigint, to: bigint): Promise<{ block: bigint; tick: number; a0: bigint; a1: bigint; tx?: string }[]> {
  let raw: RawLog[] = [];
  try {
    raw = await getLogsRaw(chainId, pm, poolId, from, to);
  } catch (e) {
    const m = /\[(0x[0-9a-f]+),\s*(0x[0-9a-f]+)\]/i.exec(String((e as { details?: string; message?: string })?.details ?? (e as Error)?.message ?? e));
    let size = m ? BigInt(m[2]) - BigInt(m[1]) + 1n : (to - from + 1n) / 16n;
    size = size / 2n; // margin: the busy part of the range may be denser; keeps each body small
    if (size < 2000n) size = 2000n;
    const ranges: [bigint, bigint][] = [];
    for (let a = from; a <= to; a += size) ranges.push([a, a + size - 1n > to ? to : a + size - 1n]);
    if (ranges.length > 400) throw e;
    let k = 0;
    const out: RawLog[][] = [];
    const worker = async () => {
      while (k < ranges.length) {
        const idx = k++;
        const [a, b] = ranges[idx];
        try { out[idx] = await getLogsRaw(chainId, pm, poolId, a, b); }
        catch { const mid = (a + b) / 2n; out[idx] = (await getLogsRaw(chainId, pm, poolId, a, mid)).concat(await getLogsRaw(chainId, pm, poolId, mid + 1n, b)); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    raw = out.flat();
  }
  return raw.map((l) => {
    const d = decodeEventLog({ abi: [SWAP], data: l.data, topics: l.topics as [Hex, ...Hex[]] }).args as { tick: number; amount0: bigint; amount1: bigint };
    return { block: BigInt(l.blockNumber), tick: Number(d.tick), a0: d.amount0, a1: d.amount1, tx: l.transactionHash };
  });
}

/** realtime USD price points of a v4 stock entry (oldest first) */
export async function v4PointsUsd(e: StockEntry, all: StockEntry[]): Promise<Swap[]> {
  if (!e.v4) return [];
  const qDec = e.v4.quote === "USDC" ? 6 : 18;
  const own = await poolPoints(e.chainId, e.v4.poolId as Hex, e.v4.assetIs0, e.tokenDecimals, qDec);
  if (e.v4.quote === "USDC") return own;
  const w = all.find((x) => x.chainId === e.chainId && x.sym === "WHYPE" && x.v4);
  if (!w || !w.v4) return [];
  const hype = await poolPoints(e.chainId, w.v4.poolId as Hex, w.v4.assetIs0, 18, 6);
  if (!hype.length) return [];
  // HYPE price at each swap = the last HYPE/USDC swap at or before it (else the first one known)
  let j = 0;
  return own.map((x) => {
    while (j + 1 < hype.length && hype[j + 1].t <= x.t) j++;
    const h = hype[j].p;
    return { ...x, p: x.p * h, v: x.v * h };
  });
}

// ---------------------------------------------------------------------------------------------
// Non-blocking access for page renders: returns what is cached (possibly stale) right away and
// refreshes in the background, ONE pool at a time (17 pools × 7 days of logs must never run at once).
const histCache = new Map<string, number[]>();
const queue: (() => Promise<void>)[] = [];
const queued = new Set<string>();
let running = false;
async function drain() {
  if (running) return;
  running = true;
  try { while (queue.length) { const job = queue.shift()!; await job().catch(() => {}); } } finally { running = false; }
}
export function v4HistoryUsdCached(e: StockEntry, all: StockEntry[]): number[] {
  if (process.env.COUR_V4_HISTORY_OFF === "1") return []; // local fork tests (anvil forwards every log query)
  const key = `${e.chainId}:${e.sym}`;
  const hit = histCache.get(key);
  const fresh = e.v4 && cache.get(`${e.chainId}:${e.v4.poolId}`);
  if ((!hit || !fresh || Date.now() - fresh.at > TTL) && !queued.has(key)) {
    queued.add(key);
    queue.push(async () => { try { const h = await v4HistoryUsd(e, all); if (h.length) histCache.set(key, h); } finally { queued.delete(key); } });
    void drain();
  }
  return hit ?? [];
}

// ---------------------------------------------------------------------------------------------
// Live LP fee of each v4 pool (StateView.getSlot0 → lpFee, ppm). Needed because many Elysium
// pools use DYNAMIC fees (PoolKey.fee = 0x800000 flag), so the key's fee is not the real fee.
const feeCache = new Map<string, { at: number; fee: number }>();
export async function v4LpFee(chainId: number, poolId: Hex, keyFee: number): Promise<number> {
  if (keyFee !== 0x800000) return keyFee / 1e6; // static fee: the key is the truth
  const k = `${chainId}:${poolId}`, hit = feeCache.get(k);
  if (hit && Date.now() - hit.at < 60_000) return hit.fee;
  const sv = (getChain(chainId)?.extra as { v4StateView?: Hex } | undefined)?.v4StateView;
  if (!sv) return 0;
  const r = await serverClientFor(chainId).readContract({ address: sv, abi: [parseAbiItem("function getSlot0(bytes32) view returns (uint160,int24,uint24,uint24)")], functionName: "getSlot0", args: [poolId] });
  const fee = (Number(r[3]) + Number(r[2] & 0xfff)) / 1e6; // lpFee + protocol fee (zeroForOne side, ppm)
  feeCache.set(k, { at: Date.now(), fee });
  return fee;
}
