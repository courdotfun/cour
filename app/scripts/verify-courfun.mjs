import { chromium } from "@playwright/test";
const BASE = process.env.VERIFY_URL || "https://cour.fun";
const out = { base: BASE, perView: {} };
for (const channel of ["chrome", "msedge"]) {
  const b = await chromium.launch({ channel, headless: true });
  for (const vp of [[1920, 1080], [390, 844]]) {
    const ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] } });
    const page = await ctx.newPage();
    const errs = [], csp = [], bad = [];
    page.on("console", (m) => { const t = m.text(); if (m.type() === "error") errs.push(t.slice(0, 160)); if (/content security policy|refused to/i.test(t)) csp.push(t.slice(0, 160)); });
    page.on("pageerror", (e) => errs.push("PAGEERR: " + String(e).slice(0, 160)));
    page.on("response", (r) => { if (r.status() >= 400 && new URL(r.url()).host === "cour.fun") bad.push(r.status() + " " + r.url().slice(0, 100)); });
    await page.goto(BASE, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const riskVisible = (await page.locator(".lg-ov.show").count()) > 0;
    // dismiss + check data (stocks row present with a price)
    try { const cb = page.locator(".lg-ov.show .lg-chk input"); if (await cb.count()) { await cb.first().check(); await page.locator(".lg-ov.show .lg-btn").first().click(); await page.waitForTimeout(700); } } catch {}
    const stockPx = await page.locator(".stk-px").first().textContent().catch(() => null);
    const marketCount = await page.locator("#tokCount, .count").first().textContent().catch(() => null);
    out.perView[`${channel}_${vp[0]}`] = { riskVisible, consoleErrors: errs, cspErrors: csp, http4xx5xx: bad, stockPrice: stockPx, marketCount };
    await ctx.close();
  }
  await b.close();
}
console.log(JSON.stringify(out, null, 1));
