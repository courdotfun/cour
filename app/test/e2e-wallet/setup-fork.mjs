// Prepare an anvil fork of Robinhood Chain (4663) for the wallet E2E.
//
//   anvil --fork-url $RH_RPC --chain-id 4663 --port 8545
//   FORK_RPC=http://127.0.0.1:8545 node test/e2e-wallet/setup-fork.mjs
//
// FORK-ONLY state changes (never touches mainnet):
//  1. impersonates the factory owner (the Safe) ON THE FORK to allowlist the test account for
//     launches — this is anvil local state, NOT a Safe transaction.
//  2. buys NVDA for the test account through the real v3 path the router uses (ethInPath).
// The test account is anvil's well-known dev key #0 (public, local use only).
import { createPublicClient, createTestClient, createWalletClient, http, parseEther, parseAbi, formatUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import deployment from "../../lib/chain/deployment.json" with { type: "json" };

import { TEST_KEY } from "./testKey.mjs";
const RPC = process.env.FORK_RPC ?? "http://127.0.0.1:8545";
const chain = { id: 4663, name: "rh-fork", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } };
const pc = createPublicClient({ chain, transport: http(RPC) });
const tc = createTestClient({ chain, mode: "anvil", transport: http(RPC) });
const me = privateKeyToAccount(TEST_KEY);
const wc = createWalletClient({ chain, account: me, transport: http(RPC) });

const factoryAbi = parseAbi([
  "function owner() view returns (address)",
  "function setLaunchAllowlist(address account, bool allowed)",
  "function launchAllowlist(address) view returns (bool)",
]);
const routerAbi = parseAbi(["function ethInPath(address) view returns (bytes)", "function v3Router() view returns (address)"]);
const v3Abi = parseAbi(["function exactInput((bytes path, address recipient, uint256 amountIn, uint256 amountOutMinimum) params) payable returns (uint256)"]);
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);

const id = await pc.getChainId();
if (id !== 4663) throw new Error(`expected fork chainId 4663, got ${id}`);
const code = await pc.getBytecode({ address: deployment.factory });
if (!code) throw new Error("factory has no code — is this really a 4663 fork?");

// 1) allowlist (fork-only impersonation of the owner)
const owner = await pc.readContract({ address: deployment.factory, abi: factoryAbi, functionName: "owner" });
if (!(await pc.readContract({ address: deployment.factory, abi: factoryAbi, functionName: "launchAllowlist", args: [me.address] }))) {
  await tc.impersonateAccount({ address: owner });
  await tc.setBalance({ address: owner, value: parseEther("1") });
  const ow = createWalletClient({ chain, account: owner, transport: http(RPC) });
  const h = await ow.writeContract({ address: deployment.factory, abi: factoryAbi, functionName: "setLaunchAllowlist", args: [me.address, true] });
  await pc.waitForTransactionReceipt({ hash: h });
  await tc.stopImpersonatingAccount({ address: owner });
}
console.log("allowlisted (fork):", await pc.readContract({ address: deployment.factory, abi: factoryAbi, functionName: "launchAllowlist", args: [me.address] }));

// 2) ETH + NVDA for the test account
await tc.setBalance({ address: me.address, value: parseEther("1000") });
const nvBefore = await pc.readContract({ address: deployment.nvda, abi: erc20, functionName: "balanceOf", args: [me.address] });
if (nvBefore < parseEther("5")) {
  const [path, v3] = await Promise.all([
    pc.readContract({ address: deployment.router, abi: routerAbi, functionName: "ethInPath", args: [deployment.nvda] }),
    pc.readContract({ address: deployment.router, abi: routerAbi, functionName: "v3Router" }),
  ]);
  const h = await wc.writeContract({ address: v3, abi: v3Abi, functionName: "exactInput", args: [{ path, recipient: me.address, amountIn: parseEther("0.5"), amountOutMinimum: 0n }], value: parseEther("0.5") });
  const r = await pc.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error("NVDA funding swap reverted");
}
const nv = await pc.readContract({ address: deployment.nvda, abi: erc20, functionName: "balanceOf", args: [me.address] });
console.log("test account", me.address, "ETH", formatUnits(await pc.getBalance({ address: me.address }), 18), "NVDA", formatUnits(nv, 18));

// 3) warm the fork's state cache for every slot the E2E touches later. The upstream RPC is not an
//    archive node (Robinhood Chain ~10 blocks/s → the fork block becomes "historical" within
//    seconds), so a slot first read minutes later fails with "historical state … not available".
const allowAbi = [{ type: "function", name: "allowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] }];
const spenders = [deployment.factory, deployment.router, deployment.feeVault, "0xCaf681a66D020601342297493863E78C959E5cb2"];
await Promise.all(
  [deployment.nvda, deployment.usdg, deployment.weth].flatMap((t) =>
    spenders.map((s) => pc.readContract({ address: t, abi: allowAbi, functionName: "allowance", args: [me.address, s] }).catch(() => null)),
  ),
);
console.log("fork cache warmed (allowances)");
