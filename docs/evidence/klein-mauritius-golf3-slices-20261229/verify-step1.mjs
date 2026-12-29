// Step 1 live proof: movable cup, lantern and hat are real 3D models on desktop and 390px.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIVE = "https://alder.tovie.it.com";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const shots = path.join(__dirname, "screenshots");
fs.mkdirSync(shots, { recursive: true });
const report = { at: new Date().toISOString(), base: LIVE, pages: {}, api: {}, errors: [] };
const failures = [];
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});

async function openPage(id, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failed = [];
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 240));
  });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 240)));
  p.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`.slice(0, 240)));
  const resp = await p.goto(LIVE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(5000);
  return { ctx, p, resp, consoleErrors, pageErrors, failed, id };
}

async function visuals(p) {
  return p.evaluate(() => {
    const state = window.__alderMovableVisuals;
    return Array.isArray(state?.props) ? state.props : [];
  });
}

async function waitFor(check, timeoutMs = 8000, label = "condition") {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeoutMs) {
    try {
      if (await check()) return true;
    } catch (err) {
      last = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  failures.push(`timeout: ${label}${last ? ` (${String(last).slice(0, 120)})` : ""}`);
  return false;
}

async function waitJson(url, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(LIVE + url, { cache: "no-store" });
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return null;
}

function moveBy(propList, id) {
  return propList.find((prop) => prop.id === id) ?? null;
}

function expectVisual(list, id, expected, label) {
  const entry = moveBy(list, id);
  if (!entry) {
    failures.push(`${label}: missing visual ${id}`);
    return null;
  }
  for (const [key, value] of Object.entries(expected)) {
    if (entry[key] !== value) failures.push(`${label}: ${id}.${key} expected ${value}, got ${entry[key]}`);
  }
  if (expected.attachedTo !== "alder" && !entry.visible) failures.push(`${label}: ${id} is not visible`);
  return entry;
}

// Desktop 1440x900.
{
  const page = await openPage("desktop", { width: 1440, height: 900 });
  const { p, resp, consoleErrors, pageErrors, failed } = page;
  await p.waitForSelector('[data-testid="hands-panel"]', { timeout: 15000 });
  await waitFor(async () => (await visuals(p)).length === 3, 10000, "desktop three visible props");
  const initial = await visuals(p);
  report.pages.desktop = { status: resp?.status() ?? null, initial };
  if ((resp?.status() ?? 0) !== 200) failures.push("desktop status");
  for (const [id, model] of [
    ["item:brass_cup", "cup"],
    ["item:paper_lantern", "lantern"],
    ["hat:spare", "hat"],
  ]) {
    expectVisual(initial, id, { model, anchor: "ground", attachedTo: "ground" }, "desktop initial");
  }

  await p.locator('[data-testid="hands-pickup-item:brass_cup"]').click();
  await waitFor(
    async () => moveBy(await visuals(p), "item:brass_cup")?.anchor === "left-hand",
    10000,
    "desktop cup in left hand",
  );
  const cupHeld = expectVisual(await visuals(p), "item:brass_cup", { model: "cup", anchor: "left-hand", attachedTo: "alder" }, "desktop cup held");
  report.pages.desktop.cupHeld = cupHeld;

  await p.locator('[data-testid="hands-pickup-item:paper_lantern"]').click();
  await waitFor(
    async () => moveBy(await visuals(p), "item:paper_lantern")?.anchor === "right-hand",
    10000,
    "desktop lantern in right hand",
  );
  const lanternHeld = expectVisual(await visuals(p), "item:paper_lantern", { model: "lantern", anchor: "right-hand", attachedTo: "alder" }, "desktop lantern held");
  report.pages.desktop.lanternHeld = lanternHeld;

  await p.locator('[data-testid="hands-place-left"]').click();
  await waitFor(async () => moveBy(await visuals(p), "item:brass_cup")?.anchor === "ground", 10000, "desktop cup placed");
  const cupPlaced = expectVisual(await visuals(p), "item:brass_cup", { model: "cup", anchor: "ground", attachedTo: "ground" }, "desktop cup placed");
  const propsAfterPlace = await waitJson("/api/v1/world/props");
  const cupState = (propsAfterPlace?.props ?? []).find((prop) => prop.id === "item:brass_cup")?.state;
  report.pages.desktop.cupPlaced = { visual: cupPlaced, state: cupState };
  if (cupState && cupPlaced && (Math.abs(cupPlaced.position.x - cupState.x) > 0.05 || Math.abs(cupPlaced.position.z - cupState.z) > 0.05)) {
    failures.push("desktop placed cup visual does not match world_props_state x/z");
  }

  await p.locator('[data-testid="hands-pickup-hat:spare"]').click();
  await waitFor(async () => moveBy(await visuals(p), "hat:spare")?.anchor === "left-hand", 10000, "desktop hat in left hand");
  await p.locator('[data-testid="hands-put-hat"]').click();
  await waitFor(async () => moveBy(await visuals(p), "hat:spare")?.anchor === "alder-head", 10000, "desktop hat on Alder head");
  const hatOn = expectVisual(await visuals(p), "hat:spare", { model: "hat", anchor: "alder-head", attachedTo: "alder" }, "desktop hat on Alder");
  report.pages.desktop.hatOnAlder = hatOn;
  const shot = path.join(shots, "step1-home-desktop.png");
  await p.screenshot({ path: shot });
  report.pages.desktop.screenshot = shot;

  await p.locator('[data-testid="hands-take-hat"]').click();
  await waitFor(async () => moveBy(await visuals(p), "hat:spare")?.anchor === "left-hand", 8000, "desktop hat in hand again");
  const visitorId = await p.evaluate(() => window.sessionStorage.getItem("alder.visitor_id"));
  report.pages.desktop.consoleErrors = consoleErrors;
  report.pages.desktop.pageErrors = pageErrors;
  report.pages.desktop.failed = failed;
  if (consoleErrors.length || pageErrors.length) failures.push("desktop console/page errors");
  if (failed.length) failures.push("desktop failed requests");
  await page.ctx.close();
  await waitFor(
    async () => {
      const v = await waitJson(`/api/v1/hands/${encodeURIComponent(visitorId ?? "")}`);
      return Boolean(v && !v.hands?.left && !v.hands?.right);
    },
    10000,
    "desktop disconnect drops hands",
  );
}

// Mobile 390px.
{
  const page = await openPage("mobile", { width: 390, height: 844 });
  const { p, resp, consoleErrors, pageErrors, failed } = page;
  await p.waitForSelector('[data-testid="mobile-hands-button"]', { timeout: 15000 });
  await waitFor(async () => (await visuals(p)).length === 3, 10000, "mobile three visible props");
  const initial = await visuals(p);
  report.pages.mobile = { status: resp?.status() ?? null, initial };
  if ((resp?.status() ?? 0) !== 200) failures.push("mobile status");
  const overflowX = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  report.pages.mobile.overflowX = overflowX;
  if (overflowX) failures.push("mobile overflowX");
  for (const [id, model] of [
    ["item:brass_cup", "cup"],
    ["item:paper_lantern", "lantern"],
    ["hat:spare", "hat"],
  ]) {
    expectVisual(initial, id, { model, anchor: "ground" }, "mobile initial");
  }

  await p.locator('[data-testid="mobile-hands-button"]').click();
  await p.waitForSelector('[data-testid="mobile-hands-panel"]', { timeout: 8000 });
  await p.locator('[data-testid="mobile-hands-pickup-item:brass_cup"]').click();
  await waitFor(async () => moveBy(await visuals(p), "item:brass_cup")?.anchor === "left-hand", 10000, "mobile cup in left hand");
  const held = expectVisual(await visuals(p), "item:brass_cup", { model: "cup", anchor: "left-hand", attachedTo: "alder" }, "mobile cup held");
  report.pages.mobile.cupHeld = held;
  const shot = path.join(shots, "step1-home-390.png");
  await p.screenshot({ path: shot });
  report.pages.mobile.screenshot = shot;
  await p.locator('[data-testid="mobile-hands-place-left"]').click();
  await waitFor(async () => moveBy(await visuals(p), "item:brass_cup")?.anchor === "ground", 10000, "mobile cup placed");
  report.pages.mobile.cupPlaced = expectVisual(await visuals(p), "item:brass_cup", { model: "cup", anchor: "ground", attachedTo: "ground" }, "mobile cup placed");
  report.pages.mobile.consoleErrors = consoleErrors;
  report.pages.mobile.pageErrors = pageErrors;
  report.pages.mobile.failed = failed;
  if (consoleErrors.length || pageErrors.length) failures.push("mobile console/page errors");
  if (failed.length) failures.push("mobile failed requests");
  await page.ctx.close();
}

// Orbit view of the Roost with resting props visible in the scene (desktop).
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 240));
  });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 240)));
  const resp = await p.goto(LIVE + "/?debugLocation=roost", { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(6000);
  const viewVisuals = await visuals(p);
  const shot = path.join(shots, "step1-roost-props.png");
  await p.screenshot({ path: shot });
  report.pages.roostView = { status: resp?.status() ?? null, visuals: viewVisuals, screenshot: shot, consoleErrors, pageErrors };
  if ((resp?.status() ?? 0) !== 200) failures.push("roost view status");
  if (consoleErrors.length || pageErrors.length) failures.push("roost view console/page errors");
  if (viewVisuals.length !== 3) failures.push("roost view visuals missing");
  await ctx.close();
}

await browser.close();
report.failures = failures;
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "step1-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
