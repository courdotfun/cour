// Automatic explorer verification (MIT, licenseType 3) of every token launched by the COUR Factory on Elysium.
//
// Every COURToken is compiled from the same sources with the same settings; only the constructor arguments differ.
// monitor/verify/COURToken.input.json is that standard-JSON input (generated once with forge, profile `default`,
// proven to reproduce the on-chain runtime of a deployed token — see the commit). For each TokenLaunched:
//   1. explorer getsourcecode → already verified? (record its licence; not MIT → WARN, it cannot be changed by us)
//   2. else verifysourcecode with licenseType 3 and constructor args rebuilt on-chain
//      (name, symbol, metadataURI, quote, creator, holderRewards, hook), then poll checkverifystatus
//   3. failure → retry with backoff; 3 failures → WARN alert (the token stays unverified until fixed)
// One submission at a time. Enabled with TOKEN_VERIFY=1. No secrets are used.
import { readFileSync } from 'node:fs';
import { createPublicClient, encodeAbiParameters, http, parseAbi, parseAbiItem, type Hex } from 'viem';
import { logger } from './logger.js';
import { sendAlert } from './telegram.js';

const FACTORY = '0x23f305446f8bD8BFF71d556f0D8C48237eF6c3fD' as Hex;
const HOOK = '0x4A8BfC5Df054fFD262bD4b0A07D202f7638Be8Ec' as Hex;
const START_BLOCK = 27_276_822n;
const COMPILER = 'v0.8.26+commit.8a97fa7a';
const CONTRACT = 'src/COURToken.sol:COURToken';
const LICENSE_MIT = '3';
const API = process.env.EXPLORER_API || 'https://elysium.kinetiq.xyz/explorer/api';
const INTERVAL_MS = Number(process.env.TOKEN_VERIFY_INTERVAL_MS || 120_000);
const MAX_TRIES = 3;

const tokAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function metadataURI() view returns (string)',
  'function quote() view returns (address)',
  'function creator() view returns (address)',
  'function holderRewards() view returns (address)',
]);
const LAUNCHED = parseAbiItem(
  'event TokenLaunched(address indexed token, bytes32 indexed poolId, address indexed creator, address quote, uint16 creatorFeeBps, uint8 creatorMode, address feeRecipient, uint160 startSqrtPriceX96, uint256 startMcQuote, uint256 graduationRaise, bool usdPriced, string metadataURI)',
);

type TokState = { tries: number; nextAt: number; status: 'pending' | 'verified' | 'failed'; license?: string };
export const tokenVerifyState: { at: number; tokens: Record<string, TokState> } = { at: 0, tokens: {} };

