// Build the Safe EIP-712 SafeTx typed-data JSON for:
//   COURFactory.setLaunchAllowlistEnabled(false)   (opens public launches)
// on the 2-of-3 Safe 0xDca6…7fA2 (chain 4663). Single CALL (operation 0).
//
// This DOES NOT execute or sign anything — it only writes the typed-data file the
// user loads into script/safe/signer.html to sign with MetaMask (2-of-3).
//
// It reads the Safe's CURRENT on-chain nonce so the file is ready to sign. If the RPC
// is unreachable it writes the file with nonce "PLACEHOLDER_SET_CURRENT_SAFE_NONCE" and
// a non-zero exit, so a stale nonce can never be signed by accident.
//
// Usage: node script/safe/make-open-allowlist.mjs
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire("C:/Users/Lenovo/cour/app/package.json");
const { encodeFunctionData, hashTypedData, createPublicClient, http, getAddress } = require("viem");

const CHAIN_ID = 4663;
const RPC = process.env.RH_RPC_URL || "https://rpc.mainnet.chain.robinhood.com";
const SAFE = getAddress("0xDca6d36E44E848a7C4088Fb5d12FfDEd22EA7fA2");
const FACTORY = getAddress("0x771a90Ff8E9Be8dC9091494D9466C35D162c0f4C");
const ZERO = "0x0000000000000000000000000000000000000000";
const OUT = "C:/Users/Lenovo/cour/script/safe/openAllowlist.safe-tx.json";

const factoryAbi = [
  { type: "function", name: "setLaunchAllowlistEnabled", stateMutability: "nonpayable", inputs: [{ name: "enabled", type: "bool" }], outputs: [] },
  { type: "function", name: "launchAllowlistEnabled", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] },
];
const safeAbi = [
  { type: "function", name: "nonce", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "getThreshold", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
];

const data = encodeFunctionData({ abi: factoryAbi, functionName: "setLaunchAllowlistEnabled", args: [false] });

const types = {
  EIP712Domain: [
    { name: "chainId", type: "uint256" },
    { name: "verifyingContract", type: "address" },
  ],
  SafeTx: [
    { name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" },
    { name: "operation", type: "uint8" }, { name: "safeTxGas", type: "uint256" }, { name: "baseGas", type: "uint256" },
    { name: "gasPrice", type: "uint256" }, { name: "gasToken", type: "address" }, { name: "refundReceiver", type: "address" },
    { name: "nonce", type: "uint256" },
  ],
};

(async () => {
  let nonce = null, threshold = null, currentEnabled = null, rpcOk = false;
  try {
    const client = createPublicClient({ transport: http(RPC) });
    [nonce, threshold, currentEnabled] = await Promise.all([
      client.readContract({ address: SAFE, abi: safeAbi, functionName: "nonce" }),
      client.readContract({ address: SAFE, abi: safeAbi, functionName: "getThreshold" }),
      client.readContract({ address: FACTORY, abi: factoryAbi, functionName: "launchAllowlistEnabled" }),
    ]);
    rpcOk = true;
  } catch (e) {
    console.error("WARN: RPC unreachable (" + (e.shortMessage || e.message) + ") — writing file with PLACEHOLDER nonce.");
  }

  const message = {
    to: FACTORY, value: "0", data, operation: 0,
    safeTxGas: "0", baseGas: "0", gasPrice: "0", gasToken: ZERO, refundReceiver: ZERO,
    nonce: rpcOk ? String(nonce) : "PLACEHOLDER_SET_CURRENT_SAFE_NONCE",
  };
  const typed = { types, primaryType: "SafeTx", domain: { chainId: CHAIN_ID, verifyingContract: SAFE }, message };

  let safeTxHash = null;
  if (rpcOk) {
    safeTxHash = hashTypedData({ domain: typed.domain, types: { SafeTx: types.SafeTx }, primaryType: "SafeTx", message: {
      to: message.to, value: 0n, data: message.data, operation: 0, safeTxGas: 0n, baseGas: 0n, gasPrice: 0n,
      gasToken: ZERO, refundReceiver: ZERO, nonce: nonce,
    } });
  }

  writeFileSync(OUT, JSON.stringify(typed, null, 2));
  console.error("wrote " + OUT);
  console.error(JSON.stringify({
    action: "COURFactory.setLaunchAllowlistEnabled(false)",
    to: FACTORY, selector: data.slice(0, 10), data,
    safe: SAFE, chainId: CHAIN_ID,
    nonce: rpcOk ? String(nonce) : "(unknown — RPC down)",
    threshold: rpcOk ? String(threshold) : "(unknown)",
    currentAllowlistEnabled: rpcOk ? currentEnabled : "(unknown)",
    safeTxHash: safeTxHash || "(compute after setting the real nonce)",
  }, null, 2));
  if (!rpcOk) process.exit(3);
})();
