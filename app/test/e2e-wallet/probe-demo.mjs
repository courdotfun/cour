import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("@playwright/test");
const b = await chromium.launch({ channel: "chrome" }); const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(process.env.APP_URL || "https://preview.cour.fun/", { waitUntil: "load" }); await p.waitForTimeout(4000);
const r = await p.evaluate(() => {
  const vis = (el) => !!el && el.offsetParent !== null && el.getBoundingClientRect().height > 0;
  const words = ["Chad Nvidia", "Tesla Frog", "CHADN", "TFROG", "NOVA", "FLARE", "QCAT", "128 followers", "graduated"];
  const txt = document.body.innerText;
  return { pv: vis(document.getElementById("pvList")), ll: [...document.querySelectorAll(".ll-list,#llList")].some(vis), marquee: [...document.querySelectorAll(".marquee,.ticker,#ticker")].some(vis), hits: words.filter((w) => txt.includes(w)) };
});
console.log(JSON.stringify(r)); await b.close();
