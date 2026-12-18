// COUR event handlers — Factory (TokenLaunched + admin), COURHook (Trade, Graduated), FeeVault (fees, claims,
// buybacks), COURToken (Transfer → holders). Every swap in a COUR pool, curve or pool phase, emits exactly one
// hook `Trade`, so the PoolManager is not indexed.
//
// Per-chain entities (config.yaml `disable_default_cross_chain`); addresses arrive lowercase. Preload optimization
// runs each handler twice; external reads go through effects (src/effects.ts) and writes land on the second pass.
// Excluded tokens (src/deployment.json) are indexed with `listed = false` and never touch UserStats / GlobalStat.
import { indexer } from "envio";

import { chainCfg, isExcludedHolder, isExcludedToken, ZERO } from "../chains";
import { poolConfig, quoteDecimals, quoteUsd, tokenMeta } from "../effects";
import { INTERVALS, progressBps, quotePerToken, toWhole, usdFloat, usdMinuteKey } from "../lib";

const GLOBAL = "global";
const lc = (s: string) => s.toLowerCase();
const evId = (event: any) => `${event.transaction.hash}-${event.logIndex}`;
const txFrom = (event: any) => lc(event.transaction.from ?? ZERO);

// ------------------------------------------------------------------- shared helpers
async function bumpGlobal(
  context: any,
  d: Partial<{ totalTokens: number; totalGraduated: number; totalTrades: number; totalVolumeUsd: number }>,
) {
  const g = await context.GlobalStat.get(GLOBAL);
  context.GlobalStat.set({
    id: GLOBAL,
    totalTokens: (g?.totalTokens ?? 0) + (d.totalTokens ?? 0),
    totalGraduated: (g?.totalGraduated ?? 0) + (d.totalGraduated ?? 0),
    totalTrades: (g?.totalTrades ?? 0) + (d.totalTrades ?? 0),
    totalVolumeUsd: (g?.totalVolumeUsd ?? 0) + (d.totalVolumeUsd ?? 0),
  });
}

async function bumpUser(context: any, addr: string, d: { volumeUsd?: number; tradeCount?: number; launchCount?: number }) {
  const u = await context.UserStats.get(addr);
  context.UserStats.set({
    id: addr,
    volumeUsd: (u?.volumeUsd ?? 0) + (d.volumeUsd ?? 0),
    tradeCount: (u?.tradeCount ?? 0) + (d.tradeCount ?? 0),
    launchCount: (u?.launchCount ?? 0) + (d.launchCount ?? 0),
  });
}

/** quote→USD (1e18) at `ts`, plus the per-minute StockPrice snapshot row. null = unpriced quote. */
async function usdAt(context: any, quote: string, ts: number): Promise<bigint | null> {
  const minute = usdMinuteKey(ts);
  const p = (await context.effect(quoteUsd, { quote, minute })) as bigint | null;
  if (p !== null && p !== undefined) {
    const bucketTs = Math.floor(ts / 60) * 60;
    const id = `${quote}-${bucketTs}`;
    if (!(await context.StockPrice.get(id))) context.StockPrice.set({ id, stock: quote, priceUsdX18: p, ts: bucketTs });
  }
  return p ?? null;
}

/** Fold a trade into every candle interval. */
async function updateCandles(
  context: any,
  token: string,
  ts: number,
  priceStock: number,
  priceUsd: number | null,
  volStock: number,
  volUsd: number,
) {
  for (const { label, size } of INTERVALS) {
    const bucketTs = Math.floor(ts / size) * size;
    const id = `${token}-${label}-${bucketTs}`;
    const row = await context.Candle.get(id);
    if (!row) {
      context.Candle.set({
        id,
        token,
        interval: label,
        bucketTs,
        openStock: priceStock,
        highStock: priceStock,
        lowStock: priceStock,
        closeStock: priceStock,
        openUsd: priceUsd ?? undefined,
        highUsd: priceUsd ?? undefined,
        lowUsd: priceUsd ?? undefined,
        closeUsd: priceUsd ?? undefined,
        volumeStock: volStock,
        volumeUsd: volUsd,
        ts: bucketTs,
      });
      continue;
    }
    context.Candle.set({
      ...row,
      highStock: Math.max(row.highStock, priceStock),
      lowStock: Math.min(row.lowStock, priceStock),
      closeStock: priceStock,
      highUsd: priceUsd === null ? row.highUsd : row.highUsd == null ? priceUsd : Math.max(row.highUsd, priceUsd),
      lowUsd: priceUsd === null ? row.lowUsd : row.lowUsd == null ? priceUsd : Math.min(row.lowUsd, priceUsd),
      closeUsd: priceUsd === null ? row.closeUsd : priceUsd,
      openUsd: row.openUsd == null ? (priceUsd ?? undefined) : row.openUsd,
      volumeStock: row.volumeStock + volStock,
      volumeUsd: row.volumeUsd + volUsd,
    });
  }
}

