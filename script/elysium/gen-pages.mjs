// Fill script/elysium/admin.html + accept.html with the FINAL set's addresses (deployments/99901.json)
// and the pairs (script/config/elysium-pairs.json). Run after the final deploy: node script/elysium/gen-pages.mjs
import fs from "node:fs";
const d = JSON.parse(fs.readFileSync("deployments/99901.json", "utf8"));
const pairs = JSON.parse(fs.readFileSync("script/config/elysium-pairs.json", "utf8")).routes.map((r) => ({ symbol: r.symbol, asset: r.asset }));
const cfg = { chainId: 99901, explorer: "https://elysium.kinetiq.xyz/explorer", factory: d.factory, priceReader: d.priceReader, pairs };
let a = fs.readFileSync("script/elysium/admin.html", "utf8");
a = a.replace(/\/\*CFG\*\/[\s\S]*?\/\*END\*\//, "/*CFG*/" + JSON.stringify(cfg) + "/*END*/");
fs.writeFileSync("script/elysium/admin.html", a);
let acc = fs.readFileSync("script/elysium/accept.html", "utf8");
const list = `var C = [ // deployments/99901.json (final set)\n  ["COURFactory", "${d.factory}"],\n  ["COURPriceReaderV4", "${d.priceReader}"],\n  ["COURFeeVault", "${d.feeVault}"],\n  ["COURRouter", "${d.router}"]];`;
acc = acc.replace(/var C = \[[\s\S]*?\]\];/, list);
fs.writeFileSync("script/elysium/accept.html", acc);
console.log("admin.html + accept.html filled:", d.factory, pairs.length, "pairs");
