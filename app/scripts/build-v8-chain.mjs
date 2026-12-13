// Bundle v8src/chain-entry.ts → public/v8/cour-chain.js (IIFE, browser). The output is
// committed (like public/v8/doc.html) so deploys don't depend on this step.
// Run: node scripts/build-v8-chain.mjs
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let esbuild;
try { esbuild = require("esbuild"); } catch {
  // transitive copy in the pnpm store (no extra dependency needed)
  const dir = readdirSync(join(root, "node_modules/.pnpm")).filter((d) => /^esbuild@0\.(2\d)\./.test(d)).sort().pop();
  esbuild = require(join(root, "node_modules/.pnpm", dir, "node_modules/esbuild"));
}

await esbuild.build({
  entryPoints: [join(root, "v8src/chain-entry.ts")],
  outfile: join(root, "public/v8/cour-chain.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  minify: true,
  sourcemap: false,
  tsconfig: join(root, "tsconfig.json"),
  define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
  legalComments: "none",
  logLevel: "warning",
});
console.log("built public/v8/cour-chain.js");
