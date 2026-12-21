// Live controle: wacht tot Alder echt binnen is en klikt daarna op de live site op Follow Alder.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIVE = "https://alder.tovie.it.com";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const out = { started: new Date().toISOString(), waited_for: null, result: null };
let inside = null;
const deadline = Date.now() + 210000;
while (Date.now() < deadline) {
  const now = await (await fetch(LIVE + "/api/v1/now")).json();
  if (now.interior && now.doing?.mode !== "sleep") { inside = now; break; }
  await new Promise((r) => setTimeout(r, 5000));
}
out.waited_for = inside ? { at: inside.at, interior: inside.interior, action: inside.doing?.action, label: inside.doing?.label, mode: inside.doing?.mode } : { timeout: true };
if (inside) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  await page.goto(LIVE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(8000);
  const before = await page.locator('button[aria-label^="Switch camera"]').first().innerText().catch(() => "");
  await page.locator('button[aria-label^="Switch camera"]').first().click({ force: true });
  await page.waitForTimeout(4500);
  const after = await page.locator('button[aria-label^="Switch camera"]').first().innerText().catch(() => "");
  const body = await page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 500));
  const title = await page.locator("text=/ALDER IS HERE|Alder is here/").count().catch(() => 0);
  await page.screenshot({ path: path.join(__dirname, "screenshots", "live-follow-inside.png") });
  out.result = { before, after, title, errors, body };
  await browser.close();
}
fs.writeFileSync(path.join(__dirname, "live-follow.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1).slice(0, 2500));
process.exit(0);
