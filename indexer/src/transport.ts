import {
  createTransport,
  http,
  type EIP1193RequestFn,
  type Transport,
} from "viem";

/**
 * Per-method routing transport: Envio HyperRPC for log/block range reads,
 * Alchemy for everything else (state reads such as `eth_call`).
 *
 * Why split: HyperRPC is purpose-built (and cheap/free) for the getLogs +
 * block-header firehose that dominates Ponder's historical catch-up and realtime
 * tip poll, but per Envio's docs it does NOT serve `eth_call`/state reads. The
 * indexer needs `eth_call` for immutable on-chain reads (`COURCurve.config`,
 * `COURToken.name/symbol`) issued through Ponder's `context.client`. Those are
 * routed to Alchemy. (`PriceReader.stockUsd` reads use a separate standalone
 * client in `lib.ts` and never touch this transport.)
 *
 * Fallback: if a HyperRPC call errors or times out, the same request is retried
 * on Alchemy automatically so indexing never stalls on a HyperRPC hiccup. A
 * circuit breaker trips after repeated failures and sends HYPER-eligible methods
 * straight to Alchemy for a cooldown — this bounds the *latency* of a HyperRPC
 * outage (it does not reduce Alchemy CU during one; the fallback must use Alchemy
 * regardless). Overall request rate — and therefore Alchemy CU — stays capped by
 * Ponder's `maxRequestsPerSecond` on the chain config.
 *
 * Secret hygiene: the Envio token is sent as an `Authorization: Bearer` header
 * (never in the URL), and the Alchemy URL (which embeds the API key) plus the
 * token are scrubbed from any error surfaced to Ponder's logger — see
 * `redactError`.
 */

// Only eth_getLogs goes to HyperRPC — that is the bulk, CU-heavy call that dominates
// the one-time historical backfill, so offloading it to HyperRPC is the real Alchemy-CU
// win. eth_getBlockByNumber (and friends) are routed to Alchemy directly: Ponder's
// realtime engine fetches a block PER block on this ~10 blocks/s chain, and the HyperRPC-
// then-Alchemy double-hop (HyperRPC 429s at its tier) added enough per-block latency that
// realtime fell behind (~5 blocks/s). Single-hop Alchemy (~81ms) keeps pace. (Deviates
// from "getBlock→HyperRPC" in the spec for this reason; getLogs — the bulk — stays HyperRPC.)
const HYPER_METHODS = new Set<string>(["eth_getLogs"]);

// Circuit breaker: after this many consecutive HyperRPC failures, skip HyperRPC
// for COOLDOWN_MS and serve HYPER-eligible methods from Alchemy directly.
const TRIP_THRESHOLD = 5;
const COOLDOWN_MS = 30_000;

const REDACTED = "<redacted>";

/** Collect secret substrings (full URLs + their trailing api-key/token segment). */
function collectSecrets(...values: (string | undefined)[]): string[] {
  const out = new Set<string>();
  for (const v of values) {
    if (!v) continue;
    out.add(v);
    const seg = v.split("/").filter(Boolean).pop();
    if (seg && seg !== v && seg.length >= 8) out.add(seg);
  }
  // Longest first so a full URL is replaced before its sub-segment.
  return [...out].sort((a, b) => b.length - a.length);
}

function redactString(s: string, secrets: string[]): string {
  let r = s;
  for (const sec of secrets) r = r.split(sec).join(REDACTED);
  return r;
}

/**
 * Scrub secrets from an error IN PLACE, preserving its type/prototype so Ponder's
 * retry classification (rate-limit detection, etc.) still works. Walks the common
 * viem error string fields and the `cause` chain.
 */
function redactError(err: unknown, secrets: string[]): unknown {
  if (!err || typeof err !== "object" || secrets.length === 0) return err;
  const e = err as Record<string, unknown>;
  for (const key of [
    "message",
    "shortMessage",
    "details",
    "stack",
    "url",
    "metaMessages",
  ]) {
    const v = e[key];
    try {
      if (typeof v === "string") {
        e[key] = redactString(v, secrets);
      } else if (Array.isArray(v)) {
        e[key] = v.map((x) => (typeof x === "string" ? redactString(x, secrets) : x));
      }
    } catch {
      // read-only prop — skip
    }
  }
  if (e.cause && e.cause !== err) redactError(e.cause, secrets);
  return err;
}

export function hyperRpcAlchemyTransport(opts: {
  hyperUrl: string;
  hyperToken: string;
  alchemyUrl: string;
  publicUrl?: string;
}): Transport {
  const { hyperUrl, hyperToken, alchemyUrl, publicUrl } = opts;
  const secrets = collectSecrets(alchemyUrl, hyperToken, hyperUrl, publicUrl);

  let consecutiveHyperFailures = 0;
  let cooldownUntil = 0;

  return (params) => {
    // retryCount: 0 on the inner transports — retries/backoff are owned by the
    // outer createTransport, and the per-method provider chain below does the
    // failover (so one provider's failure doesn't retry the dead endpoint first).
    const hyper = http(hyperUrl, {
      fetchOptions: { headers: { Authorization: `Bearer ${hyperToken}` } },
      // Short timeout so a slow HyperRPC getLogs fails over to Alchemy fast instead
      // of stalling the pipeline (15s would be catastrophic for realtime).
      timeout: 5_000,
      retryCount: 0,
    })(params);
    const alchemy = http(alchemyUrl, { retryCount: 0 })(params);
    const publicRpc = publicUrl ? http(publicUrl, { retryCount: 0 })(params) : null;

    return createTransport(
      {
        key: "cour-routed",
        name: "COUR routed (HyperRPC logs/blocks → Alchemy state → public fallback)",
        type: "cour-routed",
        request: (async ({ method, params: args }) => {
          const req = { method, params: args } as Parameters<typeof alchemy.request>[0];

          // Provider chain per method type. HYPER-eligible (logs/blocks) prefer
          // HyperRPC; everything else (eth_call state reads) goes to Alchemy first,
          // per spec. The public RH RPC is the LAST-RESORT fallback for every method
          // so a single provider's failure never stalls the indexer.
          const hyperEligible = HYPER_METHODS.has(method) && Date.now() >= cooldownUntil;
          const chain: Array<[name: string, t: typeof alchemy]> = hyperEligible
            ? [["hyper", hyper], ["alchemy", alchemy]]
            : [["alchemy", alchemy]];
          if (publicRpc) chain.push(["public", publicRpc]);

          let lastErr: unknown;
          for (let i = 0; i < chain.length; i++) {
            const [name, t] = chain[i];
            try {
              const res = await t.request(req);
              if (name === "hyper") consecutiveHyperFailures = 0;
              return res;
            } catch (err) {
              lastErr = err;
              if (name === "hyper" && ++consecutiveHyperFailures >= TRIP_THRESHOLD) {
                // HyperRPC keeps failing (e.g. 429) → skip it for a cooldown.
                cooldownUntil = Date.now() + COOLDOWN_MS;
                consecutiveHyperFailures = 0;
              }
              // try the next provider in the chain
            }
          }
          throw redactError(lastErr, secrets);
        }) as EIP1193RequestFn,
      },
      { retryCount: params.retryCount, timeout: params.timeout },
    );
  };
}

// Exported for unit inspection only.
export const __test = { collectSecrets, redactString, redactError, HYPER_METHODS };