function recordAdmin(event: any, context: any, type: string, data: Record<string, unknown>) {
  const json = JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
  context.AdminEvent.set({
    id: evId(event),
    type,
    data: json,
    txHash: event.transaction.hash,
    ts: Number(event.block.timestamp),
    block: Number(event.block.number),
  });
}

// ------------------------------------------------------- dynamic contract registration
indexer.contractRegister({ contract: "COURFactory", event: "TokenLaunched" }, async ({ event, context }) => {
  context.chain.COURToken.add(event.params.token);
});

// ---------------------------------------------------------------- TokenLaunched
indexer.onEvent({ contract: "COURFactory", event: "TokenLaunched" }, async ({ event, context }) => {
  const a = event.params;
  const chainId = event.chainId as number;
  const token = lc(a.token);
  const quote = lc(a.quote);
  const ts = Number(event.block.timestamp);
  const listed = !isExcludedToken(chainId, token);

  const [cfg, meta, qDec, usdX18] = await Promise.all([
    context.effect(poolConfig, token),
    context.effect(tokenMeta, token),
    context.effect(quoteDecimals, quote),
    usdAt(context, quote, ts),
  ]);
  const stockDecimals = qDec ?? 18;
  // the pool's start price is the curve start (COURHook.launch initializes the pool at sqrtStart)
  const sqrtStart = cfg?.sqrtStart ?? BigInt(a.startSqrtPriceX96);
  const tokenIsZero = cfg?.tokenIsZero ?? token < quote;
  const price = quotePerToken(sqrtStart, tokenIsZero, stockDecimals);

  context.Token.set({
    id: token,
    name: meta.name ?? undefined,
    symbol: meta.symbol ?? undefined,
    metadataURI: a.metadataURI,
    creator: lc(a.creator),
    stock: quote,
    stockDecimals,
    feeBps: Number(a.creatorFeeBps),
    mode: Number(a.creatorMode),
    feeRecipient: lc(a.feeRecipient),
    listed,
    launchedAt: ts,
    launchBlock: Number(event.block.number),
    launchTx: event.transaction.hash,
    poolId: lc(a.poolId),
    tokenIsZero,
    sqrtStart,
    sqrtGrad: cfg?.sqrtGrad ?? 0n,
    curveLiquidity: cfg?.curveLiquidity ?? 0n,
    curveTokens: cfg?.curveTokens ?? 0n,
    startMcQuote: a.startMcQuote,
    graduationRaise: a.graduationRaise,
    usdPriced: a.usdPriced,
    graduated: false,
    graduatedAt: undefined,
    graduationTx: undefined,
    lpLiquidity: undefined,
    lastSqrtPriceX96: sqrtStart,
    progressBps: 0,
    lastPriceStock: price,
    lastPriceUsd: usdX18 === null ? undefined : price * (usdFloat(usdX18) as number),
    volumeStock: 0,
    volumeUsd: 0,
    tradeCount: 0,
    lastTradeAt: undefined,
  });
  context.Pool.set({ id: lc(a.poolId), token, stock: quote, tokenIsCurrency0: tokenIsZero });

  if (listed) {
    await bumpGlobal(context, { totalTokens: 1 });
    await bumpUser(context, txFrom(event), { launchCount: 1 });
  }
});

