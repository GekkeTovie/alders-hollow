// Gerichte vervolgmeting voor de reviewronde: brain-layout, wereld-HUD en rigged Alder in follow-modus.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");
const SHOTS = path.join(ROOT, "docs/screenshots/review-20261221");
const BASE = "https://alder.tovie.it.com";
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});
const out = {};

// 1. Brain op 1440: elementen voorbij de viewport en afgekapte tekst.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + "/brain", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3500);
  out.brain = await page.evaluate(() => {
    const res = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (r.right > window.innerWidth - 6 || r.left < 4) {
        const s = getComputedStyle(el);
        if (s.position === "fixed" || s.position === "absolute" || s.visibility === "hidden" || s.display === "none") continue;
        res.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 70), text: (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 50), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) });
      }
    }
    const clippedText = [];
    for (const el of document.querySelectorAll("p,span,div,h1,h2,h3,small,strong")) {
      if (el.children.length > 0) continue;
      const s = getComputedStyle(el);
      if (s.overflowX === "hidden" || s.textOverflow === "ellipsis") {
        if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) clippedText.push({ text: (el.textContent || "").trim().slice(0, 60), scrollW: el.scrollWidth, clientW: el.clientWidth, cls: String(el.className || "").slice(0, 60) });
      }
    }
    return { innerWidth: innerWidth, docScrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth, nearRightEdge: res.slice(0, 12), clippedText: clippedText.slice(0, 12) };
  });
  await page.screenshot({ path: path.join(SHOTS, "brain-desktop-fullpage.png"), fullPage: true }).catch(() => {});
  await ctx.close();
}

// 2. Wereld: Log, toolbar-overlap, tempo-tekst en ruwe actienamen.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6000);
  out.world = await page.evaluate(() => {
    const inter = [];
    const els = [...document.querySelectorAll("button,a,[role=button]")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; });
    const log = document.querySelector('[data-testid="voice-log"]');
    const lr = log?.getBoundingClientRect();
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (lr && r.left < lr.right && r.right > lr.left && r.top < lr.bottom && r.bottom > lr.top) {
        inter.push({ label: el.getAttribute("aria-label") || el.textContent.trim().slice(0, 30), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
      }
    }
    const logText = log ? log.innerText.replace(/\s+/g, " ").slice(0, 500) : null;
    const tempoEl = [...document.querySelectorAll("p,div,span")].find((e) => (e.textContent || "").includes("actions this hour") && e.children.length === 0);
    return { logRect: lr ? { left: Math.round(lr.left), right: Math.round(lr.right), top: Math.round(lr.top) } : null, overlapWithLog: inter, tempoText: tempoEl?.textContent?.trim() || null, logText };
  });

  // 3. Rigged Alder in follow-modus: één klik, daarna frames.
  out.rigged = { frames: [] };
  const btn = page.locator('button[aria-label^="Switch camera"]').first();
  out.rigged.before = await btn.innerText().catch(() => "");
  await btn.click({ timeout: 5000 });
  await page.waitForTimeout(1500);
  out.rigged.after = await btn.innerText().catch(() => "");
  for (let i = 1; i <= 4; i++) {
    const file = path.join(SHOTS, `rigged-follow-${i}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    out.rigged.frames.push(`rigged-follow-${i}.png`);
    await page.waitForTimeout(900);
  }
  out.rigged.canvas = await page.evaluate(() => document.querySelectorAll("canvas").length);
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(__dirname, "probe.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2).slice(0, 5000));
