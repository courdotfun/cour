import { parseAbi } from "viem";

// Human-readable ABIs of the verified COUR contracts on Elysium (only what the SDK uses).
export const factoryAbi = parseAbi([
  "function isCOURToken(address token) view returns (bool)",
  "function poolIdOf(address token) view returns (bytes32)",
  "function hook() view returns (address)",
  "function launchesPaused() view returns (bool)",
]);

export const hookAbi = parseAbi([
  "function poolKeyOf(address token) view returns ((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks))",
  "function poolState(address token) view returns ((address token,bool tokenIsZero,uint8 phase,uint16 feeBps,uint64 launchedAt,int24 tickLower,int24 tickUpper,uint160 sqrtStart,uint160 sqrtGrad,uint128 liquidity,uint256 curveTokens,uint256 reserve,uint256 raise,uint128 lpLiquidity))",
  "function graduated(address token) view returns (bool)",
  "function progressBps(address token) view returns (uint256)",
  "function quoteToGraduate(address token) view returns (uint256)",
]);

export const feeVaultAbi = parseAbi([
  "function tokenData(address token) view returns ((address quote,address creator,address feeRecipient,address pendingRecipient,uint8 mode,bool registered,uint256 creatorOwed,uint256 buybackOwed,uint256 accPerShare,uint256 eligibleSupply,uint256 minBuyback,uint256 queued,uint64 queuedBlock))",
  "function pendingHolder(address token, address holder) view returns (uint256)",
  "function claim(address token) returns (uint256)",
  "function claimHolder(address token) returns (uint256)",
]);

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export const courTokenAbi = parseAbi(["function metadataURI() view returns (string)", "function creator() view returns (address)"]);

export const wethAbi = parseAbi(["function deposit() payable", "function withdraw(uint256)"]);

export const v4QuoterAbi = parseAbi([
  "function quoteExactInput((address exactCurrency,(address intermediateCurrency,uint24 fee,int24 tickSpacing,address hooks,bytes hookData)[] path,uint128 exactAmount) params) returns (uint256 amountOut, uint256 gasEstimate)",
  "function quoteExactInputSingle(((address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks) poolKey,bool zeroForOne,uint128 exactAmount,bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)",
]);

export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
]);

export const universalRouterAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

/** Events (topic0 checked against the Elysium logs, see README). */
export const eventsAbi = parseAbi([
  "event TokenLaunched(address indexed token, bytes32 indexed poolId, address indexed creator, address quote, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint160 startSqrtPriceX96, uint256 startMcQuote, uint256 graduationRaise, bool usdPriced, string metadataURI)",
  "event Trade(address indexed token, address indexed sender, bool isBuy, uint256 quoteAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint160 sqrtPriceX96)",
  "event Graduated(address indexed token, bytes32 indexed poolId, uint256 tokenLiquidity, uint256 quoteLiquidity, uint128 liquidity)",
  "event FeeTaken(address indexed token, uint256 amount, uint256 toCreatorSide, uint256 toPlatform)",
]);
