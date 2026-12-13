// COUR app icons (apple-touch-icon / 192 / 512) rendered from public/cour-mark.svg
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const svg = readFileSync("public/cour-mark.svg", "utf8");
const b = await chromium.launch({ channel: "chrome" });
for (const [n, f] of [[180, "public/apple-touch-icon.png"], [192, "public/icon-192.png"], [512, "public/icon-512.png"]]) {
  const p = await b.newPage({ viewport: { width: n, height: n } });
  await p.setContent(`<html><body style="margin:0;width:${n}px;height:${n}px">${svg.replace(/<svg/, `<svg width="${n}" height="${n}"`)}</body></html>`);
  await p.screenshot({ path: f, omitBackground: true });
  await p.close();
}
await b.close();
console.log("icons ok");
