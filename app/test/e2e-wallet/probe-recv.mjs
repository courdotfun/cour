// fork probe: native received by the wallet's latest Universal Router tx (block vs block-1), direct and via the app proxy
import { createPublicClient, http } from "viem";
const ME = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const direct = createPublicClient({ transport: http("http://127.0.0.1:8546") });
const proxy = createPublicClient({ transport: http("http://127.0.0.1:3102/api/rpc?chain=99901") });
const head = await direct.getBlockNumber();
let found = null;
for (let b = head; b > head - 60n && !found; b--) {
  const blk = await direct.getBlock({ blockNumber: b, includeTransactions: true });
  for (const tx of blk.transactions) if (tx.from.toLowerCase() === ME.toLowerCase() && tx.to && tx.to.toLowerCase() === "0xa13f7611115752deb2b13813bdde16a5073e4b45" && tx.value === 0n) { found = { tx, b }; break; }
}
if (!found) { console.log("no UR asset→native tx found"); process.exit(0); }
const rc = await direct.getTransactionReceipt({ hash: found.tx.hash });
const gas = rc.gasUsed * rc.effectiveGasPrice;
for (const [n, c] of [["direct", direct], ["proxy", proxy]]) {
  const a = await c.getBalance({ address: ME, blockNumber: rc.blockNumber });
  const z = await c.getBalance({ address: ME, blockNumber: rc.blockNumber - 1n });
  console.log(n, "block", rc.blockNumber, "status", rc.status, "after", a, "before", z, "received", a - z + gas, "gas", gas);
}
