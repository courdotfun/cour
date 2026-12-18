// Proves the calldata hard-coded in script/owner/admin.html ("Launch the official $COUR") = the parameters that were
// dry-run on the mainnet fork (test/official-cour.params.ts). Run: npx tsx test/official-cour.calldata.ts
import { readFileSync } from "node:fs";
import { APPROVE_CALLDATA, CREATE_CALLDATA } from "./official-cour.params.js";
const html = readFileSync(new URL("../../../script/owner/admin.html", import.meta.url), "utf8");
const get = (n: string) => new RegExp(`const ${n} = "(0x[0-9a-f]+)"`).exec(html)?.[1];
const c = get("COUR_CREATE"), a = get("COUR_APPROVE");
const okC = c === CREATE_CALLDATA, okA = a === APPROVE_CALLDATA;
console.log(`${okC ? "PASS" : "FAIL"} admin.html COUR_CREATE = createToken(COUR_PARAMS) (${CREATE_CALLDATA.length / 2 - 1} bytes)`);
console.log(`${okA ? "PASS" : "FAIL"} admin.html COUR_APPROVE = KNTQ.approve(Factory, 0.01 KNTQ)`);
process.exit(okC && okA ? 0 : 1);
