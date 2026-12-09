// Side-by-side screenshots: cour-app vs design/cour-v8.html, in Chrome + Edge,
// at 1920 and 390, for first-visit (risk popup), after Continue, and mascot+chat.
// Usage (from app/): node scripts/shots.mjs
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { writeFileSync } from "node:fs";

const APP = process.env.APP_URL || "https://cour-app-beta.vercel.app";
const V8 = "file:///C:/Users/Lenovo/cour/design/cour-v8.html";
const OUT = "C:/Users/Lenovo/AppData/Local/Temp/claude/C--Users-Lenovo-cour/48415501-8b53-4ed5-bad5-a7b0f213dad6/scratchpad/shots";
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: "1920", width: 1920, height: 1080 },
  { name: "390", width: 390, height: 844 },
];
const CHANNELS = ["chrome", "msedge"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const result = { riskPopup: {}, shots: [], errors: [] };

async function shot(page, tag) {
  const path = `${OUT}/${tag}.png`;
  await page.screenshot({ path, fullPage: false });
  result.shots.push(tag);
  return path;
}

async function dismissAppRisk(page) {
  // check the agree box + click Continue
  const box = page.locator(".lg-ov.show .lg-chk input");
  if (await box.count()) {
    await box.first().check().catch(() => {});
    await page.locator(".lg-ov.show .lg-btn").first().click().catch(() => {});
    await sleep(400);
  }
}

async function openMascot(page) {
  // oink-mascot.js injects .mascot afterInteractive
  try {
    await page.waitForSelector(".mascot .mascot-face, .mascot-face", { timeout: 6000 });
    await page.locator(".mascot-face").first().click({ force: true });
    await page.waitForSelector(".cs-panel.open", { timeout: 3000 });
    await sleep(400);
    return true;
  } catch {
    return false;
  }
}

async function dismissV8Risk(page) {
  // v8 risk gate: try a visible Continue/Agree button
  for (const sel of ['button:has-text("Continue")', 'button:has-text("Agree")', 'button:has-text("I understand")', ".rg button", ".lg-btn"]) {
    const l = page.locator(sel);
    if (await l.count()) {
      // v8 may require a checkbox first
      const cb = page.locator('.rg input[type="checkbox"], .lg-chk input');
      if (await cb.count()) await cb.first().check().catch(() => {});
      await l.first().click().catch(() => {});
      await sleep(400);
      break;
    }
  }
}

for (const channel of CHANNELS) {
  let browser;
  try {
    browser = await chromium.launch({ channel, headless: true });
  } catch (e) {
    result.errors.push(`${channel} launch: ${e.message}`);
    continue;
  }
  for (const vp of VIEWPORTS) {
    const prefix = `${channel}_${vp.name}`;
    // ---- APP ----
    try {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(APP, { waitUntil: "networkidle", timeout: 45000 }).catch(() => {});
      await sleep(1200);
      const riskVisible = (await page.locator(".lg-ov.show").count()) > 0;
      result.riskPopup[`app_${prefix}`] = riskVisible;
      await shot(page, `app_${prefix}_1_firstvisit`);
      await dismissAppRisk(page);
      await shot(page, `app_${prefix}_2_continue`);
      const opened = await openMascot(page);
      await shot(page, `app_${prefix}_3_mascot${opened ? "_chatopen" : "_noopen"}`);
      await ctx.close();
    } catch (e) {
      result.errors.push(`app ${prefix}: ${e.message}`);
    }
    // ---- V8 DESIGN ----
    try {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.goto(V8, { waitUntil: "load", timeout: 30000 }).catch(() => {});
      await sleep(1000);
      await shot(page, `v8_${prefix}_1_firstvisit`);
      await dismissV8Risk(page);
      await shot(page, `v8_${prefix}_2_continue`);
      await openMascot(page);
      await shot(page, `v8_${prefix}_3_mascot`);
      await ctx.close();
    } catch (e) {
      result.errors.push(`v8 ${prefix}: ${e.message}`);
    }
  }
  await browser.close();
}

writeFileSync(`${OUT}/result.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
