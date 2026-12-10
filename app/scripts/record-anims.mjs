// Record short videos of key animations, app vs v8, for parity review.
// Output: docs/visual-diff/animations/<name>_<src>.webm
import { chromium } from "@playwright/test";
import { mkdirSync, renameSync, readdirSync } from "node:fs";

const APP = process.env.APP_URL || "https://cour.fun";
const V8 = "file:///C:/Users/Lenovo/cour/design/cour-v8.html";
const OUT = "C:/Users/Lenovo/cour/docs/visual-diff/animations";
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function record(name, url, steps, { width = 1280, height = 800 } = {}) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ viewport: { width, height }, recordVideo: { dir: OUT, size: { width, height } } });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
  await sleep(1500);
  await steps(page);
  const video = page.video();
  await ctx.close(); // flushes video
  await browser.close();
  if (video) {
    const p = await video.path();
    const dest = `${OUT}/${name}.webm`;
    try { renameSync(p, dest); } catch { /* cross-device: leave original */ }
    console.log("saved", name);
  }
}

async function dismissAppGate(page) {
  try { const cb = page.locator(".lg-ov.show .lg-chk input"); if (await cb.count()) { await cb.first().check(); await page.locator(".lg-ov.show .lg-btn").first().click(); await sleep(600); } } catch {}
}

const SRC = process.argv[2] || "app"; // "app" | "v8"
const base = SRC === "v8" ? V8 : APP;

// hero orbit — just let it run on the home hero
await record(`orbit_${SRC}`, base, async (page) => { if (SRC === "app") await dismissAppGate(page); await page.locator("#orbit, .orbit").first().scrollIntoViewIfNeeded().catch(() => {}); await sleep(4000); });

// promo carousel — click next a couple times
await record(`carousel_${SRC}`, base, async (page) => {
  if (SRC === "app") await dismissAppGate(page);
  for (let i = 0; i < 3; i++) { await page.locator(".promo-nav.next, [aria-label='Next']").first().click({ force: true }).catch(() => {}); await sleep(1400); }
});

// oink mascot — open chat
await record(`oink_${SRC}`, base, async (page) => {
  if (SRC === "app") await dismissAppGate(page);
  await sleep(1500);
  await page.locator(".mascot-face").first().click({ force: true }).catch(() => {});
  await sleep(3000);
});

// risk/welcome modal — reload fresh (app), or it's already up
await record(`modal_${SRC}`, base, async (page) => { await sleep(3500); });

console.log("DONE", SRC);
