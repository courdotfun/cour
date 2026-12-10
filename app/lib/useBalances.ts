"use client";
// Shared wallet balances (header chip, profile, wallet modal). Reads /api/balances (server-side
// RPC — works inside wallet webviews) and refreshes on wallet/network change, after every
// confirmed transaction ("cour:tx-done"), and every 30 s.
import { useEffect, useState } from "react";
import { onWalletChange } from "./chain/wallet";
import { DEFAULT_CHAIN_ID, isActiveChainId } from "./chains/registry";

export interface Balances {
  chainId: number;
  address: string;
  native: { symbol: string; raw: string | null; balance: number | null; priceUsd: number | null; valueUsd: number | null };
  pairAssets: { symbol: string; address: string; decimals: number; raw: string | null; balance: number | null; priceUsd: number | null; valueUsd: number | null }[];
  tokensUsd: number | null;
  tokenPositions: number;
  totalUsd: number | null;
}

export function useBalances(): { address: string | null; balances: Balances | null; refresh: () => void } {
  const [address, setAddress] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number>(DEFAULT_CHAIN_ID);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(
    () =>
      onWalletChange((w) => {
        setAddress(w.address);
        // show balances for the wallet's network when COUR is live there, else the default chain
        setChainId(w.chainId && isActiveChainId(w.chainId) ? w.chainId : DEFAULT_CHAIN_ID);
      }),
    [],
  );

  useEffect(() => {
    if (!address) return setBalances(null);
    let live = true;
    fetch(`/api/balances?address=${address.toLowerCase()}&chain=${chainId}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => live && setBalances(j))
      .catch(() => live && setBalances(null));
    return () => {
      live = false;
    };
  }, [address, chainId, tick]);

  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    window.addEventListener("cour:tx-done", bump);
    const iv = setInterval(() => !document.hidden && bump(), 30_000);
    return () => {
      window.removeEventListener("cour:tx-done", bump);
      clearInterval(iv);
    };
  }, []);

  return { address, balances, refresh: () => setTick((n) => n + 1) };
}

export const fmtUsdShort = (n: number | null | undefined) =>
  n == null || !isFinite(n) ? "—" : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(2)}`;
