// Live audit voor de reviewronde 21 december 2026.
// Meet elke pagina op 1440x900 en 390x844, maakt screenshots en controleert
// de rigged Alder in de draaiende wereld. Geen wijzigingen aan de app.
// Gebruik: node docs/evidence/review-20261221/audit-live.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");
const SHOTS = path.join(ROOT, "docs/screenshots/review-20261221");
fs.mkdirSync(SHOTS, { recursive: true });

const BASE = "https://alder.tovie.it.com";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const LAUNCH_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
  "--disable-gpu-sandbox",
  "--no-sandbox",
  "--autoplay-policy=no-user-gesture-required",
];
const PAGES = [
  { id: "world", path: "/" },
  { id: "brain", path: "/brain" },
  { id: "memories", path: "/memories" },
  { id: "wants", path: "/wants" },
  { id: "bounties", path: "/bounties" },
  { id: "developers", path: "/developers" },
  { id: "map", path: "/map" },
  { id: "admin", path: "/admin" },
];
const VIEWPORTS = [
  { id: "desktop", width: 1440, height: 900 },
  { id: "mobile", width: 390, height: 844 },
];

const report = {
  generated_at: new Date().toISOString(),
  base: BASE,
  pages: {},
  rigged: {},
  console: [],
  pageerrors: [],
  failed_requests: [],
};

async function measure(page, vp) {
  return page.evaluate((vp) => {
    const vis = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0;
    };
    const all = [...document.querySelectorAll("body *")].filter(vis);
    const overflow = all
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { tag: el.tagName.toLowerCase(), cls: String(el.className || "").slice(0, 80), text: (el.textContent || "").trim().slice(0, 60), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) };
      })
      .filter((r) => r.right > window.innerWidth + 2 || r.left < -2)
      .slice(0, 15);
    const clipped = all
      .filter((el) => /^H[1-3]$/.test(el.tagName) || el.getAttribute("role") === "heading")
      .map((el) => ({ tag: el.tagName, text: (el.textContent || "").trim().slice(0, 70), scrollW: el.scrollWidth, clientW: el.clientWidth, overflowX: getComputedStyle(el).overflowX, box: el.getBoundingClientRect().toJSON() }))
      .filter((h) => h.scrollW > h.clientW + 2 || h.box.right > window.innerWidth + 2);
    const interactive = [...document.querySelectorAll("a[href], button, [role=button], input, select, textarea, summary")].filter(vis);
    const small = interactive
      .map((el) => { const r = el.getBoundingClientRect(); return { text: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 50), w: Math.round(r.width), h: Math.round(r.height), tag: el.tagName.toLowerCase() }; })
      .filter((t) => t.w < 44 || t.h < 44)
      .slice(0, 20);
    const body = document.body.innerText || "";
    const rawActions = [...new Set(body.match(/\b[a-z]+(?:_[a-z]+)+\b/g) || [])].slice(0, 30);
    const anims = document.getAnimations ? document.getAnimations() : [];
    const running = anims.filter((a) => a.playState === "running");
    const headings = [...document.querySelectorAll("h1,h2,h3")].filter(vis).map((h) => h.textContent.trim().replace(/\s+/g, " ").slice(0, 80));
    return {
      viewport: vp,
      title: document.title,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 2,
      headings,
      clippedHeadings: clipped.length,
      clippedHeadingDetail: clipped.slice(0, 5),
      overflow,
      interactiveCount: interactive.length,
      smallTouch: vp.id === "mobile" ? small : [],
      rawSnakeCase: rawActions,
      animationsTotal: anims.length,
      animationsRunning: running.length,
      animationNames: [...new Set(anims.map((a) => a.animationName).filter(Boolean))].slice(0, 25),
      canvas: document.querySelectorAll("canvas").length,
      textSample: body.replace(/\s+/g, " ").slice(0, 700),
      bodyLength: body.length,
    };
  }, vp);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: LAUNCH_ARGS });

