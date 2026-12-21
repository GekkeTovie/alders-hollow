// Meet na de Sessie B-deploy de live /brain- en /developers-layout op 1440 en 390.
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
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const LAUNCH_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
  "--disable-gpu-sandbox",
  "--no-sandbox",
];

const out = { at: new Date().toISOString(), base: BASE, pages: {}, console: [], pageerrors: [], failed: [] };
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: LAUNCH_ARGS });
try {
  for (const vp of [
    { id: "desktop", width: 1440, height: 900 },
    { id: "mobile", width: 390, height: 844 },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await ctx.newPage();
    page.on("console", (m) => m.type() === "error" && out.console.push(`${vp.id}:${m.text().slice(0, 200)}`));
    page.on("pageerror", (e) => out.pageerrors.push(`${vp.id}:${String(e).slice(0, 200)}`));
    page.on("requestfailed", (r) => out.failed.push(`${vp.id}:${r.url().slice(0, 160)}`));

    await page.goto(`${BASE}/brain`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    out.pages[`brain-${vp.id}`] = await page.evaluate(() => {
      const vis = (el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== "none" && s.visibility !== "hidden" && r.width > 0 && r.height > 0;
      };
      const all = [...document.querySelectorAll("main *, body > div *")].filter(vis);
      const h1 = [...document.querySelectorAll("h1")].filter(vis)[0];
      const cards = all.filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return parseFloat(s.borderTopLeftRadius) >= 8 && r.width >= 200 && r.height >= 80;
      });
      const lefts = cards.map((el) => el.getBoundingClientRect().left);
      const rights = cards.map((el) => el.getBoundingClientRect().right);
      const text = document.body.innerText;
      return {
        h1Left: h1 ? Math.round(h1.getBoundingClientRect().left) : null,
        cardLeft: lefts.length ? Math.round(Math.min(...lefts)) : null,
        cardRight: rights.length ? Math.round(Math.max(...rights)) : null,
        cardCount: cards.length,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        hasLiveWebsocket: text.includes("LIVE WEBSOCKET"),
        hasWaiting: text.includes("Waiting for live signal"),
      };
    });
    await page.screenshot({ path: path.join(SHOTS, `na/brain-${vp.id}-live.png`) });

    await page.goto(`${BASE}/developers`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    out.pages[`developers-${vp.id}`] = await page.evaluate(() => {
      const links = [...document.querySelectorAll("a")].filter((a) => {
        const r = a.getBoundingClientRect();
        const t = (a.textContent || "").trim();
        return r.width > 0 && r.height > 0 && (t.includes("/admin") || t.includes("/map"));
      });
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        touch: links.map((a) => {
          const r = a.getBoundingClientRect();
          return { text: (a.textContent || "").trim().slice(0, 30), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
        }),
      };
    });
    if (vp.id === "mobile") await page.screenshot({ path: path.join(SHOTS, "na/developers-mobile-live.png") });
    await ctx.close();
  }
  fs.writeFileSync(path.join(__dirname, "b-live-verify.json"), JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify(out, null, 2));
} finally {
  await browser.close();
}
