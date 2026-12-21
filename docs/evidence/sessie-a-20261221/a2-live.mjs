// Sessie A / A2: visuele controle van de Alder-poses en prop-objecten op de lokale productiebuild (zelfde HEAD als live).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(__dirname, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3123";
const LIVE = "https://alder.tovie.it.com";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"];
const liveNow = await (await fetch(LIVE + "/api/v1/now")).json();
const town = JSON.parse(fs.readFileSync("C:/Users/TovieIT/Projects/alders-hollow/apps/server/config/town-layout.json", "utf8"));
const roost = town.locations.find((l) => l.id === "roost");
const out = { base: BASE, at: new Date().toISOString(), shots: [] };
function baseNow(over = {}) {
  return {
    ...liveNow, at: new Date().toISOString(), speech: null, thought: "The night is quiet.",
    position: { x: roost.position.x, y: 0, z: roost.position.z, location: "roost" },
    interior: null,
    doing: { ...liveNow.doing, action: null, label: "", location: "roost", mode: "action", interaction_action: null, room_id: null, prop_id: null, micro: null, progress: 0, progress_percent: 0, started_at: null, ends_at: null },
    world: { ...liveNow.world, minute: 120, clock: "02:00", phase: "sleep", weather: "overcast", weather_kind: "overcast", weather_prev: null, weather_blend: 1, temperature_c: 4, sleeping: false },
    ...over,
  };
}
function withAction(base, action, label, extra = {}) {
  return { ...base, ...extra, doing: { ...base.doing, action: "interact_with_prop", label, mode: "action", interaction_action: action, started_at: new Date(Date.now() - 10000).toISOString(), ends_at: new Date(Date.now() + 40000).toISOString(), progress: 0.3, progress_percent: 30, ...extra.doing } };
}
const scenarios = [
  { id: "read-book", now: withAction(baseNow(), "read_compass", "Reads the compass") },
  { id: "stir-spoon", now: withAction(baseNow(), "stir_cauldron", "Stirs the cauldron") },
  { id: "piano-inside", now: withAction(baseNow({ position: { x: -2.6, y: 0, z: -2.5, location: "sound_corner" }, interior: { building_id: "sound_corner", name_nl: "Sound Corner", prop_id: "sound_piano" }, world: { ...baseNow().world, minute: 300, clock: "05:00", phase: "active" } }), "play_piano", "Plays quiet chords on the piano", { doing: { prop_id: "sound_piano", room_id: "sound_corner", location: "sound_corner" } }) },
  { id: "sleep", now: baseNow({ world: { ...baseNow().world, sleeping: true } }) },
];
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ARGS });
for (const sc of scenarios) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/now") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(sc.now) });
    try { const r = await fetch(LIVE + url.pathname + url.search); return route.fulfill({ status: r.status, contentType: r.headers.get("content-type") ?? "application/json", body: await r.text() }); }
    catch { return route.fulfill({ status: 502, contentType: "application/json", body: "{}" }); }
  });
  await page.route("**/api/v1/ws", (route) => route.abort());
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(SHOTS, `a2-${sc.id}.png`) });
  out.shots.push({ id: sc.id, errors, clip: await page.evaluate(() => document.body.innerText.includes("Log") ? "ok" : "no-log") });
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(__dirname, "a2-live.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
