import { parseAbi } from "viem";

// Human-readable ABIs of the verified Elysium contracts (only what the SDK uses).
export const factoryAbi = parseAbi([
  "function curveOf(address token) view returns (address)",
  "function isCOURToken(address token) view returns (bool)",
  "function poolIdOf(address token) view returns (bytes32)",
  "function hook() view returns (address)",
  "function tokenConfig(address token) view returns ((address token,address stock,address creator,uint16 creatorFeeBps,uint8 mode,uint8 stockDecimals,uint64 launchedAt,uint256 vS0,uint256 vT0,uint256 k,uint256 vTStop))",
]);

export const curveAbi = parseAbi([
  "function graduated() view returns (bool)",
  "function progressBps() view returns (uint256)",
  "function vS() view returns (uint256)",
  "function vT() view returns (uint256)",
  "function quoteBuy(uint256 stockIn) view returns (uint256 tokensOut, uint256 fee, uint256 tax)",
  "function quoteSell(uint256 tokensIn) view returns (uint256 stockOut, uint256 fee)",
  "function quoteStockForTokens(uint256 tokensWanted) view returns (uint256 stockIn)",
  "function buy(uint256 stockIn, uint256 minTokensOut, address to, uint256 deadline) returns (uint256 tokensOut, uint256 stockUsed)",
  "function sell(uint256 tokensIn, uint256 minStockOut, address to, uint256 deadline) returns (uint256 stockOut)",
]);

export const routerAbi = parseAbi([
  "function quoteBuy(address token, uint256 stockIn) view returns (uint256 tokensOut)",
  "function quoteSell(address token, uint256 tokensIn) view returns (uint256 stockOut)",
  "function buy(address token, uint256 stockIn, uint256 minOut, uint256 deadline) returns (uint256 tokensOut)",
  "function sell(address token, uint256 tokensIn, uint256 minOut, uint256 deadline) returns (uint256 stockOut)",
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
]);

export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
]);

export const universalRouterAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);

export const permit2Abi = parseAbi([
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
]);

/** Events (topic0 verified against Elysium logs, see README). */
export const eventsAbi = parseAbi([
  "event TokenLaunched(address indexed token, address indexed curve, address indexed creator, address stock, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint256 startPriceX, string metadataURI)",
  "event CurveTrade(address indexed token, address indexed trader, bool isBuy, uint256 stockAmount, uint256 tokenAmount, uint256 fee, uint256 tax, uint256 vS, uint256 vT)",
  "event Graduated(address indexed token, bytes32 indexed poolId, uint256 tokenLiquidity, uint256 stockLiquidity, uint256 positionId)",
  "event FeeTaken(address indexed token, address indexed payer, uint256 stockFee, uint256 toCreatorSide, uint256 toPlatform)",
]);
