// COUR event handlers — HyperIndex port of indexer/src/index.ts (Ponder), 1:1 semantics.
//
// Multi-chain: every entity is per-chain (config.yaml `disable_default_cross_chain`), so
// `context.Token.get(addr)` reads THIS chain's row and every row carries chain_id.
// Addresses arrive lowercase (`address_format: lowercase`).
//
// Preload optimization runs each handler twice; all external reads go through effects
// (src/effects.ts) so they're memoized/batched, and writes only land on the second pass.
import { indexer } from "envio";

import { chainCfg, isExcludedHolder, ZERO } from "../chains";
import { curveConfig, tokenMeta, stockUsd } from "../effects";
import {
  INTERVALS,
  priceStockWhole,
  priceX18FromReserves,
  progressBps as calcProgressBps,
  stockUsdFloat,
  toWhole,
  usdMinuteKey,
} from "../lib";
import { poolIdFilter, poolIds, loaderOk } from "../poolIds";

const GLOBAL = "global";
const lc = (s: string) => s.toLowerCase();
const evId = (event: any) => `${event.transaction.hash}-${event.logIndex}`;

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

/** stock→USD (1e18) for a trade at `ts`, plus the per-minute StockPrice snapshot row. */
async function usdForTrade(context: any, stock: string, ts: number): Promise<bigint | null> {
  if (stock === ZERO) return null;
  const minute = usdMinuteKey(ts);
  const p = (await context.effect(stockUsd, { stock, minute })) as bigint | null;
  if (p !== null && p !== undefined) {
    const bucketTs = Math.floor(ts / 60) * 60;
    const id = `${stock}-${bucketTs}`;
    const existing = await context.StockPrice.get(id);
    if (!existing) context.StockPrice.set({ id, stock, priceUsdX18: p, ts: bucketTs });
  }
  return p ?? null;
}

/** Fold a trade into every candle interval (same OHLC rules as Ponder's updateCandles). */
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

// ------------------------------------------------------- dynamic contract registration
indexer.contractRegister({ contract: "COURFactory", event: "TokenLaunched" }, async ({ event, context }) => {
  context.chain.COURCurve.add(event.params.curve);
  context.chain.COURToken.add(event.params.token);
});

// ---------------------------------------------------------------- TokenLaunched
indexer.onEvent({ contract: "COURFactory", event: "TokenLaunched" }, async ({ event, context }) => {
  const a = event.params;
  const tokenAddr = lc(a.token);
  const curveAddr = lc(a.curve);
  const stock = lc(a.stock);
  const ts = Number(event.block.timestamp);

  const [cfg, meta, usdX18, pre] = await Promise.all([
    context.effect(curveConfig, curveAddr),
    context.effect(tokenMeta, tokenAddr),
    usdForTrade(context, stock, ts),
    context.Token.get(tokenAddr),
  ]);
  const stockDecimals = cfg?.stockDecimals ?? 18;
  const vS0 = cfg?.vS0 ?? 0n;
  const vT0 = cfg?.vT0 ?? 0n;
  const vTStop = cfg?.vTStop ?? 0n;

  const startPriceX = a.startPriceX;
  const priceStock = priceStockWhole(startPriceX, stockDecimals);
  const sUsd = stockUsdFloat(usdX18);
  const priceUsd = sUsd === null ? null : priceStock * sUsd;

  context.Token.set({
    id: tokenAddr,
    curve: curveAddr,
    name: meta.name ?? undefined,
    symbol: meta.symbol ?? undefined,
    metadataURI: a.metadataURI,
    creator: lc(a.creator),
    stock,
    stockDecimals,
    feeBps: Number(a.creatorFeeBps),
    mode: Number(a.creatorMode),
    feeRecipient: lc(a.feeRecipient),
    startPriceX,
    launchedAt: ts,
    launchBlock: Number(event.block.number),
    graduated: false,
    graduatedAt: undefined,
    poolId: undefined,
    positionId: undefined,
    vS: vS0,
    vT: vT0,
    vT0,
    vTStop,
    progressBps: 0,
    lastPriceStock: priceStock,
    lastPriceUsd: priceUsd ?? undefined,
    volumeStock: 0,
    volumeUsd: 0,
    tradeCount: 0,
    lastTradeAt: undefined,
    // The creator's initial buy is emitted BEFORE TokenLaunched in the launch tx (log order:
    // CurveTrade < TokenLaunched), so a provisional row may already hold its effect on the
    // curve state — keep it instead of resetting to the launch config. (Ponder lost it.)
    ...(pre
      ? {
          vS: pre.vS,
          vT: pre.vT,
          progressBps: pre.progressBps,
          lastPriceStock: pre.lastPriceStock,
          lastPriceUsd: pre.lastPriceUsd ?? priceUsd ?? undefined,
          volumeStock: pre.volumeStock,
          volumeUsd: pre.volumeUsd,
          tradeCount: pre.tradeCount,
          lastTradeAt: pre.lastTradeAt,
        }
      : {}),
  });

  // The initial mint goes to the curve; make sure its holder row is excluded.
  const hid = `${tokenAddr}-${curveAddr}`;
  const h = await context.Holder.get(hid);
  context.Holder.set({
    id: hid,
    token: tokenAddr,
    address: curveAddr,
    balance: h?.balance ?? 0n,
    isExcluded: true,
  });

  await bumpUser(context, lc(a.creator), { launchCount: 1 });
  await bumpGlobal(context, { totalTokens: 1 });
});

