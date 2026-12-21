// Sessie A / A1: lokale verificatie van night-fill, follow-in-kamer en mobiel startbeeld.
// Gebruikt de lokale next dev op 127.0.0.1:3000 en proxyt API-calls naar live, met een gemockte /api/v1/now.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(__dirname, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const LIVE = "https://alder.tovie.it.com";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const LAUNCH_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
  "--disable-gpu-sandbox",
  "--no-sandbox",
];

const liveNow = await (await fetch(LIVE + "/api/v1/now")).json();
const town = JSON.parse(fs.readFileSync("C:/Users/TovieIT/Projects/alders-hollow/apps/server/config/town-layout.json", "utf8"));
const roost = town.locations.find((l) => l.id === "roost");
const out = { generated_at: new Date().toISOString(), notes: {}, screenshots: [] };

function outsideNight() {
  return {
    ...liveNow,
    at: new Date().toISOString(),
    speech: null,
    thought: "The night is quiet and the lanterns are lit.",
    position: { x: roost.position.x, y: 0, z: roost.position.z, location: "roost" },
    interior: null,
    doing: {
      ...liveNow.doing,
      action: null,
      label: "",
      location: "roost",
      mode: "action",
      interaction_action: null,
      room_id: null,
      prop_id: null,
      micro: null,
      progress: 0,
      progress_percent: 0,
      started_at: null,
      ends_at: null,
    },
    world: {
      ...liveNow.world,
      minute: 120,
      clock: "02:00",
      phase: "sleep",
      weather: "overcast",
      weather_kind: "overcast",
      weather_prev: null,
      weather_blend: 1,
      temperature_c: 4,
      sleeping: false,
    },
  };
}

function insideSoundCorner() {
  const base = outsideNight();
  return {
    ...base,
    position: { x: -2.6, y: 0, z: -2.5, location: "sound_corner" },
    interior: { building_id: "sound_corner", name_nl: "Sound Corner", prop_id: "sound_piano" },
    doing: {
      ...base.doing,
      action: "interact_with_prop",
      label: "Plays quiet chords on the piano",
      location: "sound_corner",
      mode: "action",
      interaction_action: "play_piano",
      room_id: "sound_corner",
      prop_id: "sound_piano",
      progress: 0.4,
      progress_percent: 40,
      started_at: new Date(Date.now() - 20000).toISOString(),
      ends_at: new Date(Date.now() + 30000).toISOString(),
    },
    world: { ...base.world, minute: 300, clock: "05:00", phase: "active" },
  };
}

async function setupPage(browser, viewport, mockNow) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/now") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockNow) });
    }
    try {
      const res = await fetch(LIVE + url.pathname + url.search);
      const body = await res.text();
      return route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "application/json", body });
    } catch {
      return route.fulfill({ status: 502, contentType: "application/json", body: "{}" });
    }
  });
  await page.route("**/api/v1/ws", (route) => route.abort());
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  return { ctx, page, errors };
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: LAUNCH_ARGS });

// 1. Nacht buiten, desktop 1440x900
{
  const { ctx, page, errors } = await setupPage(browser, { width: 1440, height: 900 }, outsideNight());
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(SHOTS, "night-first-desktop.png") });
  const before = await page.locator('button[aria-label^="Switch camera"]').first().innerText().catch(() => "");
  await page.locator('button[aria-label^="Switch camera"]').first().click({ force: true });
  await page.waitForTimeout(3000);
  const after = await page.locator('button[aria-label^="Switch camera"]').first().innerText().catch(() => "");
  await page.screenshot({ path: path.join(SHOTS, "night-follow-desktop.png") });
  out.notes.nightDesktop = { before, after, errors };
  out.screenshots.push("night-first-desktop.png", "night-follow-desktop.png");
  await ctx.close();
}

// 2. Mobiel startbeeld 390x844, nacht buiten
{
  const { ctx, page, errors } = await setupPage(browser, { width: 390, height: 844 }, outsideNight());
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(SHOTS, "mobile-start-night.png") });
  out.notes.mobileStart = { errors };
  out.screenshots.push("mobile-start-night.png");
  await ctx.close();
}

// 3. Follow binnen (Sound Corner), desktop 1440x900
{
  const { ctx, page, errors } = await setupPage(browser, { width: 1440, height: 900 }, insideSoundCorner());
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(9000);
  const before = await page.locator('button[aria-label^="Switch camera"]').first().innerText().catch(() => "");
  await page.locator('button[aria-label^="Switch camera"]').first().click({ force: true });
  await page.waitForTimeout(3500);
  const after = await page.locator('button[aria-label^="Switch camera"]').first().innerText().catch(() => "");
  const body = await page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 900));
  const interiorTitle = await page.locator("text=/Alder is here/").count().catch(() => 0);
  await page.screenshot({ path: path.join(SHOTS, "follow-inside-desktop.png") });
  out.notes.followInside = { before, after, interiorTitle, body, errors };
  out.screenshots.push("follow-inside-desktop.png");
  await ctx.close();
}

await browser.close();
fs.writeFileSync(path.join(__dirname, "verify-a1.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out.notes, null, 1).slice(0, 5000));
process.exit(0);
