// On-chain trade quotes for the order panel. Every number comes from a contract call —
// nothing is estimated or hardcoded.
//
// Routes (same as COURRouter executes them):
//   • curve (pre-graduation)  → COURCurve.quoteBuy / quoteSell (the call COURRouter.quoteBuy/
//     quoteSell forwards to; the curve also returns the fee + anti-snipe tax breakdown).
//   • pool (post-graduation)  → Uniswap v4 Quoter.quoteExactInputSingle on the COUR pool
//     (PoolKey: sorted currencies, fee 0, tickSpacing 60, hooks = COURHook). The hook's creator
//     fee is inside the quoted output; we show it as feeBps of the pair-asset leg.
//   • ETH in (buyWithETH)     → Uniswap v3 QuoterV2.quoteExactInput(router.ethInPath(stock))
//     for ETH→pair asset, then the curve/pool quote above.
// Price impact = how much worse the quoted rate is than a tiny (1/1000) quote on the same route.
import { publicClientFor } from "../chain/client";
import { curveAbi, factoryAbi, routerAbi } from "../chain/abi";
import { requireActiveChain, type Hex } from "../chains/registry";
import { userError } from "../ui/errors";

const POOL_FEE = 0;
const POOL_TICK_SPACING = 60;
const ZERO: Hex = "0x0000000000000000000000000000000000000000";

const v4QuoterAbi = [
  {
    type: "function",
    name: "quoteExactInputSingle",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          {
            name: "poolKey",
            type: "tuple",
            components: [
              { name: "currency0", type: "address" },
              { name: "currency1", type: "address" },
              { name: "fee", type: "uint24" },
              { name: "tickSpacing", type: "int24" },
              { name: "hooks", type: "address" },
            ],
          },
          { name: "zeroForOne", type: "bool" },
          { name: "exactAmount", type: "uint128" },
          { name: "hookData", type: "bytes" },
        ],
      },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

export const v3QuoterAbi = [
  {
    type: "function",
    name: "quoteExactInput",
    stateMutability: "nonpayable",
    inputs: [
      { name: "path", type: "bytes" },
      { name: "amountIn", type: "uint256" },
    ],
    outputs: [
      { name: "amountOut", type: "uint256" },
      { name: "sqrtPriceX96AfterList", type: "uint160[]" },
      { name: "initializedTicksCrossedList", type: "uint32[]" },
      { name: "gasEstimate", type: "uint256" },
    ],
  },
] as const;

export interface TokenMarket {
  chainId: number;
  token: Hex;
  curve: Hex;
  stock: Hex; // pair asset
  stockDecimals: number;
  feeBps: number; // creator fee (curve + pool hook)
  mode: number;
  creator: Hex;
  graduated: boolean;
  launchedAt: number;
}

/** Live market parameters of a COUR token (factory + curve, never the indexer). */
// curve address + config never change after launch: read once per token; "graduated" is re-read
// at most every 15 s (a quote then costs one RPC round instead of two or three)
const MKT = new Map<string, { curve: Hex; cfg: any; grad: boolean; gradAt: number }>();
export async function loadMarket(chainId: number, token: Hex): Promise<TokenMarket> {
  const { contracts } = requireActiveChain(chainId);
  const pc = publicClientFor(chainId);
  const key = `${chainId}:${token.toLowerCase()}`;
  let m = MKT.get(key);
  if (!m) {
    const curve = (await pc.readContract({ address: contracts.factory, abi: factoryAbi, functionName: "curveOf", args: [token] })) as Hex;
    if (!curve || curve === ZERO) throw new Error("Not a COUR token on this network");
    const [cfg, graduated] = await Promise.all([
      pc.readContract({ address: curve, abi: curveAbi, functionName: "config" }) as Promise<any>,
      pc.readContract({ address: curve, abi: curveAbi, functionName: "graduated" }) as Promise<boolean>,
    ]);
    m = { curve, cfg, grad: graduated, gradAt: Date.now() };
    MKT.set(key, m);
  } else if (!m.grad && Date.now() - m.gradAt > 15_000) {
    m.grad = (await pc.readContract({ address: m.curve, abi: curveAbi, functionName: "graduated" })) as boolean;
    m.gradAt = Date.now();
  }
  const cfg = m.cfg;
  return {
    chainId,
    token,
    curve: m.curve,
    stock: cfg.stock,
    stockDecimals: Number(cfg.stockDecimals),
    feeBps: Number(cfg.creatorFeeBps),
    mode: Number(cfg.mode),
    creator: cfg.creator,
    graduated: m.grad,
    launchedAt: Number(cfg.launchedAt),
  };
}

