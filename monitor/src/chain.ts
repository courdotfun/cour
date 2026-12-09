import { createPublicClient, defineChain, fallback, http, type PublicClient } from 'viem';
import { assertRpc, config } from './config.js';

export const courChain = defineChain({
  id: config.deployment.chainId,
  name: config.deployment.network,
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [assertRpc()] } },
});

let client: PublicClient | undefined;

export function publicClient(): PublicClient {
  if (!client) {
    const url = assertRpc();
    // Primary (MONITOR_RPC_URL, e.g. Alchemy) with the public RH RPC as a fallback so
    // the monitor never crashes if one provider is down or rate-limited. viem's
    // fallback rotates on error and gives automatic retry/backoff.
    const transports = [http(url, { batch: true, timeout: 20_000, retryCount: 3 })];
    if (config.fallbackRpcUrl && config.fallbackRpcUrl !== url) {
      transports.push(http(config.fallbackRpcUrl, { batch: true, timeout: 20_000, retryCount: 3 }));
    }
    client = createPublicClient({
      chain: courChain,
      transport: fallback(transports, { rank: false }),
      pollingInterval: config.pollIntervalMs,
    });
  }
  return client;
}
