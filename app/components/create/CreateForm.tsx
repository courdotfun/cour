"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseUnits } from "viem";
import { DEFAULT_CHAIN_ID, launchablePairAssets, requireActiveChain } from "@/lib/chains/registry";
import { TxTarget } from "@/components/chain/TxTarget";
import { connect, getWallet } from "@/lib/chain/wallet";
import { publicClientFor } from "@/lib/chain/client";
import { erc20Abi, factoryAbi, priceReaderAbi } from "@/lib/chain/abi";
import { erc20Balance, quoteUsd } from "@/lib/data/onchain";
import { createToken, launchQuotePull, launchesPaused, uploadImageToIpfs, uploadMetadata, randomSalt } from "@/lib/features/launch";
import { nativeToAsset, wrappedNative } from "@/lib/features/v4swap";
import type { Hex } from "@/lib/data/types";
import { estimateStartMc } from "@/lib/util/startMcEstimate";
import { friendlyError } from "@/lib/ui/errors";

// CreatorMode enum (src/types/CreatorMode.sol): 0 CREATOR · 1 HOLDERS · 2 BUYBACK · 3 BUYBACK_BURN. The creator side of
// every fee is 80 % (20 % to the COUR protocol). Fee and mode have no setter on-chain: permanent after launch.
const MODES = [
  { v: 0, label: "Creator", desc: "The creator side of the fee goes to the fee recipient (you by default). Claim it any time." },
  { v: 1, label: "Holders", desc: "The creator side is shared with holders, pro rata to balance. Each block's fees are shared one block later, only to balances still held then." },
  { v: 2, label: "Buyback", desc: "The creator side builds a buyback budget. The fee recipient uses it to buy the token back from its pool; the bought tokens go to the fee recipient." },
  { v: 3, label: "Buyback & burn", desc: "Same as Buyback, but the bought tokens are burned." },
];

// Launches go to the active chain. Quote assets are open on-chain (any 6–18-decimal ERC-20 that is not denied, D10):
// the list offers the known pair assets (WHYPE first — HYPE is paired through WHYPE, the UI wraps, D5) plus any
// token address. A quote with a USD route starts at the contract's USD start market cap; a quote without one
// needs the creator's start market cap in quote units and shows "USD unavailable" (D6).
const LAUNCH_CHAIN_ID = DEFAULT_CHAIN_ID;
const WHYPE = wrappedNative(LAUNCH_CHAIN_ID);
const PAIRS = [...launchablePairAssets(LAUNCH_CHAIN_ID)].sort((a, b) => (a.address === WHYPE ? -1 : b.address === WHYPE ? 1 : 0));
const CUSTOM = -1;

interface QuoteInfo {
  address: Hex;
  symbol: string;
  decimals: number;
  denied: boolean;
  /** has a USD route in COURPriceReader → start MC is set by the contract */
  routed: boolean;
  /** routed AND priceable right now (the Factory refuses a routed quote it cannot price) */
  priced: boolean;
}

/** Everything the launch form needs to know about a quote asset, read on-chain. */
async function readQuote(address: Hex): Promise<QuoteInfo> {
  const { contracts } = requireActiveChain(LAUNCH_CHAIN_ID);
  const pc = publicClientFor(LAUNCH_CHAIN_ID);
  const [symbol, decimals, denied, routed, usd] = await Promise.all([
    pc.readContract({ address, abi: erc20Abi, functionName: "symbol" }) as Promise<string>,
    pc.readContract({ address, abi: erc20Abi, functionName: "decimals" }).then(Number),
    pc.readContract({ address: contracts.factory, abi: factoryAbi, functionName: "quoteDenied", args: [address] }) as Promise<boolean>,
    pc.readContract({ address: contracts.priceReader, abi: priceReaderAbi, functionName: "hasRoute", args: [address] }) as Promise<boolean>,
    quoteUsd(address, LAUNCH_CHAIN_ID),
  ]);
  return { address, symbol, decimals, denied, routed, priced: routed && usd !== null };
}