async function explorerGet(params: Record<string, string>): Promise<any> {
  const r = await fetch(`${API}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20_000) });
  return r.json();
}

/** verified? → its licence; null = not verified */
async function verifiedLicense(token: Hex): Promise<string | null> {
  const j = await explorerGet({ module: 'contract', action: 'getsourcecode', address: token });
  const row = Array.isArray(j?.result) ? j.result[0] : null;
  if (!row || !row.SourceCode) return null;
  return String(row.LicenseType ?? row.License ?? 'unknown');
}

export function startTokenVerify(): () => void {
  if (process.env.TOKEN_VERIFY !== '1') {
    logger.info('token verify disabled (TOKEN_VERIFY != 1)');
    return () => {};
  }
  const input = readFileSync(new URL('../verify/COURToken.input.json', import.meta.url), 'utf8');
  const c = createPublicClient({ transport: http(process.env.MONITOR_ELYSIUM_RPC_URL || 'https://rpc.elysium.kinetiq.xyz', { retryCount: 2, timeout: 15_000 }) });
  let from = START_BLOCK;
  const S = tokenVerifyState.tokens;

  async function constructorArgs(token: Hex): Promise<Hex> {
    const [name, symbol, uri, quote, creator, holderRewards] = (await Promise.all(
      (['name', 'symbol', 'metadataURI', 'quote', 'creator', 'holderRewards'] as const).map((fn) => c.readContract({ address: token, abi: tokAbi, functionName: fn })),
    )) as [string, string, string, Hex, Hex, Hex];
    return encodeAbiParameters(
      [{ type: 'string' }, { type: 'string' }, { type: 'string' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }],
      [name, symbol, uri, quote, creator, holderRewards, HOOK],
    );
  }

  async function submit(token: Hex): Promise<'verified' | 'failed'> {
    const args = await constructorArgs(token);
    const body = new URLSearchParams({
      module: 'contract', action: 'verifysourcecode', contractaddress: token, sourceCode: input,
      codeformat: 'solidity-standard-json-input', contractname: CONTRACT, compilerversion: COMPILER,
      constructorArguements: args.replace(/^0x/, ''), // (sic) Etherscan field name
      licenseType: LICENSE_MIT,
    });
    const r = await fetch(API, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(60_000) });
    const j: any = await r.json().catch(() => ({}));
    if (j.status !== '1') {
      // "already verified" counts as done
      if (/already verified/i.test(String(j.result ?? ''))) return 'verified';
      throw new Error(`submit: ${String(j.result ?? r.status).slice(0, 160)}`);
    }
    const guid = String(j.result);
    for (let i = 0; i < 40; i++) {
      await new Promise((res) => setTimeout(res, 3000));
      const s = await explorerGet({ module: 'contract', action: 'checkverifystatus', guid });
      const res = String(s?.result ?? '');
      if (/pass|verified/i.test(res)) return 'verified';
      if (/fail|unable/i.test(res)) throw new Error(`verify: ${res.slice(0, 160)}`);
    }
    throw new Error('verify: timed out');
  }

  async function tick() {
    // discover launches
    try {
      const head = await c.getBlockNumber();
      for (let lo = from; lo <= head; lo += 50_000n) {
        const hi = lo + 49_999n > head ? head : lo + 49_999n;
        const logs = await c.getLogs({ address: FACTORY, event: LAUNCHED, fromBlock: lo, toBlock: hi });
        for (const l of logs) {
          const t = String(l.args.token).toLowerCase();
          if (!S[t]) S[t] = { tries: 0, nextAt: 0, status: 'pending' };
        }
      }
      from = head + 1n;
    } catch (e) {
      logger.warn('token verify: launch scan failed', { err: String(e).slice(0, 160) });
      return;
    }
    // one token at a time
    for (const [t, st] of Object.entries(S)) {
      if (st.status !== 'pending' || Date.now() < st.nextAt) continue;
      try {
        const lic = await verifiedLicense(t as Hex);
        if (lic !== null) {
          st.status = 'verified';
          st.license = lic;
          if (!/mit/i.test(lic) && lic !== LICENSE_MIT) {
            await sendAlert({ severity: 'warn', title: `Token ${t} verified WITHOUT the MIT licence (${lic})`, dedupeKey: `verify-lic-${t}` });
          }
          continue;
        }
        const res = await submit(t as Hex);
        st.status = res;
        st.license = 'MIT';
        logger.info('token verified (MIT)', { token: t });
      } catch (e) {
        st.tries += 1;
        st.nextAt = Date.now() + Math.min(30 * 60_000, 60_000 * 2 ** st.tries); // 2, 4, 8 … min
        logger.warn('token verify failed', { token: t, tries: st.tries, err: String((e as Error).message).slice(0, 160) });
        if (st.tries >= MAX_TRIES) {
          st.status = 'failed';
          await sendAlert({ severity: 'warn', title: `Token ${t}: explorer verification failed ${st.tries}×`, body: String((e as Error).message).slice(0, 200), dedupeKey: `verify-fail-${t}` });
        }
      }
      break; // one submission per tick
    }
    tokenVerifyState.at = Date.now();
  }

  let busy = false;
  const run = () => {
    if (busy) return;
    busy = true;
    tick().catch((e) => logger.warn('token verify tick failed', { err: String(e) })).finally(() => (busy = false));
  };
  run();
  const id = setInterval(run, INTERVAL_MS);
  logger.info('token verify started', { api: API, intervalMs: INTERVAL_MS });
  return () => clearInterval(id);
}
