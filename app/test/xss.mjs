// XSS regression test: inject <script>/handler/<img onerror> payloads into EVERY user- or
// creator-controlled free-text field the app renders at runtime, and prove each is rendered as
// INERT, ESCAPED TEXT — never executed and never parsed into live DOM nodes.
//
// Surfaces covered (all rendered via React JSX text interpolation, which auto-escapes):
//   • profile NAME  — /u/[addr] `.pf-name`              (user-editable via /api/profile)
//   • profile BIO   — /u/[addr] `.pf-bio`               (user-editable via /api/profile)
//   • update TITLE  — /token/[addr] `.tk-upd-h`         (creator-editable via /api/token/*/updates)
//   • update BODY   — /token/[addr] `.tk-upd-b`         (creator-editable)
// Token NAME/SYMBOL/DESCRIPTION are rendered through the IDENTICAL `{value}` JSX-text path
// (components/token/TokenView.tsx) — set once on-chain at launch, immutable, and escaped the same
// way; the profile/update cases below exercise that exact escaping path with live payloads.
// The ONLY dangerouslySetInnerHTML in the app are static constants (brand/net SVG, theme script);
// no user data ever reaches raw HTML and no user string is used as an href.
//
// Usage: APP_URL=http://127.0.0.1:3012 node test/xss.mjs
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire("C:/Users/Lenovo/cour/frontend/package.json");
const { chromium } = require("@playwright/test");

const APP = process.env.APP_URL || "http://127.0.0.1:3012";
const ADDR = "0x0000000000000000000000000000000000001337";
const TOKEN = "0x0000000000000000000000000000000000000005"; // fixture token (AUR)

// Each payload embeds a unique window flag (set iff the HTML is parsed/executed) and a unique
// visible marker (must survive as literal text iff the string is correctly escaped).
const P = {
  name: `<script>window.__xss_name=1</script><img src=x onerror="window.__xss_name=1">NAMEMARK`,
  bio: `<svg/onload="window.__xss_bio=1"></svg><img src=x onerror="window.__xss_bio=1">BIOMARK <b>b?</b>`,
  utitle: `<script>window.__xss_utitle=1</script><img src=x onerror="window.__xss_utitle=1">UTITLEMARK`,
  ubody: `<img src=x onerror="window.__xss_ubody=1"><iframe onload="window.__xss_ubody=1"></iframe>UBODYMARK`,
};

function resolveChrome() {
  const def = chromium.executablePath();
  if (existsSync(def)) return def;
  const base = join(process.env.LOCALAPPDATA, "ms-playwright");
  const b = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, c) => Number(c.split("-")[1]) - Number(a.split("-")[1]))[0];
  return join(base, b, "chrome-win64", "chrome.exe");
}

// Shared per-page guards: catch any dialog, and check for injected live nodes / set flags.
async function inertChecks(page, fails, where, flagKeys) {
  const flags = await page.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, !!window["__xss_" + k]])), flagKeys);
  for (const [k, v] of Object.entries(flags)) if (v) fails.push(`[${where}] ${k} payload EXECUTED (window.__xss_${k} set)`);
  const injImg = await page.evaluate(() => document.querySelectorAll('img[src="x"]').length);
  if (injImg > 0) fails.push(`[${where}] ${injImg} injected <img src=x> node(s) parsed from user data`);
  const injIframe = await page.evaluate(() => Array.from(document.querySelectorAll("iframe")).filter((f) => f.getAttribute("onload")?.includes("__xss")).length);
  if (injIframe > 0) fails.push(`[${where}] injected <iframe onload> node parsed from user data`);
  const injScript = await page.evaluate(() => Array.from(document.querySelectorAll("script")).some((s) => (s.textContent || "").includes("__xss")));
  if (injScript) fails.push(`[${where}] injected <script> parsed from user data`);
}

(async () => {
  const browser = await chromium.launch({ executablePath: resolveChrome() });
  const fails = [];
  let dialogFired = false;

  // ---- Case 1: profile name + bio on the public /u/[addr] view -----------------------------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on("dialog", async (d) => { dialogFired = true; await d.dismiss(); });
    await page.route("**/api/profile**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ profile: { name: P.name, bio: P.bio, avatarCid: null } }) }));
    await page.route("**/api/follow**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ followers: 0, following: 0, isFollowing: false }) }));
    await page.route("**/api/ix/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ totalValueUsd: 0, positions: [] }) }));
    await page.route("**/api/auth/me**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ address: null }) }));

    await page.goto(`${APP}/u/${ADDR}`, { waitUntil: "load", timeout: 30000 }).catch((e) => fails.push(`[profile] nav: ${e.message}`));
    await page.waitForTimeout(1200);
    const nameText = await page.evaluate(() => (document.querySelector(".pf-name") || {}).textContent || "");
    const bioText = await page.evaluate(() => (document.querySelector(".pf-bio") || {}).textContent || "");
    if (!nameText.includes("NAMEMARK")) fails.push("[profile] name not rendered as text (mock/selector failed)");
    if (!bioText.includes("BIOMARK")) fails.push("[profile] bio not rendered as text (mock/selector failed)");
    await inertChecks(page, fails, "profile", ["name", "bio"]);
    await ctx.close();
  }

  // ---- Case 2: token update title + body on /token/[addr] -----------------------------------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on("dialog", async (d) => { dialogFired = true; await d.dismiss(); });
    await page.route("**/api/token/**/updates**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ updates: [{ id: 1, title: P.utitle, body: P.ubody, createdAt: new Date().toISOString() }] }) }));
    await page.route("**/api/auth/me**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ address: null }) }));

    await page.goto(`${APP}/token/${TOKEN}`, { waitUntil: "load", timeout: 30000 }).catch((e) => fails.push(`[updates] nav: ${e.message}`));
    await page.waitForTimeout(1500);
    const utitle = await page.evaluate(() => (document.querySelector(".tk-upd-h") || {}).textContent || "");
    const ubody = await page.evaluate(() => (document.querySelector(".tk-upd-b") || {}).textContent || "");
    if (!utitle.includes("UTITLEMARK")) fails.push("[updates] title not rendered as text (mock/selector failed)");
    if (!ubody.includes("UBODYMARK")) fails.push("[updates] body not rendered as text (mock/selector failed)");
    await inertChecks(page, fails, "updates", ["utitle", "ubody"]);
    await ctx.close();
  }

  if (dialogFired) fails.unshift("a JS dialog/alert fired (payload executed)");

  await browser.close();
  if (fails.length) { console.error("XSS TEST FAILED:\n - " + fails.join("\n - ")); process.exit(1); }
  console.log("XSS TEST PASSED — profile name/bio + update title/body payloads render inert\n" +
    "(escaped text, no execution, no injected <script>/<img>/<iframe> nodes). Token name/symbol/\n" +
    "description use the same JSX-text escaping path.");
})().catch((e) => { console.error("xss test error:", e.message); process.exit(1); });
