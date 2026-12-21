// Sessie A / A3: meet wereld-HUD op 390x844 (touchdoelen, needs-labels, Log, tempo).
// Gebruik: node docs/evidence/sessie-a-20261221/a3-world-mobile.mjs [baseUrl]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.argv[2] || "http://127.0.0.1:3123";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const LAUNCH_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
  "--disable-gpu-sandbox",
  "--no-sandbox",
  "--autoplay-policy=no-user-gesture-required",
];

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: LAUNCH_ARGS });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200)); });
page.on("pageerror", (e) => consoleErrors.push(String(e).slice(0, 200)));
await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(9000);

const beforeLog = await page.evaluate(() => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const interactive = [...document.querySelectorAll("a[href], button, [role=button], input, select, textarea, summary")].filter(vis);
  const small = interactive
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { label: (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50), w: Math.round(r.width), h: Math.round(r.height) };
    })
    .filter((t) => t.w < 44 || t.h < 44);
  const needLabels = [...document.querySelectorAll('[data-testid="world-needs-mobile"] p')]
    .filter((p) => !p.className.includes("font-mono"))
    .map((p) => ({
      text: (p.textContent || "").trim(),
      clipped: p.scrollWidth > p.clientWidth + 1,
      scrollW: p.scrollWidth,
      clientW: p.clientWidth,
      whiteSpace: getComputedStyle(p).whiteSpace,
    }));
  const tempoEl = [...document.querySelectorAll("p,div,span")].find((e) => (e.textContent || "").includes("actions this hour") && e.children.length === 0);
  return {
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    smallTouch: small,
    interactiveCount: interactive.length,
    needLabels,
    tempoText: tempoEl ? tempoEl.textContent.trim().replace(/\s+/g, " ") : null,
  };
});

// Open mobiel Log-paneel en lees de zichtbare regels.
let log = null;
try {
  await page.locator('[data-testid="mobile-drawer-log"]').click({ timeout: 5000 });
  await page.waitForTimeout(1200);
  log = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="voice-log"]');
    const text = root ? root.innerText : "";
    const rawIds = [...new Set(text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) || [])];
    const titles = [...(root?.querySelectorAll("li p.mt-1") ?? [])].slice(0, 10).map((el) => (el.textContent || "").trim());
    return { rawIds, titles };
  });
  await page.screenshot({ path: path.join(__dirname, "a3-world-mobile-log.png") });
} catch (e) {
  log = { error: String(e).slice(0, 200) };
}
await page.keyboard.press("Escape").catch(() => {});
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(__dirname, "a3-world-mobile.png") });

const report = { base: BASE, at: new Date().toISOString(), beforeLog, log, consoleErrors };
fs.writeFileSync(path.join(__dirname, "a3-world-mobile.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
