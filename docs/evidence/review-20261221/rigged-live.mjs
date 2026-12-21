// Live bewijs rigged Alder in de draaiende wereld: follow-modus, opeenvolgende frames en bewegingsdata.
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
const out = { frames: [], samples: [], glb: [] };
async function now() {
  const r = await fetch(BASE + "/api/v1/now");
  const j = await r.json();
  return { at: j.at, action: j.doing?.action, label: j.doing?.label, location: j.position?.location, interior: j.interior, pos: j.position, clock: j.world?.clock };
}
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
page.on("response", (r) => { if (r.url().includes("alder_rigged.glb")) out.glb.push(r.status()); });
await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(5500);
const btn = page.locator('button[aria-label^="Switch camera"]').first();
out.before = await btn.innerText().catch(() => "");
await btn.click({ timeout: 8000, force: true });
await page.waitForTimeout(1200);
out.after = await btn.innerText().catch(() => "");
out.state_at_start = await now();
const label0 = out.state_at_start?.label || "";
for (let i = 1; i <= 5; i++) {
  const name = `rigged-live-${i}.png`;
  await page.screenshot({ path: path.join(SHOTS, name) }).catch(() => {});
  out.frames.push(name);
  out.samples.push(await now());
  await page.waitForTimeout(1100);
}
out.hud = await page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 260));
await ctx.close();
await browser.close();
fs.writeFileSync(path.join(__dirname, "rigged-live.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1).slice(0, 3500));
