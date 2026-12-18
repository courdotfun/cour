// The exact official $COUR launch parameters (owner, 19 Dec 2026). Single source for the fork dry run
// (test/official-cour.fork.ts) and the calldata hard-coded in script/owner/admin.html (test/official-cour.calldata.ts).
import { encodeFunctionData, keccak256, parseAbi, toHex, type Address } from "viem";

export const OWNER = "0xBfD4F1E813A0287918517e2f8F2B57884bD7c488" as Address; // Factory owner = treasury = fee recipient
export const KNTQ = "0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0" as Address;
export const PROBE = 10n ** 18n / 100n; // 0.01 KNTQ: what the Factory pulls (and returns) without an initial buy
export const COUR_PARAMS = {
  name: "COUR",
  symbol: "COUR",
  metadataURI: "ipfs://QmNyxtRoVPWyx7zEXTjz9vf95s7iPdF5CHh6xLTUvrjHPD",
  quote: KNTQ,
  creatorFeeBps: 300,
  creatorMode: 0, // CREATOR
  feeRecipient: OWNER,
  initialBuyQuote: 0n,
  minInitialTokens: 0n,
  startMcQuote: 0n, // KNTQ is USD-priced: the contract sets the $4,000 start
  salt: keccak256(toHex("COUR official token")),
} as const;
export const createAbi = parseAbi([
  "function createToken((string name,string symbol,string metadataURI,address quote,uint16 creatorFeeBps,uint8 creatorMode,address feeRecipient,uint256 initialBuyQuote,uint256 minInitialTokens,uint256 startMcQuote,bytes32 salt) p) payable returns (address token, bytes32 poolId)",
]);
export const CREATE_CALLDATA = encodeFunctionData({ abi: createAbi, functionName: "createToken", args: [COUR_PARAMS] });
export const APPROVE_CALLDATA = encodeFunctionData({ abi: parseAbi(["function approve(address,uint256) returns (bool)"]), functionName: "approve", args: ["0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD", PROBE] });