export type Side = "buy" | "sell";
export type Pay = "pair" | "native";

export interface TradeQuote {
  side: Side;
  pay: Pay;
  route: "curve" | "pool";
  amountIn: bigint;
  amountOut: bigint;
  minOut: bigint;
  slippageBps: number;
  /** pair-asset amount entering the curve/pool (buy) — for ETH routes, after the v3 leg */
  stockIn: bigint | null;
  /** creator fee charged, in pair-asset raw units */
  fee: bigint;
  feeBps: number;
  /** anti-snipe launch tax, pair-asset raw units (curve buys only; 0 otherwise) */
  tax: bigint;
  /** 0..10000; null when it can't be computed (tiny inputs) */
  priceImpactBps: number | null;
  /** human route, e.g. ["ETH","USDG","NVDA","$TICK"] with v3 fee tiers */
  path: string[];
  v3FeesBps: number[];
}

function poolKey(m: TokenMarket, hook: Hex) {
  const tokenIs0 = BigInt(m.token) < BigInt(m.stock);
  return {
    key: {
      currency0: tokenIs0 ? m.token : m.stock,
      currency1: tokenIs0 ? m.stock : m.token,
      fee: POOL_FEE,
      tickSpacing: POOL_TICK_SPACING,
      hooks: hook,
    },
    tokenIs0,
  };
}

async function poolOut(m: TokenMarket, side: Side, amountIn: bigint): Promise<bigint> {
  const c = requireActiveChain(m.chainId);
  if (!c.extra.v4Quoter) throw new Error("No v4 quoter on this network");
  const { key, tokenIs0 } = poolKey(m, c.contracts.hook);
  // buy: stock -> token. zeroForOne = input is currency0.
  const zeroForOne = side === "buy" ? !tokenIs0 : tokenIs0;
  const { result } = await publicClientFor(m.chainId).simulateContract({
    address: c.extra.v4Quoter,
    abi: v4QuoterAbi,
    functionName: "quoteExactInputSingle",
    args: [{ poolKey: key, zeroForOne, exactAmount: amountIn, hookData: "0x" }],
  });
  return (result as readonly [bigint, bigint])[0];
}

/** Curve or pool leg: pair asset ⇄ token. */
export async function legOut(m: TokenMarket, side: Side, amountIn: bigint): Promise<{ out: bigint; fee: bigint; tax: bigint }> {
  const pc = publicClientFor(m.chainId);
  if (!m.graduated) {
    if (side === "buy") {
      const [out, fee, tax] = (await pc.readContract({ address: m.curve, abi: curveAbi, functionName: "quoteBuy", args: [amountIn] })) as [bigint, bigint, bigint];
      return { out, fee, tax };
    }
    const [out, fee] = (await pc.readContract({ address: m.curve, abi: curveAbi, functionName: "quoteSell", args: [amountIn] })) as [bigint, bigint];
    return { out, fee, tax: 0n };
  }
  const out = await poolOut(m, side, amountIn);
  const bps = BigInt(m.feeBps);
  // Hook fee: buy → ceil(stockIn*bps/1e4) taken before the swap; sell → on the stock output.
  const fee = side === "buy" ? (amountIn * bps + 9999n) / 10000n : out > 0n ? (out * bps) / (10000n - bps) : 0n;
  return { out, fee, tax: 0n };
}

export function decodeV3Path(path: Hex): { tokens: Hex[]; fees: number[] } {
  const hex = path.slice(2);
  const tokens: Hex[] = [];
  const fees: number[] = [];
  let i = 0;
  tokens.push(("0x" + hex.slice(i, i + 40)) as Hex);
  i += 40;
  while (i < hex.length) {
    fees.push(parseInt(hex.slice(i, i + 6), 16));
    i += 6;
    tokens.push(("0x" + hex.slice(i, i + 40)) as Hex);
    i += 40;
  }
  return { tokens, fees };
}