// ------------------------------------------------------------------- CurveTrade
indexer.onEvent({ contract: "COURCurve", event: "CurveTrade" }, async ({ event, context }) => {
  const a = event.params;
  const tokenAddr = lc(a.token);
  const ts = Number(event.block.timestamp);

  const curveAddr = lc(event.srcAddress);
  const existingRow = await context.Token.get(tokenAddr);
  // Initial buy happens BEFORE TokenLaunched in the launch tx → no token row yet. Read the
  // curve's immutable config so decimals/stock (→ price & USD) are right, and create a
  // provisional row that TokenLaunched (same tx) completes.
  const cfg = existingRow ? null : await context.effect(curveConfig, curveAddr);
  const row: any =
    existingRow ??
    (cfg
      ? {
          id: tokenAddr,
          curve: curveAddr,
          name: undefined,
          symbol: undefined,
          metadataURI: undefined,
          creator: cfg.creator,
          stock: cfg.stock,
          stockDecimals: cfg.stockDecimals,
          feeBps: cfg.creatorFeeBps,
          mode: cfg.mode,
          feeRecipient: undefined,
          startPriceX: 0n,
          launchedAt: Number(event.block.timestamp),
          launchBlock: Number(event.block.number),
          graduated: false,
          graduatedAt: undefined,
          poolId: undefined,
          positionId: undefined,
          vS: cfg.vS0,
          vT: cfg.vT0,
          vT0: cfg.vT0,
          vTStop: cfg.vTStop,
          progressBps: 0,
          lastPriceStock: 0,
          lastPriceUsd: undefined,
          volumeStock: 0,
          volumeUsd: 0,
          tradeCount: 0,
          lastTradeAt: undefined,
        }
      : null);
  const stockDecimals = row ? row.stockDecimals : 18;
  const stock = row ? row.stock : ZERO;

  const vS = a.vS;
  const vT = a.vT;
  const priceStock = priceStockWhole(priceX18FromReserves(vS, vT), stockDecimals);
  const sUsd = stockUsdFloat(await usdForTrade(context, stock, ts));
  const priceUsd = sUsd === null ? null : priceStock * sUsd;
  const volStock = toWhole(a.stockAmount, stockDecimals);
  const volUsd = sUsd === null ? 0 : volStock * sUsd;
  const trader = lc(a.trader);

  context.Trade.set({
    id: evId(event),
    token: tokenAddr,
    source: "curve",
    side: a.isBuy ? "buy" : "sell",
    trader,
    stockAmount: a.stockAmount,
    tokenAmount: a.tokenAmount,
    fee: a.fee,
    tax: a.tax,
    priceStock,
    priceUsd: priceUsd ?? undefined,
    vS,
    vT,
    txHash: event.transaction.hash,
    logIndex: event.logIndex,
    ts,
    block: Number(event.block.number),
  });

  if (row) {
    context.Token.set({
      ...row,
      vS,
      vT,
      progressBps: calcProgressBps(row.vT0, row.vTStop, vT),
      lastPriceStock: priceStock,
      lastPriceUsd: priceUsd ?? row.lastPriceUsd,
      volumeStock: row.volumeStock + volStock,
      volumeUsd: row.volumeUsd + volUsd,
      tradeCount: row.tradeCount + 1,
      lastTradeAt: ts,
    });
  }

  await updateCandles(context, tokenAddr, ts, priceStock, priceUsd, volStock, volUsd);
  await bumpUser(context, trader, { volumeUsd: volUsd, tradeCount: 1 });
  await bumpGlobal(context, { totalTrades: 1, totalVolumeUsd: volUsd });
});

