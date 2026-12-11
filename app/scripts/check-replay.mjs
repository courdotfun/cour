// Live anti-replay check: sign in once through the cookie-less body-token path with a throwaway
// key, then replay the same token + signature. Expect: 1st ok, 2nd 401 nonce_used.
// usage: node scripts/check-replay.mjs https://preview.cour.fun
import { SiweMessage } from "siwe";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
const base = process.argv[2]; const host = new URL(base).host;
const acct = privateKeyToAccount(generatePrivateKey()); // throwaway, never funded
const n = await (await fetch(base + "/api/auth/nonce")).json();
const msg = new SiweMessage({ domain: host, address: acct.address, statement: "Replay check", uri: base, version: "1", chainId: 4663, nonce: n.nonce, issuedAt: new Date().toISOString() }).prepareMessage();
const signature = await acct.signMessage({ message: msg });
const body = JSON.stringify({ message: msg, signature, token: n.token });
const post = () => fetch(base + "/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body }).then(async (r) => [r.status, await r.text()]);
console.log("first ", ...(await post()));
console.log("replay", ...(await post()));
