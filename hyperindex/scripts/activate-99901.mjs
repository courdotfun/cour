// Activate Elysium (99901) in HyperIndex from the FINAL set (deployments/99901.json).
// start_block = the deploy block of the final Factory (not chain history).
//   node scripts/activate-99901.mjs [--rpc]   (--rpc: index via RPC (Alchemy) instead of HyperSync)
import fs from "node:fs";
const d = JSON.parse(fs.readFileSync("../deployments/99901.json", "utf8"));
const useRpc = process.argv.includes("--rpc");
for (const k of ["factory", "feeVault", "hook", "router", "priceReader", "poolManager", "block"]) {
  if (!d[k]) throw new Error("deployments/99901.json missing " + k);
}
const lc = (a) => a.toLowerCase();

// chains.ts
let c = fs.readFileSync("src/chains.ts", "utf8");
const block = `  99901: {
    id: 99901,
    key: "elysium",
    name: "Elysium",
    active: true,
    startBlock: Number(process.env.ENVIO_START_BLOCK_99901 || ${d.block}),
    hypersyncUrl: "https://elysium.hypersync.xyz",
    rpcEnv: "ENVIO_RPC_URL_99901",
    publicRpc: "https://rpc.elysium.kinetiq.xyz",
    factory: ov("ENVIO_FACTORY_99901", "${lc(d.factory)}"),
    feeVault: ov("ENVIO_FEE_VAULT_99901", "${lc(d.feeVault)}"),
    hook: ov("ENVIO_HOOK_99901", "${lc(d.hook)}"),
    router: ov("ENVIO_ROUTER_99901", "${lc(d.router)}"),
    priceReader: ov("ENVIO_PRICE_READER_99901", "${lc(d.priceReader)}"),
    poolManager: "${lc(d.poolManager)}",
  },
};`;
c = c.replace(/  99901: \{[\s\S]*?\n  \},\n\};/, block);
fs.writeFileSync("src/chains.ts", c);

// config.yaml
let y = fs.readFileSync("config.yaml", "utf8");
const src = useRpc
  ? `    rpc:\n      - url: \${ENVIO_RPC_URL_99901}\n        for: sync\n      - url: https://rpc.elysium.kinetiq.xyz\n        for: fallback`
  : `    hypersync_config:\n      url: https://elysium.hypersync.xyz\n    rpc:\n      - url: \${ENVIO_RPC_URL_99901:-https://rpc.elysium.kinetiq.xyz}\n        for: fallback`;
const chain = `  - id: 99901
    start_block: \${ENVIO_START_BLOCK_99901:-${d.block}}
${src}
    block_throttle: \${ENVIO_BLOCK_THROTTLE_99901:-0}
    contracts:
      - name: COURFactory
        address: "\${ENVIO_FACTORY_99901:-${d.factory}}"
      - name: COURFeeVault
        address: "\${ENVIO_FEE_VAULT_99901:-${d.feeVault}}"
      - name: COURHook
        address: "\${ENVIO_HOOK_99901:-${d.hook}}"
      - name: COURRouter
        address: "\${ENVIO_ROUTER_99901:-${d.router}}"
      - name: PoolManager
        address: "${d.poolManager}"
      - name: COURCurve
      - name: COURToken
`;
y = y.replace(/  - id: 99901\n[\s\S]*?(?=\n  - id: |\n[a-z_]+:|$)/, chain.trimEnd());
fs.writeFileSync("config.yaml", y);
console.log(`99901 activated: start_block ${d.block}, factory ${d.factory}, mode ${useRpc ? "RPC (Alchemy)" : "HyperSync free + RPC fallback"}`);