export async function ethPath(m: TokenMarket): Promise<Hex> {
  const c = requireActiveChain(m.chainId);
  const p = (await publicClientFor(m.chainId).readContract({
    address: c.contracts.router,
    abi: routerAbi,
    functionName: "ethInPath",
    args: [m.stock],
  })) as Hex;
  if (!p || p === "0x") throw userError("Buying with ETH isn't available for this token — pay with the pair asset instead.");
  return p;
}

async function ethToStock(m: TokenMarket, path: Hex, ethIn: bigint): Promise<bigint> {
  const c = requireActiveChain(m.chainId);
  if (!c.extra.v3QuoterV2) throw new Error("No v3 quoter on this network");
  const { result } = await publicClientFor(m.chainId).simulateContract({
    address: c.extra.v3QuoterV2,
    abi: v3QuoterAbi,
    functionName: "quoteExactInput",
    args: [path, ethIn],
  });
  return (result as readonly [bigint, ...unknown[]])[0];
}

function symbolOf(chainId: number, addr: Hex): string {
  const c = requireActiveChain(chainId);
  const a = addr.toLowerCase();
  if (c.extra.weth?.toLowerCase() === a) return c.nativeCurrency.symbol;
  if (c.extra.usdg?.toLowerCase() === a) return "USDG";
  return c.pairAssets.find((p) => p.address.toLowerCase() === a)?.symbol ?? `${addr.slice(0, 6)}…`;
}

async function routeOut(m: TokenMarket, side: Side, pay: Pay, amountIn: bigint, path: Hex | null) {
  let stockIn: bigint | null = null;
  let legIn = amountIn;
  if (side === "buy" && pay === "native") {
    stockIn = await ethToStock(m, path!, amountIn);
    legIn = stockIn;
  } else if (side === "buy") {
    stockIn = amountIn;
  }
  const leg = await legOut(m, side, legIn);
  return { ...leg, stockIn };
}

export async function quoteTrade(opts: {
  market: TokenMarket;
  side: Side;
  pay: Pay;
  amountIn: bigint;
  slippageBps: number;
  tick: string;
}): Promise<TradeQuote> {
  const { market: m, side, amountIn, slippageBps } = opts;
  const pay: Pay = side === "sell" ? "pair" : opts.pay; // router.sell always pays out the pair asset
  if (amountIn <= 0n) throw userError("Enter an amount");
  const path = side === "buy" && pay === "native" ? await ethPath(m) : null;

  const small = amountIn / 1000n;
  const mainP = routeOut(m, side, pay, amountIn, path).catch((e) => {
    // Anti-snipe: the launch tax starts at 99% and decays to 0 over 5 s; in the launch second
    // tax + creator fee exceed 100% and the curve reverts. Say so instead of a raw revert.
    if (side === "buy" && !m.graduated && Math.floor(Date.now() / 1000) - m.launchedAt < 10) {
      throw userError("Launch protection is active for the first seconds after launch — try again in a moment.");
    }
    throw e;
  });
  const [main, ref] = await Promise.all([
    mainP,
    small > 0n ? routeOut(m, side, pay, small, path).catch(() => null) : Promise.resolve(null),
  ]);

  let priceImpactBps: number | null = null;
  if (ref && ref.out > 0n && main.out > 0n) {
    // rate = out/in ; impact = 1 - rate_main / rate_ref
    const rMain = (main.out * 10n ** 18n) / amountIn;
    const rRef = (ref.out * 10n ** 18n) / small;
    if (rRef > 0n) priceImpactBps = Math.max(0, Number(10000n - (rMain * 10000n) / rRef));
  }

  const pair = symbolOf(m.chainId, m.stock);
  let names: string[];
  let v3Fees: number[] = [];
  if (path) {
    const d = decodeV3Path(path);
    names = d.tokens.map((t) => symbolOf(m.chainId, t));
    v3Fees = d.fees;
    names.push(`$${opts.tick}`);
  } else {
    names = side === "buy" ? [pair, `$${opts.tick}`] : [`$${opts.tick}`, pair];
  }

  return {
    side,
    pay,
    route: m.graduated ? "pool" : "curve",
    amountIn,
    amountOut: main.out,
    minOut: (main.out * BigInt(10000 - slippageBps)) / 10000n,
    slippageBps,
    stockIn: main.stockIn,
    fee: main.fee,
    feeBps: m.feeBps,
    tax: main.tax,
    priceImpactBps,
    path: names,
    v3FeesBps: v3Fees.map((f) => f / 100), // uniswap fee units (1e-6) → bps
  };
}
