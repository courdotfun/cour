import { chromium } from "@playwright/test";
import { mkdirSync, renameSync } from "node:fs";
const OUT = "C:/Users/Lenovo/cour/docs/visual-diff/animations";
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function rec(name, steps) {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: OUT, size: { width: 1280, height: 800 } } });
  const page = await ctx.newPage();
  await page.goto("https://cour.fun", { waitUntil: "domcontentloaded", timeout: 40000 }).catch(() => {});
  await sleep(2000);
  await steps(page);
  const v = page.video();
  await ctx.close(); await b.close();
  if (v) { try { renameSync(await v.path(), `${OUT}/${name}.webm`); console.log("saved", name); } catch(e){ console.log("rename fail", name, e.message); } }
}
async function gate(page){ try{ const cb=page.locator(".lg-ov.show .lg-chk input"); if(await cb.count()){ await cb.first().check(); await page.locator(".lg-ov.show .lg-btn").first().click(); await sleep(700);} }catch{} }
// modal: capture the risk gate on fresh load (before dismiss)
await rec("modal_app", async (page) => { await sleep(3500); });
// oink: dismiss gate, then click mascot
await rec("oink_app", async (page) => { await gate(page); await sleep(1500); try{ await page.locator(".mascot-face").first().click({force:true,timeout:5000}); }catch{} await sleep(3000); });
console.log("DONE app2");
