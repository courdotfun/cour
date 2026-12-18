// LOCAL ANVIL FORK ONLY — skipped unless FORK_RPC=http://127.0.0.1:<port>.
// Launches one token per fee mode with the app's OWN CreateParams builder (lib/features/launch.ts buildCreateTuple —
// what the create forms send) and checks the mode the contracts recorded: FeeVault.tokenData(token).mode and the
// Factory's TokenLaunched.creatorMode. Launches are opened by impersonating the owner ON THE FORK only.
import { describe, expect, it } from "vitest";
import { createPublicClient, createTestClient, createWalletClient, decodeEventLog, http, parseAbi, parseEther, type Hex } from "viem";
import deployment from "../lib/chain/deployment-99901.json";
import factoryAbi from "../lib/chain/abi/COURFactory.json";
import feeVaultAbi from "../lib/chain/abi/COURFeeVault.json";
import { buildCreateTuple, CREATOR_MODE } from "../lib/features/launch";

const RPC = process.env.FORK_RPC ?? "";
const on = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(RPC);
const d = deployment as Record<string, any>;
const ME = "0x000000000000000000000000000000000000c0DE" as Hex;

describe.skipIf(!on)("fee mode reaches the contracts (fork)", () => {
  it("each of the 4 modes is recorded as chosen", async () => {
    const pc = createPublicClient({ transport: http(RPC, { timeout: 120_000 }) });
    const tc = createTestClient({ mode: "anvil", transport: http(RPC, { timeout: 120_000 }) });
    const w = createWalletClient({ account: ME, transport: http(RPC, { timeout: 120_000 }) });
    const owner = (await pc.readContract({ address: d.factory, abi: factoryAbi as any, functionName: "owner" })) as Hex;
    if (await pc.readContract({ address: d.factory, abi: factoryAbi as any, functionName: "launchesPaused" })) {
      await tc.impersonateAccount({ address: owner });
      await tc.setBalance({ address: owner, value: parseEther("1") });
      const wo = createWalletClient({ account: owner, transport: http(RPC, { timeout: 120_000 }) });
      await pc.waitForTransactionReceipt({ hash: await wo.writeContract({ chain: null, address: d.factory, abi: factoryAbi as any, functionName: "setLaunchesPaused", args: [false] }) });
    }
    await tc.setBalance({ address: ME, value: parseEther("100") });
    await tc.impersonateAccount({ address: ME });
    const erc = parseAbi(["function deposit() payable", "function approve(address,uint256) returns (bool)"]);
    await pc.waitForTransactionReceipt({ hash: await w.writeContract({ chain: null, address: d.whype, abi: erc, functionName: "deposit", value: parseEther("1") }) });
    await pc.waitForTransactionReceipt({ hash: await w.writeContract({ chain: null, address: d.whype, abi: erc, functionName: "approve", args: [d.factory, 2n ** 256n - 1n] }) });
    const fee = (await pc.readContract({ address: d.factory, abi: factoryAbi as any, functionName: "launchFee" })) as bigint;

    for (const [name, mode] of Object.entries(CREATOR_MODE)) {
      const tuple = buildCreateTuple({
        name: `Mode ${name}`, symbol: `M${mode}`, metadataURI: "", quote: d.whype, creatorFeeBps: 300, creatorMode: mode,
        feeRecipient: ME, initialBuyQuote: 0n, minInitialTokens: 0n, startMcQuote: 0n,
        salt: ("0x" + (Date.now() * 10 + mode).toString(16).padStart(64, "0")) as Hex,
      });
      const hash = await w.writeContract({ chain: null, address: d.factory, abi: factoryAbi as any, functionName: "createToken", args: [tuple], value: fee });
      const r = await pc.waitForTransactionReceipt({ hash });
      expect(r.status).toBe("success");
      const log = r.logs.find((l) => l.address.toLowerCase() === d.factory.toLowerCase());
      const ev = decodeEventLog({ abi: factoryAbi as any, data: log!.data, topics: log!.topics as any, eventName: "TokenLaunched" }) as any;
      const token = ev.args.token as Hex;
      const td = (await pc.readContract({ address: d.feeVault, abi: feeVaultAbi as any, functionName: "tokenData", args: [token] })) as any;
      expect(Number(ev.args.creatorMode), `${name}: TokenLaunched.creatorMode`).toBe(mode);
      expect(Number(td.mode), `${name}: FeeVault.tokenData.mode`).toBe(mode);
      expect(Number(ev.args.creatorFeeBps)).toBe(300);
    }
  }, 180_000);
});

describe("CreateParams builder (no fork needed)", () => {
  it("refuses a missing / invalid mode (no silent default)", () => {
    const base = { name: "x", symbol: "x", metadataURI: "", quote: d.whype, creatorFeeBps: 300, feeRecipient: ME, initialBuyQuote: 0n, minInitialTokens: 0n, startMcQuote: 0n, salt: ("0x" + "1".padStart(64, "0")) as Hex };
    expect(() => buildCreateTuple({ ...base, creatorMode: null as unknown as number })).toThrow(/fee mode/);
    expect(() => buildCreateTuple({ ...base, creatorMode: 4 })).toThrow(/fee mode/);
  });
});
