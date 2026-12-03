// XSS regression test: inject script/handler payloads into the user-controlled fields the app
// renders (profile name + bio, surfaced on /u/:addr and /profile) and prove they are rendered as
// INERT TEXT, never executed. The app uses React (auto-escaped) for all user data and only ever
// dangerouslySetInnerHTML on static constants (brand/net SVG, theme script) — this guards that.
// Usage: APP_URL=http://127.0.0.1:3012 node test/xss.mjs
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire("C:/Users/Lenovo/cour/frontend/package.json");
const { chromium } = require("@playwright/test");

const APP = process.env.APP_URL || "http://127.0.0.1:3012";
const ADDR = "0x0000000000000000000000000000000000001337";
const PAYLOADS = {
  name: `<script>window.__xss_name=1</script><img src=x onerror="window.__xss_name=1">evil`,
  bio: `<svg/onload="window.__xss_bio=1"></svg><img src=x onerror="window.__xss_bio=1">pwn <b>bold?</b>`,
};

function resolveChrome() {
  const def = chromium.executablePath();
  if (existsSync(def)) return def;
  const base = join(process.env.LOCALAPPDATA, "ms-playwright");
  const b = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, c) => Number(c.split("-")[1]) - Number(a.split("-")[1]))[0];
  return join(base, b, "chrome-win64", "chrome.exe");
}

(async () => {
  const browser = await chromium.launch({ executablePath: resolveChrome() });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  let alertFired = false;
  page.on("dialog", async (d) => { alertFired = true; await d.dismiss(); });

  // Mock the data layer so the malicious profile is what the view renders.
  await page.route("**/api/profile**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ profile: { name: PAYLOADS.name, bio: PAYLOADS.bio, avatarCid: null } }) }));
  await page.route("**/api/follow**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ followers: 0, following: 0, isFollowing: false }) }));
  await page.route("**/api/ix/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ totalValueUsd: 0, positions: [] }) }));
  await page.route("**/api/auth/me**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ address: null }) }));

  await page.goto(`${APP}/u/${ADDR}`, { waitUntil: "load", timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);

  const flags = await page.evaluate(() => ({ n: !!window.__xss_name, b: !!window.__xss_bio }));
  // The bio text node must contain the literal payload string (escaped, not parsed as elements).
  const bioText = await page.evaluate(() => (document.getElementById("pfBio") || {}).textContent || "");
  const injectedImg = await page.evaluate(() => document.querySelectorAll('img[src="x"]').length);
  const injectedScript = await page.evaluate(() => Array.from(document.querySelectorAll("script")).some((s) => s.textContent && s.textContent.includes("__xss_name")));

  const fails = [];
  if (alertFired) fails.push("a dialog/alert fired");
  if (flags.n) fails.push("name payload executed (window.__xss_name set)");
  if (flags.b) fails.push("bio payload executed (window.__xss_bio set)");
  if (injectedImg > 0) fails.push(`${injectedImg} injected <img src=x> element(s) parsed from user data`);
  if (injectedScript) fails.push("injected <script> parsed from user data");
  if (!bioText.includes("pwn")) fails.push("bio text not rendered (mock/route may have failed)");

  await browser.close();
  if (fails.length) { console.error("XSS TEST FAILED:\n - " + fails.join("\n - ")); process.exit(1); }
  console.log("XSS TEST PASSED — name/bio payloads rendered inert (escaped text, no execution, no injected nodes).");
})().catch((e) => { console.error("xss test error:", e.message); process.exit(1); });
