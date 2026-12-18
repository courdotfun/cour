// LOCAL ANVIL FORK ONLY — skipped unless FORK_RPC=http://127.0.0.1:<port> (anvil --fork-url <elysium> --chain-id 99901).
// Sends the app's OWN Universal Router calldata (lib/features/permit2.ts encodeSingleSwap) for a buy and a sell of a
// launched COUR token through the official Universal Router + Permit2, with the app's gas buffer, and checks:
//   • the buy delivers exactly what the official V4Quoter quoted (same block state)
//   • the hook's Trade event fee equals the app's buyCharges() for that buy
//   • a sell below the quoted minimum reverts (amountOutMinimum protects the user)
import { describe, expect, it } from "vitest";
import { createPublicClient, createTestClient, createWalletClient, http, parseAbi, parseAbiItem, parseEther, type Hex } from "viem";
import deployment from "../lib/chain/deployment-99901.json";
import hookAbi from "../lib/chain/abi/COURHook.json";
import { encodeSingleSwap } from "../lib/features/permit2";
import { buyCharges } from "../lib/features/quote";

const RPC = process.env.FORK_RPC ?? "";
const on = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(RPC);
const TOKEN = (process.env.FORK_TOKEN ?? "0x46eee12d9a6054a39bc8d32eb17ec1d8d2ca3912") as Hex;
const ME = "0x000000000000000000000000000000000000bEEF" as Hex;
const d = deployment as Record<string, any>;

describe.skipIf(!on)("app trading calldata on an Elysium fork", () => {
  // clients are created lazily: vitest runs this describe body even when the suite is skipped
  const clients = () => ({
    pub: createPublicClient({ transport: http(RPC) }),
    test: createTestClient({ mode: "anvil", transport: http(RPC) }),
    w: createWalletClient({ account: ME, transport: http(RPC) }),
  });
  let pub: ReturnType<typeof clients>["pub"], test: ReturnType<typeof clients>["test"], w: ReturnType<typeof clients>["w"];
  const erc20 = parseAbi(["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)", "function deposit() payable"]);
  const p2 = parseAbi(["function approve(address token, address spender, uint160 amount, uint48 expiration)"]);
  const quoter = parseAbi(["function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns (uint256 amountOut,uint256 gasEstimate)"]);
  const tradeEv = parseAbiItem("event Trade(address indexed token, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint160 sqrtPriceX96)");

  async function tx(to: Hex, data: Hex, value = 0n) {
    const est = await pub.estimateGas({ account: ME, to, data, value });
    const hash = await w.sendTransaction({ chain: null, to, data, value, gas: (est * 3n) / 2n }); // app's buffer
    return pub.waitForTransactionReceipt({ hash });
  }
  async function call(to: Hex, abi: any, functionName: string, args: any[], value = 0n) {
    const hash = await w.writeContract({ chain: null, address: to, abi, functionName, args, value });
    return pub.waitForTransactionReceipt({ hash });
  }

  it("buy = V4Quoter quote, fee = buyCharges, sell protected by amountOutMinimum", async () => {
    ({ pub, test, w } = clients());
    const key: any = await pub.readContract({ address: d.hook, abi: hookAbi as any, functionName: "poolKeyOf", args: [TOKEN] });
    const s: any = await pub.readContract({ address: d.hook, abi: hookAbi as any, functionName: "poolState", args: [TOKEN] });
    const poolKey = { currency0: key.currency0, currency1: key.currency1, fee: Number(key.fee), tickSpacing: Number(key.tickSpacing), hooks: key.hooks };
    const quote = (s.tokenIsZero ? key.currency1 : key.currency0) as Hex;

    await test.setBalance({ address: ME, value: parseEther("1000") });
    await test.impersonateAccount({ address: ME });
    await call(quote, erc20, "deposit", [], parseEther("100"));
    for (const t of [quote, TOKEN]) {
      await call(t, erc20, "approve", [d.permit2, 2n ** 256n - 1n]);
      await call(d.permit2, p2, "approve", [t, d.universalRouter, 2n ** 160n - 1n, 2n ** 48n - 1n]);
    }
    await test.increaseTime({ seconds: 30 });
    await test.mine({ blocks: 1 });

    // ---- buy 2 WHYPE
    const amountIn = parseEther("2");
    const buyZfo = !s.tokenIsZero;
    const { result } = await pub.simulateContract({ address: d.v4Quoter, abi: quoter, functionName: "quoteExactInputSingle", args: [{ poolKey, zeroForOne: buyZfo, exactAmount: amountIn, hookData: "0x" }] });
    const quoted = result[0];
    const before = (await pub.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [ME] })) as bigint;
    const rBuy = await tx(d.universalRouter, encodeSingleSwap({ key: poolKey, zeroForOne: buyZfo, amountIn, minOut: (quoted * 99n) / 100n, deadline: 2n ** 40n }));
    expect(rBuy.status).toBe("success");
    const got = ((await pub.readContract({ address: TOKEN, abi: erc20, functionName: "balanceOf", args: [ME] })) as bigint) - before;
    expect(got).toBe(quoted);
    const [ev] = await pub.getLogs({ address: d.hook, event: tradeEv, fromBlock: rBuy.blockNumber, toBlock: rBuy.blockNumber });
    const block = await pub.getBlock({ blockNumber: rBuy.blockNumber });
    expect(ev.args.fee).toBe(buyCharges({ feeBps: Number(s.feeBps), launchedAt: Number(s.launchedAt) }, amountIn, Number(block.timestamp)).fee);
    expect(ev.args.tax).toBe(0n);

    // ---- sell half with an impossible minimum → reverts; with the quoted minimum → succeeds
    const sellZfo = s.tokenIsZero;
    const half = got / 2n;
    const q2 = (await pub.simulateContract({ address: d.v4Quoter, abi: quoter, functionName: "quoteExactInputSingle", args: [{ poolKey, zeroForOne: sellZfo, exactAmount: half, hookData: "0x" }] })).result[0];
    await expect(
      pub.call({ account: ME, to: d.universalRouter, data: encodeSingleSwap({ key: poolKey, zeroForOne: sellZfo, amountIn: half, minOut: q2 + 1n, deadline: 2n ** 40n }) }),
    ).rejects.toThrow();
    const rSell = await tx(d.universalRouter, encodeSingleSwap({ key: poolKey, zeroForOne: sellZfo, amountIn: half, minOut: q2, deadline: 2n ** 40n }));
    expect(rSell.status).toBe("success");
  }, 120_000);
});