export function CreateForm() {
  const [pairIdx, setPairIdx] = useState(0);
  const [customAddr, setCustomAddr] = useState("");
  const [quote, setQuote] = useState<QuoteInfo | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [startMc, setStartMc] = useState("");
  // prefill for pairs without a USD price on COUR: ≈ $4,000 at the asset's market price (editable)
  const [mcEst, setMcEst] = useState<string | null>(null);
  const [paused, setPaused] = useState<boolean | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [tick, setTick] = useState("");
  const [desc, setDesc] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fee, setFee] = useState(1);
  const [mode, setMode] = useState<number | null>(null); // required: no default
  const [initialBuy, setInitialBuy] = useState("");
  const [links, setLinks] = useState({ website: "", x: "", telegram: "", discord: "" });
  const [account, setAccount] = useState<string | null>(null);
  const [bad, setBad] = useState({ name: false, tick: false, img: false });
  const [phase, setPhase] = useState<number>(-1); // -1 idle, 0..3 steps, 4 done
  const [result, setResult] = useState<{ token: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mcTouchedRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    const a = getWallet().address;
    if (a) setAccount(a);
    launchesPaused(LAUNCH_CHAIN_ID).then(setPaused).catch(() => setPaused(null));
  }, []);

  // resolve + check the selected quote asset on-chain
  useEffect(() => {
    let live = true;
    setQuote(null);
    setQuoteErr(null);
    const addr = pairIdx === CUSTOM ? customAddr.trim() : PAIRS[pairIdx]?.address;
    if (!addr) return;
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
      if (pairIdx === CUSTOM && addr) setQuoteErr("Enter a token contract address (0x…).");
      return;
    }
    setMcEst(null);
    readQuote(addr.toLowerCase() as Hex)
      .then((q) => {
        if (!live) return;
        if (!q.routed) {
          fetch(`/api/stocks?chainId=${LAUNCH_CHAIN_ID}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((j: { stocks?: { token: string; priceUsd: number | null }[] } | null) => {
              if (!live) return;
              const px = j?.stocks?.find((x) => x.token.toLowerCase() === q.address.toLowerCase())?.priceUsd ?? null;
              const est = estimateStartMc(px);
              setMcEst(est);
              if (est) setStartMc((cur) => (mcTouchedRef.current && cur ? cur : est));
            })
            .catch(() => live && setMcEst(null));
        }
        if (q.denied) setQuoteErr(`${q.symbol} can't be used as a quote asset.`);
        else if (q.decimals < 6 || q.decimals > 18) setQuoteErr(`${q.symbol} has ${q.decimals} decimals — quote assets need 6 to 18.`);
        else if (q.routed && !q.priced) setQuoteErr(`${q.symbol} can't be priced right now — try again later or pick another quote asset.`);
        setQuote(q);
      })
      .catch(() => live && setQuoteErr("That address isn't a readable ERC-20 token on this network."));
    return () => {
      live = false;
    };
  }, [pairIdx, customAddr]);

  async function ensureWallet(): Promise<string> {
    const w = getWallet();
    if (w.address) return w.address;
    const eth = (window as any).ethereum;
    if (!eth) throw new Error("No wallet found");
    const s = await connect(eth);
    if (!s.address) throw new Error("Connect failed");
    setAccount(s.address);
    return s.address;
  }

  // Matches v8's #ctNext: the Continue button is always enabled (so it renders at full
  // opacity, like the design) and validates on click — name, ticker and image are
  // required; invalid fields get `.bad` (which reveals their `.err`) and the step does
  // not advance. (The app previously `disabled` the button, which dimmed it to opacity
  // .6 and broke visual parity with v8 at every width.)
  function goNext() {
    const nb = { name: !name.trim(), tick: !tick.trim().replace(/^\$/, ""), img: !file };
    setBad(nb);
    if (nb.name || nb.tick || nb.img) return;
    setStep(2);
  }

  async function launch() {
    setErr(null);
    try {
      if (!quote || quoteErr) throw new Error(quoteErr ?? "Pick a quote asset.");
      if (mode === null) throw new Error("Choose a fee mode.");
      const initialBuyQuote = initialBuy && parseFloat(initialBuy) > 0 ? parseUnits(initialBuy.trim(), quote.decimals) : 0n;
      const startMcQuote = quote.priced ? 0n : startMc && parseFloat(startMc) > 0 ? parseUnits(startMc.trim(), quote.decimals) : 0n;
      if (!quote.priced && startMcQuote === 0n) throw new Error(`Set the starting market cap in ${quote.symbol}.`);
      const addr = await ensureWallet();
      // D5: HYPE is paired through WHYPE — wrap what the launch pulls (initial buy, or the 0.01 probe the Factory
      // returns in the same transaction) if the wallet is short
      if (quote.address === WHYPE) {
        const need = await launchQuotePull(WHYPE, initialBuyQuote, LAUNCH_CHAIN_ID);
        const have = await erc20Balance(WHYPE, addr as Hex, LAUNCH_CHAIN_ID);
        if (have < need) await nativeToAsset({ chainId: LAUNCH_CHAIN_ID, asset: WHYPE, amountIn: need - have, minOut: need - have });
      }
      setPhase(0);
      let image: string | undefined;
      if (file) image = await uploadImageToIpfs(file);
      const metadataURI = await uploadMetadata({
        name,
        symbol: tick.replace(/^\$/, ""),
        description: desc || undefined,
        image,
        links: Object.fromEntries(Object.entries(links).filter(([, v]) => v)) as Record<string, string>,
      });
      setPhase(1);
      const res = await createToken({
        name,
        symbol: tick.replace(/^\$/, ""),
        metadataURI,
        quote: quote.address,
        creatorFeeBps: fee * 100,
        creatorMode: mode,
        feeRecipient: addr as Hex,
        initialBuyQuote,
        minInitialTokens: 0n,
        startMcQuote,
        salt: randomSalt(),
      }, LAUNCH_CHAIN_ID);
      setPhase(3);
      setResult({ token: res.token });
      window.dispatchEvent(new CustomEvent("cour:tx-done", { detail: { token: res.token } }));
      setPhase(4);
    } catch (e) {
      setErr(friendlyError(e, "Launch").message);
      setPhase(-1);
    }
  }

  if (phase >= 0 && phase < 4) {
    const steps = ["Uploading image to IPFS", "Deploying token contract", "Creating the pool and the bonding curve", "Listing on COUR market"];
    return (
      <div className="ct-steps" id="ctSteps">
        {steps.map((s, i) => (
          <div key={i} className={`ct-step${i <= phase ? " on" : ""}`} data-s={i}><b /> {s}</div>
        ))}
        <TxTarget />
      </div>
    );
  }
  if (phase === 4 && result) {
    return (
      <div className="ct-done" id="ctDone" style={{ display: "block" }}>
        <h3 id="ctDoneName">{name} is live</h3>
        <p id="ctDoneSub">${tick.replace(/^\$/, "")} launched on COUR.</p>
        <div className="row">
          <button className="primary" onClick={() => router.push(`/token/${result.token}`)}>View token</button>
          <button onClick={() => { setPhase(-1); setStep(1); setName(""); setTick(""); setDesc(""); setFile(null); setResult(null); }}>Launch another</button>
        </div>
      </div>
    );
  }

  return (
    <div id="ctForm">
      <div className="ct-prog" id="ctProg">
        <span className={`cp${step === 1 ? " on" : ""}`} data-p="1"><b>1</b> Details</span>
        <i className="cp-line" />
        <span className={`cp${step === 2 ? " on" : ""}`} data-p="2"><b>2</b> Launch</span>
      </div>

      {step === 1 ? (
        <div className="ct-stepwrap" data-step="1">
          <div className={`field${bad.name ? " bad" : ""}`} id="fName">
            <label>Token name</label>
            <input value={name} onChange={(e) => { setName(e.target.value); if (bad.name) setBad({ ...bad, name: false }); }} placeholder="e.g. Nova Protocol" maxLength={22} />
            <div className="err">Give your token a name.</div>
          </div>
          <div className={`field${bad.tick ? " bad" : ""}`} id="fTick">
            <label>Ticker</label>
            <input value={tick} onChange={(e) => { setTick(e.target.value); if (bad.tick) setBad({ ...bad, tick: false }); }} placeholder="$NOVA" maxLength={8} />
            <div className="err">Ticker is required.</div>
          </div>
          <div className="field">
            <label>Description</label>
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What is your token about?" maxLength={160} />
            <div className="ct-cnt">{desc.length} / 160</div>
          </div>
          <div className={`field${bad.img ? " bad" : ""}`} id="fImg">
            <label>Token image</label>
            <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { setFile(e.target.files?.[0] ?? null); if (bad.img) setBad({ ...bad, img: false }); }} />
            <div className="drop" onClick={() => fileRef.current?.click()}>
              <div className="ic">⇪</div>
              {file ? file.name : "Drop an image or click to upload"}
              <small>PNG, JPG or GIF — up to 5MB</small>
            </div>
            <div className="err">Upload a token image.</div>
          </div>
          <button className="launch" type="button" onClick={goNext}>Continue →</button>
        </div>
      ) : (
        <div className="ct-stepwrap" data-step="2">
          <div className="field">
            <label>Pair with</label>
            <select className="ct-select" value={pairIdx} onChange={(e) => setPairIdx(Number(e.target.value))}>
              {PAIRS.map((p, i) => <option key={p.address} value={i}>{p.address === WHYPE ? "HYPE (WHYPE)" : p.symbol}</option>)}
              <option value={CUSTOM}>Other token…</option>
            </select>
            {pairIdx === CUSTOM && (
              <input style={{ marginTop: 8 }} value={customAddr} onChange={(e) => setCustomAddr(e.target.value)} placeholder="Token contract address (0x…)" spellCheck={false} />
            )}
            {quote && !quoteErr && !quote.priced && (
              <small style={{ color: "var(--muted)" }}><b>USD unavailable</b> — {quote.symbol} has no USD price on COUR: prices and market cap are shown in {quote.symbol}.</small>
            )}
            {quoteErr && <small style={{ color: "#ff6b6b" }}>{quoteErr}</small>}
          </div>
          {quote && !quoteErr && !quote.priced && (
            <div className="field">
              <label>Starting market cap ({quote.symbol})</label>
              <input value={startMc} onChange={(e) => { mcTouchedRef.current = true; setStartMc(e.target.value); }} placeholder={`e.g. 4000 ${quote.symbol}`} inputMode="decimal" />
              {mcEst && startMc === mcEst && <small style={{ color: "var(--muted)" }}>≈ $4,000 — <b>estimated from market price</b>. You can change it.</small>}
              {mcEst && startMc !== mcEst && <small style={{ color: "var(--muted)" }}>Estimated from market price: {mcEst} {quote.symbol} (≈ $4,000). <a href="#" onClick={(e) => { e.preventDefault(); setStartMc(mcEst); }}>Use it</a></small>}
              {!mcEst && <small style={{ color: "var(--muted)" }}>No market price for {quote.symbol} — set the starting market cap yourself.</small>}
            </div>
          )}
          <div className="field">
            <label>Initial buy ({quote ? (quote.address === WHYPE ? "HYPE" : quote.symbol) : "quote"}, optional)</label>
            <input value={initialBuy} onChange={(e) => setInitialBuy(e.target.value)} placeholder="0.00" inputMode="decimal" />
          </div>
          <div className="field">
            <div className="ct-feehd"><label>Creator fee</label><b>{fee}%</b></div>
            <input type="range" className="ct-range" min={1} max={10} step={1} value={fee} onChange={(e) => setFee(Number(e.target.value))} aria-label="Creator fee percent" />
            <div className="ct-scale"><span>1%</span><span>5%</span><span>10%</span></div>
            <small style={{ display: "block", marginTop: 8, color: "var(--muted)" }}>20% of the creator fee goes to the COUR protocol; 80% goes to the creator side, used as the fee mode below says.</small>
          </div>
          <div className="field">
            <label>Fee mode</label>
            {MODES.map((m) => (
              <label key={m.v} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", marginTop: 8, border: `1px solid ${mode === m.v ? "var(--lime, #c6f432)" : "var(--border)"}`, borderRadius: 10, cursor: "pointer" }}>
                <input type="radio" name="ctMode" value={m.v} checked={mode === m.v} onChange={() => setMode(m.v)} style={{ marginTop: 3 }} />
                <div><b>{m.label}</b><small style={{ display: "block", color: "var(--muted)" }}>{m.desc}</small></div>
              </label>
            ))}
            {(mode === 2 || mode === 3) && (
              <small style={{ display: "block", marginTop: 8, color: "var(--muted)" }}>Buyback is triggered by the fee recipient, within on-chain limits (min size, max 2% of reserve, within 3% of 5-min TWAP).</small>
            )}
            <div style={{ marginTop: 10, fontWeight: 700, color: "#ffb347" }}>Fee and mode are permanent after launch.</div>
          </div>
          <div className="field">
            <label>Links <small style={{ fontWeight: 400, color: "var(--muted)" }}>(optional)</small></label>
            <div className="two">
              <input placeholder="Website" value={links.website} onChange={(e) => setLinks({ ...links, website: e.target.value })} />
              <input placeholder="X (Twitter)" value={links.x} onChange={(e) => setLinks({ ...links, x: e.target.value })} />
            </div>
            <div className="two" style={{ marginTop: 10 }}>
              <input placeholder="Telegram" value={links.telegram} onChange={(e) => setLinks({ ...links, telegram: e.target.value })} />
              <input placeholder="Discord" value={links.discord} onChange={(e) => setLinks({ ...links, discord: e.target.value })} />
            </div>
          </div>
          {err && <div className="ct-err" style={{ color: "#ff6b6b", margin: "6px 0" }}>{err}</div>}
          <div className="ct-nav2">
            <button type="button" className="ct-back" onClick={() => setStep(1)}>← Back</button>
            <button className="launch" onClick={launch} disabled={paused === true || !quote || !!quoteErr}>
              {paused === true ? "Launches are not open yet" : "Launch token"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