// ------------------------------------------------------------------------ Trade
indexer.onEvent({ contract: "COURHook", event: "Trade" }, async ({ event, context }) => {
  const a = event.params;
  const token = lc(a.token);
  const ts = Number(event.block.timestamp);
  const row = await context.Token.get(token);
  if (!row) {
    context.log.warn(`Trade for unknown token ${token} — skipped`);
    return;
  }
  const sqrtP = BigInt(a.sqrtPriceX96);
  const price = quotePerToken(sqrtP, row.tokenIsZero, row.stockDecimals);
  const usdX18 = await usdAt(context, row.stock, ts);
  const usd = usdFloat(usdX18);
  const volStock = toWhole(a.quoteAmount, row.stockDecimals);
  const volUsd = usd === null ? 0 : volStock * usd;
  const priceUsd = usd === null ? null : price * usd;
  const trader = txFrom(event);

  context.Trade.set({
    id: evId(event),
    token,
    listed: row.listed,
    // Graduated is emitted inside the graduating swap's beforeSwap, i.e. before this Trade: that swap is "curve"
    source: row.graduated && row.graduationTx !== event.transaction.hash ? "pool" : "curve",
    side: a.isBuy ? "buy" : "sell",
    trader,
    sender: lc(a.sender),
    stockAmount: a.quoteAmount,
    tokenAmount: a.tokenAmount,
    fee: a.fee,
    tax: a.tax,
    priceStock: price,
    priceUsd: priceUsd ?? undefined,
    sqrtPriceX96: sqrtP,
    txHash: event.transaction.hash,
    logIndex: event.logIndex,
    ts,
    block: Number(event.block.number),
  });

  context.Token.set({
    ...row,
    lastSqrtPriceX96: sqrtP,
    progressBps: progressBps(sqrtP, row),
    lastPriceStock: price,
    lastPriceUsd: priceUsd ?? row.lastPriceUsd,
    volumeStock: row.volumeStock + volStock,
    volumeUsd: row.volumeUsd + volUsd,
    tradeCount: row.tradeCount + 1,
    lastTradeAt: ts,
  });
  await updateCandles(context, token, ts, price, priceUsd, volStock, volUsd);

  if (row.listed) {
    await bumpGlobal(context, { totalTrades: 1, totalVolumeUsd: volUsd });
    await bumpUser(context, trader, { tradeCount: 1, volumeUsd: volUsd });
  }
});

// -------------------------------------------------------------------- Graduated
indexer.onEvent({ contract: "COURHook", event: "Graduated" }, async ({ event, context }) => {
  const token = lc(event.params.token);
  const row = await context.Token.get(token);
  if (!row) return;
  context.Token.set({
    ...row,
    graduated: true,
    graduatedAt: Number(event.block.timestamp),
    graduationTx: event.transaction.hash,
    lpLiquidity: BigInt(event.params.liquidity),
    progressBps: 10000,
  });
  if (row.listed) await bumpGlobal(context, { totalGraduated: 1 });
});

// ---------------------------------------------------------------------- fees
indexer.onEvent({ contract: "COURFeeVault", event: "FeeTaken" }, async ({ event, context }) => {
  context.FeeEvent.set({
    id: evId(event),
    token: lc(event.params.token),
    payer: txFrom(event),
    stockFee: event.params.amount,
    toCreatorSide: event.params.toCreatorSide,
    toPlatform: event.params.toPlatform,
    txHash: event.transaction.hash,
    logIndex: event.logIndex,
    ts: Number(event.block.timestamp),
  });
});

// ----------------------------------------------------------------------- claims
function setClaim(
  event: any,
  context: any,
  kind: "creator" | "holder" | "platform",
  token: string | undefined,
  stock: string | undefined,
  recipient: string,
  amount: bigint,
) {
  context.Claim.set({
    id: evId(event),
    kind,
    token,
    stock,
    recipient: lc(recipient),
    amount,
    txHash: event.transaction.hash,
    logIndex: event.logIndex,
    ts: Number(event.block.timestamp),
  });
}
indexer.onEvent({ contract: "COURFeeVault", event: "FeeClaimed" }, async ({ event, context }) =>
  setClaim(event, context, "creator", lc(event.params.token), undefined, event.params.recipient, event.params.amount),
);
indexer.onEvent({ contract: "COURFeeVault", event: "HolderClaimed" }, async ({ event, context }) =>
  setClaim(event, context, "holder", lc(event.params.token), undefined, event.params.holder, event.params.amount),
);
indexer.onEvent({ contract: "COURFeeVault", event: "PlatformClaimed" }, async ({ event, context }) =>
  setClaim(event, context, "platform", undefined, lc(event.params.quote), event.params.treasury, event.params.amount),
);

