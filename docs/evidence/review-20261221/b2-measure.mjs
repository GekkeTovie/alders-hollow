import { chromium } from "file:///C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core/index.mjs";
import fs from "node:fs";

const BASE = "http://127.0.0.1:3210";
const OUT = "C:/Users/TovieIT/Projects/alders-hollow/docs/screenshots/review-20261221/na";
const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const browser = await chromium.launch({
  executablePath: chrome,
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});

async function viewport(w, h) {
  return browser.newContext({ viewport: { width: w, height: h } });
}

async function measureBrain(ctx, w, h, name) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${BASE}/brain`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const data = await page.evaluate(() => {
    const vw = window.innerWidth;
    const rects = (sel) => Array.from(document.querySelectorAll(sel)).map((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10, top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), text: (el.textContent || "").trim().slice(0, 40) };
    });
    const h1 = rects("h1");
    const panels = rects("[data-testid='brain-mri-board'] .panel, [data-testid='brain-mri-board'] section, [data-testid='brain-mri-board'] [data-testid='brain-atlas']");
    const left = Math.min(...h1.map((r) => r.left), ...panels.map((r) => r.left));
    const right = Math.max(...h1.map((r) => r.right), ...panels.map((r) => r.right));
    const transport = document.querySelector("[data-testid='brain-transport']")?.textContent?.trim() ?? null;
    const headerText = document.querySelector("header")?.innerText?.replace(/\s+/g, " ").trim() ?? "";
    return {
      vw,
      h1,
      panelCount: panels.length,
      minLeft: left,
      maxRight: right,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      transport,
      headerText,
    };
  });
  await page.screenshot({ path: `${OUT}/${name}`, fullPage: false });
  await page.close();
  return { ...data, errors };
}

async function measureDevelopers(ctx) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${BASE}/developers`, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const data = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll("a[href='/admin'], a[href='/map']")).map((el) => {
      const r = el.getBoundingClientRect();
      return { href: el.getAttribute("href"), width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 };
    });
    return {
      links,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  await page.screenshot({ path: `${OUT}/developers-mobile-na.png` });
  await page.close();
  return { ...data, errors };
}

const results = {};
const dctx = await viewport(1440, 900);
results.brainDesktop = await measureBrain(dctx, 1440, 900, "brain-desktop-na.png");
await dctx.close();
const mctx = await viewport(390, 844);
results.brainMobile = await measureBrain(mctx, 390, 844, "brain-mobile-na.png");
await mctx.close();
const mctx2 = await viewport(390, 844);
results.developersMobile = await measureDevelopers(mctx2);
await mctx2.close();
await browser.close();
fs.writeFileSync("C:/Users/TovieIT/Projects/alders-hollow/docs/evidence/review-20261221/b2-measure.json", JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
