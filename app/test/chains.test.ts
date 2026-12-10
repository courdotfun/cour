import { describe, expect, it } from "vitest";
import {
  CHAINS,
  DEFAULT_CHAIN_ID,
  activeChains,
  findPairAsset,
  getChain,
  isActiveChainId,
  launchablePairAssets,
  parseChainIdParam,
  requireActiveChain,
} from "../lib/chains/registry";
import deployment from "../lib/chain/deployment.json";

describe("chain registry", () => {
  it("Robinhood 4663 is the only active chain and the default", () => {
    expect(DEFAULT_CHAIN_ID).toBe(4663);
    expect(activeChains().map((c) => c.id)).toEqual([4663]);
    expect(isActiveChainId(4663)).toBe(true);
  });

  it("Robinhood contracts mirror deployments/4663.json", () => {
    const c = requireActiveChain(4663).contracts;
    expect(c.factory).toBe((deployment as any).factory);
    expect(c.router).toBe((deployment as any).router);
    expect(c.feeVault).toBe((deployment as any).feeVault);
  });

  it("Elysium 99901 is prepared but inactive: no contracts, actions blocked", () => {
    const e = getChain(99901)!;
    expect(e).toBeDefined();
    expect(e.active).toBe(false);
    expect(e.contracts).toBeNull();
    expect(isActiveChainId(99901)).toBe(false);
    expect(() => requireActiveChain(99901)).toThrow(/not live/);
  });

  it("unknown chains are rejected", () => {
    expect(getChain(1)).toBeUndefined();
    expect(() => requireActiveChain(1)).toThrow(/Unsupported network/);
    expect(isActiveChainId("4663")).toBe(false); // must be a number (SIWE chainId)
  });

  it("pair assets are per chain; only allowlisted ones are launchable", () => {
    expect(launchablePairAssets(4663).map((a) => a.symbol)).toEqual(["NVDA"]);
    expect(findPairAsset(4663, "nvda")?.decimals).toBe(18);
    expect(findPairAsset(4663, (deployment as any).nvda)?.symbol).toBe("NVDA");
    expect(launchablePairAssets(99901)).toEqual([]);
  });

  it("parses the optional ?chainId= API filter", () => {
    expect(parseChainIdParam(null)).toBeUndefined();
    expect(parseChainIdParam("")).toBeUndefined();
    expect(parseChainIdParam("all")).toBeUndefined();
    expect(parseChainIdParam("4663")).toBe(4663);
    expect(parseChainIdParam("99901")).toBe(99901); // known chain (filter returns empty)
    expect(parseChainIdParam("1")).toBeNull();
    expect(parseChainIdParam("abc")).toBeNull();
  });

  it("every chain key/id is unique", () => {
    expect(new Set(CHAINS.map((c) => c.id)).size).toBe(CHAINS.length);
    expect(new Set(CHAINS.map((c) => c.key)).size).toBe(CHAINS.length);
  });
});