// --------------------------------------------------------------------- Graduated
indexer.onEvent({ contract: "COURFactory", event: "Graduated" }, async ({ event, context }) => {
  const tokenAddr = lc(event.params.token);
  const poolId = lc(event.params.poolId);
  const ts = Number(event.block.timestamp);
  const chainId = event.chainId as number;

  const row = await context.Token.get(tokenAddr);
  const stock = row ? row.stock : ZERO;
  // v4 sorts pool currencies by address; token is currency0 if token < stock.
  const tokenIsCurrency0 = BigInt(tokenAddr) < BigInt(stock);

  if (row) {
    context.Token.set({
      ...row,
      graduated: true,
      graduatedAt: ts,
      poolId,
      positionId: event.params.positionId,
    });
  }
  const existingPool = await context.Pool.get(poolId);
  if (!existingPool) context.Pool.set({ id: poolId, token: tokenAddr, stock, tokenIsCurrency0 });

  await bumpGlobal(context, { totalGraduated: 1 });

  // New pool not in the startup PoolManager filter → restart to pick it up (see src/poolIds.ts).
  if (!context.isPreload && loaderOk(chainId) && !poolIds(chainId).includes(poolId as any)) {
    context.log.warn(`[cour-hx] new pool ${poolId} on ${chainId} not in startup filter — restarting indexer`);
    // Give the logger a tick, then exit; server/start.ts respawns `envio start`.
    await new Promise((r) => setTimeout(r, 250));
    process.exit(75);
  }
});

// ----------------------------------------------------------------- FeeTaken (x2)
async function recordFee(event: any, context: any, source: "vault" | "hook") {
  const a = event.params;
  context.FeeEvent.set({
    id: evId(event),
    token: lc(a.token),
    payer: lc(a.payer),
    stockFee: a.stockFee,
    toCreatorSide: a.toCreatorSide,
    toPlatform: a.toPlatform,
    source,
    txHash: event.transaction.hash,
    logIndex: event.logIndex,
    ts: Number(event.block.timestamp),
  });
}
indexer.onEvent({ contract: "COURFeeVault", event: "FeeTaken" }, async ({ event, context }) =>
  recordFee(event, context, "vault"),
);
indexer.onEvent({ contract: "COURHook", event: "FeeTaken" }, async ({ event, context }) =>
  recordFee(event, context, "hook"),
);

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
  setClaim(event, context, "platform", undefined, lc(event.params.stock), event.params.treasury, event.params.amount),
);