// --------------------------------------------------------------------- buyback
indexer.onEvent({ contract: "COURFeeVault", event: "BuybackExecuted" }, async ({ event, context }) => {
  context.Buyback.set({
    id: evId(event),
    token: lc(event.params.token),
    stockIn: event.params.quoteIn,
    tokensOut: event.params.tokensOut,
    burned: event.params.burned,
    txHash: event.transaction.hash,
    ts: Number(event.block.timestamp),
  });
});

// ------------------------------------------------------------- FeeRecipientChanged
indexer.onEvent({ contract: "COURFeeVault", event: "FeeRecipientChanged" }, async ({ event, context }) => {
  const row = await context.Token.get(lc(event.params.token));
  if (row) context.Token.set({ ...row, feeRecipient: lc(event.params.newRecipient) });
});

// ------------------------------------------------------------- ERC-20 Transfer → holders
indexer.onEvent({ contract: "COURToken", event: "Transfer" }, async ({ event, context }) => {
  const value = event.params.value;
  if (value === 0n) return;
  const token = lc(event.srcAddress);
  const from = lc(event.params.from);
  const to = lc(event.params.to);
  const chainId = event.chainId as number;
  const [hFrom, hTo] = await Promise.all([context.Holder.get(`${token}-${from}`), context.Holder.get(`${token}-${to}`)]);

  const apply = (addr: string, delta: bigint, existing: any) => {
    if (addr === ZERO) return;
    context.Holder.set({
      id: `${token}-${addr}`,
      token,
      address: addr,
      balance: existing ? existing.balance + delta : delta < 0n ? 0n : delta,
      isExcluded: isExcludedHolder(chainId, addr),
    });
  };
  if (from === to) {
    apply(from, 0n, hFrom);
    return;
  }
  apply(from, -value, hFrom);
  apply(to, value, hTo);
});

// ------------------------------------------------------------------ admin (Factory / FeeVault)
indexer.onEvent({ contract: "COURFactory", event: "QuoteDeniedSet" }, async ({ event, context }) => {
  const id = lc(event.params.quote);
  const s = await context.Stock.get(id);
  context.Stock.set({ id, denied: event.params.denied, curated: s?.curated ?? false });
  recordAdmin(event, context, "QuoteDeniedSet", { quote: id, denied: event.params.denied });
});
indexer.onEvent({ contract: "COURFactory", event: "QuoteCuratedSet" }, async ({ event, context }) => {
  const id = lc(event.params.quote);
  const s = await context.Stock.get(id);
  context.Stock.set({ id, denied: s?.denied ?? false, curated: event.params.curated });
  recordAdmin(event, context, "QuoteCuratedSet", { quote: id, curated: event.params.curated });
});
indexer.onEvent({ contract: "COURFactory", event: "CustomQuoteEnabledSet" }, async ({ event, context }) =>
  recordAdmin(event, context, "CustomQuoteEnabledSet", { enabled: event.params.enabled }),
);
indexer.onEvent({ contract: "COURFactory", event: "LaunchParamsSet" }, async ({ event, context }) =>
  recordAdmin(event, context, "LaunchParamsSet", {
    startMcUsd: event.params.startMcUsd,
    minRefLiqUsd: event.params.minRefLiqUsd,
    launchFee: event.params.launchFee,
  }),
);
indexer.onEvent({ contract: "COURFactory", event: "LaunchesPausedSet" }, async ({ event, context }) =>
  recordAdmin(event, context, "LaunchesPausedSet", { paused: event.params.paused }),
);
indexer.onEvent({ contract: "COURFeeVault", event: "TreasurySet" }, async ({ event, context }) =>
  recordAdmin(event, context, "TreasurySet", { treasury: event.params.treasury }),
);

// Keep chainCfg referenced so a bad chain id fails loudly at load.
void chainCfg;
