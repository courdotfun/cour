import { NextRequest, NextResponse } from "next/server";
import { getChain } from "@/lib/chains/registry";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";

// Same-origin JSON-RPC proxy for every browser READ (wallet webviews block or fail on direct
// calls to third-party RPC hosts — "HTTP request failed … Load failed"). Writes never come here:
// transactions are signed and sent by the user's wallet.
//  • POST /api/rpc?chain=<id> with a JSON-RPC request or batch
//  • read-only method allowlist; anything else → JSON-RPC error -32601
//  • rate limit per IP; tiny cache for identical reads; upstream fallback chain:
//      4663  → RPC_URL (Alchemy, server-only) → public RPC
//      other → RPC_URL_<id> (server-only) → registry public RPC
export const dynamic = "force-dynamic";

const READ_METHODS = new Set([
  "eth_chainId",
  "net_version",
  "eth_blockNumber",
  "eth_call",
  "eth_getBalance",
  "eth_getCode",
  "eth_getStorageAt",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_getLogs",
  "eth_estimateGas",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
]);
const MAX_BATCH = 50;
const MAX_LOG_SPAN = 10_000n;
const RL_PER_MIN = Number(process.env.RPC_PROXY_RL_PER_MIN ?? 600); // requests (batch items) / IP / min

type Rpc = { jsonrpc?: string; id?: unknown; method?: string; params?: unknown[] };

function upstreams(chainId: number): string[] {
  const c = getChain(chainId);
  const list = [
    process.env[`RPC_URL_${chainId}`],
    chainId === 4663 ? process.env.RPC_URL : undefined,
    chainId === 4663 ? "https://rpc.mainnet.chain.robinhood.com" : undefined,
    c?.rpcUrl,
  ].filter((u): u is string => !!u && (/^https:\/\//.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(u))); // loopback = local fork tests
  return [...new Set(list)];
}

// short-lived cache for identical reads (many components ask the same thing at once)
const cache = new Map<string, { at: number; body: unknown }>();
const TTL: Record<string, number> = { eth_chainId: 3_600_000, net_version: 3_600_000, eth_blockNumber: 1_000, eth_gasPrice: 3_000 };
const DEFAULT_TTL = 1_500;
const NO_CACHE = new Set(["eth_getTransactionReceipt", "eth_getTransactionCount", "eth_estimateGas"]);

function err(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function checkLogs(params: unknown[] | undefined): string | null {
  const f = (params?.[0] ?? {}) as { fromBlock?: string; toBlock?: string; blockHash?: string };
  if (f.blockHash) return null;
  const toN = (v?: string) => (v && /^0x[0-9a-f]+$/i.test(v) ? BigInt(v) : null);
  const from = toN(f.fromBlock), to = toN(f.toBlock);
  if (from === null || to === null) return "eth_getLogs needs explicit numeric fromBlock/toBlock";
  if (to - from > MAX_LOG_SPAN) return `eth_getLogs range > ${MAX_LOG_SPAN} blocks`;
  return null;
}

async function forward(chainId: number, items: Rpc[]): Promise<unknown[]> {
  let lastErr = "no upstream";
  for (const url of upstreams(chainId)) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(items.map((x) => ({ jsonrpc: "2.0", id: x.id, method: x.method, params: x.params ?? [] }))),
        signal: AbortSignal.timeout(12_000),
        cache: "no-store",
      });
      if (!r.ok) {
        lastErr = `upstream ${r.status}`;
        continue;
      }
      const j = await r.json();
      const arr = Array.isArray(j) ? j : [j];
      // An upstream that rate-limits/errors at the transport level for every item → try the next.
      if (arr.length && arr.every((x: any) => x?.error && (x.error.code === 429 || x.error.code === -32005))) {
        lastErr = "upstream rate-limited";
        continue;
      }
      return arr;
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  return items.map((x) => err(x.id, -32603, `RPC unavailable (${lastErr})`));
}

export async function POST(req: NextRequest) {
  const chainId = Number(req.nextUrl.searchParams.get("chain"));
  const chain = getChain(chainId);
  if (!chain || !upstreams(chainId).length) return NextResponse.json(err(null, -32602, "unsupported chain"), { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(err(null, -32700, "parse error"), { status: 400 });
  }
  const isBatch = Array.isArray(body);
  const items = (isBatch ? body : [body]) as Rpc[];
  if (!items.length || items.length > MAX_BATCH) return NextResponse.json(err(null, -32600, `batch size 1..${MAX_BATCH}`), { status: 400 });

  const rl = rateLimit(`rpc:${clientIp(req)}`, RL_PER_MIN, 60_000);
  // count the whole batch against the budget
  for (let i = 1; i < items.length && rl.ok; i++) rateLimit(`rpc:${clientIp(req)}`, RL_PER_MIN, 60_000);
  if (!rl.ok) {
    return NextResponse.json(isBatch ? items.map((x) => err(x.id, 429, "rate limited")) : err(items[0].id, 429, "rate limited"), {
      status: 429,
      headers: { "retry-after": String(rl.retryAfter ?? 5) },
    });
  }

  const out: unknown[] = new Array(items.length);
  const todo: { i: number; x: Rpc; key: string | null }[] = [];
  const now = Date.now();
  items.forEach((x, i) => {
    if (!x || typeof x.method !== "string" || !READ_METHODS.has(x.method)) {
      out[i] = err(x?.id, -32601, `method not allowed: ${x?.method}`);
      return;
    }
    if (x.method === "eth_getLogs") {
      const bad = checkLogs(x.params);
      if (bad) return void (out[i] = err(x.id, -32602, bad));
    }
    const key = NO_CACHE.has(x.method) ? null : `${chainId}:${x.method}:${JSON.stringify(x.params ?? [])}`;
    const hit = key ? cache.get(key) : undefined;
    if (hit && now - hit.at < (TTL[x.method] ?? DEFAULT_TTL)) {
      out[i] = { ...(hit.body as object), id: x.id };
      return;
    }
    todo.push({ i, x, key });
  });

  if (todo.length) {
    // upstream ids must be unique inside one batch
    const res = await forward(chainId, todo.map((t, k) => ({ ...t.x, id: k })));
    const byId = new Map<number, any>(res.map((r: any) => [Number(r?.id), r]));
    todo.forEach((t, k) => {
      const r = byId.get(k) ?? err(t.x.id, -32603, "no response");
      const reply = { ...r, id: t.x.id };
      out[t.i] = reply;
      if (t.key && !r.error) {
        if (cache.size > 5_000) cache.clear();
        cache.set(t.key, { at: now, body: { jsonrpc: "2.0", result: r.result } });
      }
    });
  }

  return NextResponse.json(isBatch ? out : out[0], { headers: { "cache-control": "no-store" } });
}
