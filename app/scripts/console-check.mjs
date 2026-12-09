// Gate smoke: load cour-app-beta in Chrome + Edge at 1920 & 390, dismiss risk gate,
// open the mascot, and collect console errors + CSP violations. 0 = pass.
import { chromium } from "@playwright/test";
const APP = process.env.APP_URL || "https://cour-app-beta.vercel.app";
const out = {};
for (const channel of ["chrome", "msedge"]) {
  const b = await chromium.launch({ channel, headless: true });
  for (const vp of [[1920, 1080], [390, 844]]) {
    const ctx = await b.newContext({ viewport: { width: vp[0], height: vp[1] } });
    const page = await ctx.newPage();
    const errs = [], csp = [];
    page.on("console", (m) => {
      const t = m.text();
      if (m.type() === "error") errs.push(t.slice(0, 180));
      if (/content security policy|refused to (load|execute|connect)|violates the following/i.test(t)) csp.push(t.slice(0, 180));
    });
    page.on("pageerror", (e) => errs.push("PAGEERROR: " + String(e).slice(0, 180)));
    await page.goto(APP, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2500);
    try { const cb = page.locator(".lg-ov.show .lg-chk input"); if (await cb.count()) { await cb.first().check(); await page.locator(".lg-ov.show .lg-btn").first().click(); await page.waitForTimeout(600); } } catch {}
    try { await page.locator(".mascot-face").first().click({ force: true }); await page.waitForTimeout(900); } catch {}
    // click a chat topic to exercise more client code
    try { await page.locator(".cs-opt").first().click(); await page.waitForTimeout(400); } catch {}
    out[`${channel}_${vp[0]}`] = { consoleErrors: errs, cspErrors: csp };
    await ctx.close();
  }
  await b.close();
}
console.log(JSON.stringify(out, null, 1));