for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  for (const p of PAGES) {
    const page = await ctx.newPage();
    const label = `${p.id}-${vp.id}`;
    const cErr = [];
    const rFail = [];
    page.on("console", (m) => { if (m.type() === "error") { cErr.push(m.text().slice(0, 300)); report.console.push({ label, text: m.text().slice(0, 300) }); } });
    page.on("pageerror", (e) => { report.pageerrors.push({ label, text: String(e).slice(0, 300) }); });
    page.on("requestfailed", (r) => { const f = r.failure()?.errorText || ""; if (!f.includes("ERR_ABORTED")) { rFail.push({ url: r.url(), failure: f }); report.failed_requests.push({ label, url: r.url(), failure: f }); } });
    const t0 = Date.now();
    const resp = await page.goto(BASE + p.path, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(p.id === "world" ? 6500 : 3500);
    let m = null;
    try { m = await measure(page, vp); } catch (e) { m = { error: String(e) }; }
    await page.screenshot({ path: path.join(SHOTS, `${label}.png`), fullPage: false }).catch(() => {});
    if (!report.pages[label]) report.pages[label] = {};
    report.pages[label] = { status: resp?.status() ?? null, ms: Date.now() - t0, consoleErrors: cErr, failedRequests: rFail, ...m };
    await page.close();
  }

  // Reduced motion: alleen de pagina's met veel animaties.
  if (vp.id === "desktop") {
    const rm = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce" });
    report.reducedMotion = {};
    for (const p of [{ id: "brain", path: "/brain" }, { id: "wants", path: "/wants" }, { id: "bounties", path: "/bounties" }, { id: "map", path: "/map" }, { id: "admin", path: "/admin" }]) {
      const page = await rm.newPage();
      await page.goto(BASE + p.path, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForTimeout(3000);
      report.reducedMotion[p.id] = await page.evaluate(() => {
        const a = document.getAnimations ? document.getAnimations() : [];
        return { total: a.length, running: a.filter((x) => x.playState === "running").length, names: [...new Set(a.map((x) => x.animationName).filter(Boolean))].slice(0, 15) };
      });
      await page.close();
    }
    await rm.close();
  }
  await ctx.close();
}

// Rigged Alder in de draaiende wereld: laadbewijs, camera volgen, frames.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const glb = [];
  page.on("response", (r) => { if (r.url().includes("alder_rigged.glb")) glb.push({ status: r.status(), url: r.url() }); });
  page.on("console", (m) => { if (m.type() === "error") report.rigged.consoleError = m.text().slice(0, 300); });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(7000);
  report.rigged.glbResponse = glb;
  report.rigged.glLoaded = await page.evaluate(() => [...performance.getEntriesByType("resource")].filter((r) => r.name.includes("alder_rigged")).map((r) => ({ name: r.name.split("/").pop(), transferSize: r.transferSize, duration: Math.round(r.duration) })));
  report.rigged.canvas = await page.evaluate(() => document.querySelectorAll("canvas").length);
  await page.screenshot({ path: path.join(SHOTS, "rigged-firstperson.png"), fullPage: false }).catch(() => {});

  // Wissel de camera naar volgen (C of de camera-knop).
  const camBtn = page.locator('button[aria-label^="Switch camera"], button:has-text("First person"), button:has-text("Follow")').first();
  let camText = "";
  for (let i = 0; i < 3; i++) {
    if (await camBtn.count()) {
      camText = (await camBtn.first().innerText().catch(() => "")) || "";
      await camBtn.first().click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(1800);
    }
  }
  report.rigged.cameraTextAfter = await page.locator('button[aria-label^="Switch camera"]').first().innerText().catch(() => "");
  await page.screenshot({ path: path.join(SHOTS, "rigged-follow-1.png"), fullPage: false }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, "rigged-follow-2.png"), fullPage: false }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, "rigged-follow-3.png"), fullPage: false }).catch(() => {});
  report.rigged.frames = ["rigged-follow-1.png", "rigged-follow-2.png", "rigged-follow-3.png"];
  await ctx.close();
}

await browser.close();
report.summary = {
  pages: Object.keys(report.pages).length,
  consoleErrors: report.console.length,
  pageErrors: report.pageerrors.length,
  failedRequests: report.failed_requests.length,
  overflowPages: Object.entries(report.pages).filter(([, v]) => v.horizontalOverflow).map(([k]) => k),
  clippedHeadingPages: Object.entries(report.pages).filter(([, v]) => v.clippedHeadings > 0).map(([k, v]) => `${k}:${v.clippedHeadings}`),
  mobileSmallTouchPages: Object.entries(report.pages).filter(([k, v]) => k.endsWith("-mobile") && v.smallTouch?.length).map(([k, v]) => `${k}:${v.smallTouch.length}`),
};
fs.writeFileSync(path.join(__dirname, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.summary, null, 2));