// --------------------------------------------------------------------- buyback
indexer.onEvent({ contract: "COURFeeVault", event: "BuybackExecuted" }, async ({ event, context }) => {
  context.Buyback.set({
    id: evId(event),
    token: lc(event.params.token),
    stockIn: event.params.stockIn,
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

// ------------------------------------------------------------- ERC-20 Transfer
indexer.onEvent({ contract: "COURToken", event: "Transfer" }, async ({ event, context }) => {
  const value = event.params.value;
  if (value === 0n) return;
  const tokenAddr = lc(event.srcAddress);
  const from = lc(event.params.from);
  const to = lc(event.params.to);
  const chainId = event.chainId as number;

  const [tok, hFrom, hTo] = await Promise.all([
    context.Token.get(tokenAddr),
    context.Holder.get(`${tokenAddr}-${from}`),
    context.Holder.get(`${tokenAddr}-${to}`),
  ]);
  const curve = tok ? tok.curve : null;

  const apply = (addr: string, delta: bigint, existing: any) => {
    if (addr === ZERO) return;
    const id = `${tokenAddr}-${addr}`;
    context.Holder.set({
      id,
      token: tokenAddr,
      address: addr,
      balance: existing ? existing.balance + delta : delta < 0n ? 0n : delta,
      isExcluded: isExcludedHolder(chainId, addr, curve),
    });
  };
  if (from === to) {
    // Self-transfer: net zero; just ensure the row exists (Ponder applied -v then +v).
    apply(from, 0n, hFrom);
    return;
  }
  apply(from, -value, hFrom);
  apply(to, value, hTo);
});

// ------------------------------------------------------- PoolManager (COUR pools only)
indexer.onEvent(
  {
    contract: "PoolManager",
    event: "Swap",
    where: ({ chain }: any) => ({ params: [{ id: poolIdFilter(chain.id) }] }),
  },
  async ({ event, context }) => {
    const id = lc(event.params.id);
    const p = await context.Pool.get(id);
    if (!p) return; // not a COUR pool
    const ts = Number(event.block.timestamp);
    const tok = await context.Token.get(p.token);
    const stockDecimals = tok ? tok.stockDecimals : 18;

    const amount0 = event.params.amount0;
    const amount1 = event.params.amount1;
    // Pool-perspective deltas: positive = currency enters the pool.
    const tokenDelta = p.tokenIsCurrency0 ? amount0 : amount1;
    const stockDelta = p.tokenIsCurrency0 ? amount1 : amount0;
    const tokenAmt = tokenDelta < 0n ? -tokenDelta : tokenDelta;
    const stockAmt = stockDelta < 0n ? -stockDelta : stockDelta;
    const side = tokenDelta < 0n ? "buy" : "sell"; // token leaving the pool = buy

    const tokenWhole = Number(tokenAmt) / 1e18;
    const stockWhole = toWhole(stockAmt, stockDecimals);
    const priceStock = tokenWhole > 0 ? stockWhole / tokenWhole : 0;
    const sUsd = stockUsdFloat(await usdForTrade(context, p.stock, ts));
    const priceUsd = sUsd === null ? null : priceStock * sUsd;
    const volUsd = sUsd === null ? 0 : stockWhole * sUsd;

    context.Trade.set({
      id: evId(event),
      token: p.token,
      source: "pool",
      side,
      trader: lc(event.params.sender),
      stockAmount: stockAmt,
      tokenAmount: tokenAmt,
      fee: 0n,
      tax: 0n,
      priceStock,
      priceUsd: priceUsd ?? undefined,
      vS: undefined,
      vT: undefined,
      txHash: event.transaction.hash,
      logIndex: event.logIndex,
      ts,
      block: Number(event.block.number),
    });

    if (tok) {
      context.Token.set({
        ...tok,
        lastPriceStock: priceStock,
        lastPriceUsd: priceUsd ?? tok.lastPriceUsd,
        volumeStock: tok.volumeStock + stockWhole,
        volumeUsd: tok.volumeUsd + volUsd,
        tradeCount: tok.tradeCount + 1,
        lastTradeAt: ts,
      });
    }
    await updateCandles(context, p.token, ts, priceStock, priceUsd, stockWhole, volUsd);
    await bumpGlobal(context, { totalTrades: 1, totalVolumeUsd: volUsd });
  },
);

indexer.onEvent(
  {
    contract: "PoolManager",
    event: "ModifyLiquidity",
    where: ({ chain }: any) => ({ params: [{ id: poolIdFilter(chain.id) }] }),
  },
  async ({ event, context }) => {
    const id = lc(event.params.id);
    const p = await context.Pool.get(id);
    if (!p) return;
    context.PoolLiquidityEvent.set({
      id: evId(event),
      poolId: id,
      token: p.token,
      sender: lc(event.params.sender),
      tickLower: Number(event.params.tickLower),
      tickUpper: Number(event.params.tickUpper),
      liquidityDelta: event.params.liquidityDelta,
      txHash: event.transaction.hash,
      ts: Number(event.block.timestamp),
    });
  },
);

// Backstop: record a COUR pool at v4 init if Graduated hasn't created it yet.
indexer.onEvent(
  {
    contract: "PoolManager",
    event: "Initialize",
    where: ({ chain }: any) => ({ params: [{ id: poolIdFilter(chain.id) }] }),
  },
  async ({ event, context }) => {
    const id = lc(event.params.id);
    const c0 = lc(event.params.currency0);
    const c1 = lc(event.params.currency1);
    const [existing, t0, t1] = await Promise.all([
      context.Pool.get(id),
      context.Token.get(c0),
      context.Token.get(c1),
    ]);
    if (existing) return;
    const tokenAddr = t0 ? c0 : t1 ? c1 : null;
    if (!tokenAddr) return;
    context.Pool.set({ id, token: tokenAddr, stock: tokenAddr === c0 ? c1 : c0, tokenIsCurrency0: tokenAddr === c0 });
  },
);

// ------------------------------------------------------------------ admin events
function recordAdmin(event: any, context: any, type: string, data: Record<string, unknown>) {
  context.AdminEvent.set({
    id: evId(event),
    type,
    data: JSON.parse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v))),
    txHash: event.transaction.hash,
    ts: Number(event.block.timestamp),
    block: Number(event.block.number),
  });
}

indexer.onEvent({ contract: "COURFactory", event: "StockSet" }, async ({ event, context }) => {
  const a = event.params;
  context.Stock.set({ id: lc(a.stock), allowed: a.allowed, refPool: lc(a.refPool), refKind: Number(a.refKind) });
  recordAdmin(event, context, "StockSet", { stock: a.stock, allowed: a.allowed, refPool: a.refPool, refKind: a.refKind });
});
indexer.onEvent({ contract: "COURFactory", event: "LaunchParamsSet" }, async ({ event, context }) => {
  const a = event.params;
  recordAdmin(event, context, "LaunchParamsSet", {
    startMcUsd: a.startMcUsd,
    gradMcUsd: a.gradMcUsd,
    minRefLiqUsd: a.minRefLiqUsd,
    launchFee: a.launchFee,
  });
});
indexer.onEvent({ contract: "COURFactory", event: "LaunchesPausedSet" }, async ({ event, context }) =>
  recordAdmin(event, context, "LaunchesPausedSet", { paused: event.params.paused }),
);
indexer.onEvent({ contract: "COURFactory", event: "LaunchAllowlistSet" }, async ({ event, context }) =>
  recordAdmin(event, context, "LaunchAllowlistSet", { account: event.params.account, allowed: event.params.allowed }),
);
indexer.onEvent({ contract: "COURFactory", event: "LaunchAllowlistEnabledSet" }, async ({ event, context }) =>
  recordAdmin(event, context, "LaunchAllowlistEnabledSet", { enabled: event.params.enabled }),
);
indexer.onEvent({ contract: "COURFeeVault", event: "TreasurySet" }, async ({ event, context }) =>
  recordAdmin(event, context, "TreasurySet", { treasury: event.params.treasury }),
);
indexer.onEvent({ contract: "COURRouter", event: "EthInPathSet" }, async ({ event, context }) =>
  recordAdmin(event, context, "EthInPathSet", { stock: event.params.stock, path: event.params.path }),
);

// Keep chainCfg referenced so a bad chain id fails loudly at load.
void chainCfg;
