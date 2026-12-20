// Live verificatie van de nieuwe TRELLIS-props in de draaiende game.
// Gebruik: node docs/evidence/alder-vervolg-20261220/verify-live.mjs [--base=https://alder.tovie.it.com]
// Schrijft report.json en screenshots/ naast dit script. Geen wijzigingen aan de app.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(__dirname, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

const argBase = process.argv.find((a) => a.startsWith("--base="));
const BASE = (argBase ? argBase.slice("--base=".length) : "https://alder.tovie.it.com").replace(/\/$/, "");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const LAUNCH_ARGS = [
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
  "--disable-gpu-sandbox",
  "--no-sandbox",
];

const NEW_PROPS = [
  "easel",
  "art_wall",
  "drawing_table",
  "canvas_stack",
  "inkwell_set",
  "kalimba",
  "handpan",
  "frame_drum",
  "glockenspiel",
  "ocarina",
  "harp",
  "bookcase",
  "reading_desk",
  "owl_library",
];

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 },
];

const report = {
  generated_at: new Date().toISOString(),
  base: BASE,
  new_props_expected: NEW_PROPS,
  api: { layout_status: null, interiors_status: null, rooms: [], props: {}, missing_props: [] },
  checks: [],
  screenshots: [],
  browser: { console_errors: [], page_errors: [], failed_requests: [] },
  summary: { pass: 0, fail: 0 },
};

function check(name, pass, detail = "") {
  report.checks.push({ name, pass: Boolean(pass), detail: String(detail) });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

function watchPage(page, label) {
  page.on("console", (m) => {
    if (m.type() === "error") report.browser.console_errors.push({ label, text: m.text().slice(0, 400) });
  });
  page.on("pageerror", (e) => report.browser.page_errors.push({ label, text: String(e).slice(0, 400) }));
  page.on("requestfailed", (r) => {
    const failure = r.failure()?.errorText ?? "";
    if (!failure.includes("ERR_ABORTED")) {
      report.browser.failed_requests.push({ label, url: r.url(), failure });
    }
  });
}

async function getJson(pathname) {
  const res = await fetch(BASE + pathname, { redirect: "manual" });
  let body = null;
  const text = await res.text();
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: res.status, body, text };
}

function assetForProp(prop) {
  // Alleen echte TRELLIS-assets tellen: het modelpad assets/trellis/<id>.glb of
  // een decor-entry met precies die assetnaam. Oude procedurele props zoals
  // atelier_drawing_table (assets/models/interiors/...) tellen niet mee.
  const model = String(prop.model ?? prop.asset ?? "");
  const m = model.match(/assets\/trellis\/([a-z0-9_]+)\.glb$/);
  if (m && NEW_PROPS.includes(m[1])) return m[1];
  const id = String(prop.id ?? prop.asset ?? "");
  if (NEW_PROPS.includes(id)) return id;
  return null;
}

function room_new_props(room) {
  const found = new Map();
  for (const prop of room.props ?? []) {
    const asset = assetForProp(prop);
    if (!asset || !NEW_PROPS.includes(asset)) continue;
    found.set(asset, {
      asset,
      prop_id: prop.id,
      model: prop.model ?? null,
      has_collider: Boolean(prop.collider) && !prop.walkable,
      interactions: Array.isArray(prop.interactions) ? prop.interactions.map((i) => i.action ?? i.label) : [],
      interact_point: prop.interact_point ?? null,
      position: prop.position ?? null,
      placement: "prop",
    });
  }
  for (const decor of room.decor ?? []) {
    const asset = String(decor.asset ?? "");
    if (!NEW_PROPS.includes(asset)) continue;
    found.set(asset, {
      asset,
      prop_id: `decor:${decor.id}`,
      model: `assets/trellis/${asset}.glb`,
      has_collider: Boolean(decor.collider),
      interactions: [],
      interact_point: null,
      position: decor.position ?? null,
      placement: "decor",
    });
  }
  return [...found.values()];
}

function buildMockNow(baseNow, room) {
  // De eerste-persoonscamera spawnt 5,5 m achter Alder op theta = 0.62. Zo valt
  // de speler pal op het deurportaal en wordt de kamer automatisch betreden.
  const offsetX = Math.sin(0.62) * 5.5;
  const offsetZ = Math.cos(0.62) * 5.5;
  return {
    ...baseNow,
    at: baseNow.at,
    position: {
      x: room.outside_door.x - offsetX,
      y: 0,
      z: room.outside_door.z - offsetZ,
      location: room.location_id ?? room.building_id,
    },
    doing: {
      ...(baseNow.doing ?? {}),
      action: "idle_micro",
      label: "Standing at the door",
      location: room.location_id ?? room.building_id,
      mode: null,
      room_id: null,
      prop_id: null,
    },
    interior: null,
    world: {
      ...(baseNow.world ?? {}),
      sleeping: false,
      phase: "night",
      clock: "22:00",
      minute: 1320,
    },
  };
}

async function enterRoomShot(browser, room, viewport, baseNow) {
  const label = `${room.building_id}:${viewport.name}`;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    locale: "nl-NL",
  });
  await context.addInitScript(() => {
    class FakeWebSocket {
      constructor() {
        setTimeout(() => this.onopen && this.onopen({}), 10);
      }
      close() {}
      send() {}
      addEventListener() {}
      removeEventListener() {}
    }
    class FakeEventSource {
      constructor() {
        setTimeout(() => this.onopen && this.onopen({}), 10);
      }
      close() {}
      addEventListener() {}
      removeEventListener() {}
    }
    window.WebSocket = FakeWebSocket;
    window.EventSource = FakeEventSource;
  });
  const mock = buildMockNow(baseNow, room);
  await context.route("**/api/v1/now", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mock) }),
  );
  const page = await context.newPage();
  watchPage(page, label);
  const glbs = new Map();
  page.on("response", (res) => {
    const m = res.url().match(/\/assets\/trellis\/([a-z0-9_]+)\.glb(?:\?|$)/);
    if (m) glbs.set(m[1], res.status());
  });

  const result = {
    room: room.building_id,
    viewport: viewport.name,
    entered: false,
    screenshot: null,
    overflow: null,
    hud_text: "",
    glb_loaded: {},
    props_loaded: [],
    props_missing_glb: [],
  };
  try {
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForSelector("canvas", { timeout: 45000 });
    try {
      // De binnen-HUD is een absolute div met zIndex 26; de tekst wisselt per
      // kamer (deurregel of "<prop> — <actie> [E]" als Alder bij een prop staat).
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll("div")].some((el) => {
            const s = el.style;
            return (
              s &&
              s.zIndex === "26" &&
              s.display !== "none" &&
              /Walk to the door|\[E\]/i.test(el.textContent ?? "")
            );
          }),
        { timeout: 25000 },
      );
      result.entered = true;
    } catch {
      result.entered = false;
    }
    // Wacht tot de kamer-GLB's en decor geladen zijn.
    await page.waitForTimeout(result.entered ? 6000 : 1500);
    const shotName = `${room.building_id}-${viewport.name}.png`;
    await page.screenshot({ path: path.join(SHOTS, shotName) });
    result.screenshot = `screenshots/${shotName}`;
    report.screenshots.push(result.screenshot);
    result.overflow = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
    result.hud_text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 500));
    result.glb_loaded = Object.fromEntries([...glbs.entries()].sort());
    const expected = room_new_props(room);
    for (const prop of expected) {
      const status = glbs.get(prop.asset);
      result.glb_loaded[prop.asset] = status ?? result.glb_loaded[prop.asset] ?? null;
      if (status === 200) result.props_loaded.push(prop.asset);
      else result.props_missing_glb.push({ asset: prop.asset, prop_id: prop.prop_id, status: status ?? null });
    }
  } catch (e) {
    result.error = String(e).slice(0, 300);
  } finally {
    await context.close().catch(() => {});
  }
  return result;
}

async function artWallCheck(browser, viewport, artifacts) {
  const label = `artwall:${viewport.name}`;
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    locale: "nl-NL",
  });
  const page = await context.newPage();
  watchPage(page, label);
  const result = { viewport: viewport.name, opened: false, drawing_viewer: null, music_viewer: null, overflow: null, screenshots: [] };
  try {
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForSelector("canvas", { timeout: 45000 });
    await page.waitForTimeout(5000);
    let openBtn = page.getByRole("button", { name: /^Drawings & creations/ }).first();
    if ((await page.getByRole("button", { name: /^Drawings & creations/ }).count()) === 0) {
      // Op 390 px state de knop in het Menu-paneel van de mobiele balk.
      const menuBtn = page.getByRole("button", { name: /^Menu$/ }).first();
      if (await menuBtn.count()) {
        await menuBtn.click({ timeout: 10000 });
        await page.waitForTimeout(700);
        openBtn = page.getByRole("button", { name: /^Drawings & creations/ }).first();
      }
    }
    await openBtn.click({ timeout: 15000 });
    await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
    result.opened = true;
    await page.waitForTimeout(1200);

    const latestDrawing = artifacts.drawings[0] ?? null;
    if (latestDrawing) {
      const viewBtn = page.getByRole("button", { name: /^View Drawing:/ }).first();
      if (await viewBtn.count()) {
        await viewBtn.scrollIntoViewIfNeeded().catch(() => {});
        await viewBtn.click({ timeout: 10000, force: true });
        await page.waitForTimeout(1800);
        const dialogText = await page.locator('[role="dialog"]').first().innerText();
        result.drawing_viewer = {
          expected_title: latestDrawing.title,
          title_shown: dialogText.includes(latestDrawing.title) || dialogText.includes(latestDrawing.title.replace(/^Schets:\s*/i, "")),
          text: dialogText.replace(/\s+/g, " ").slice(0, 350),
        };
        const shot = `artwall-drawing-${viewport.name}.png`;
        await page.screenshot({ path: path.join(SHOTS, shot) });
        result.screenshots.push(`screenshots/${shot}`);
        report.screenshots.push(`screenshots/${shot}`);
        const closeBtn = page.getByRole("button", { name: "Close work" }).first();
        if (await closeBtn.count()) await closeBtn.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(600);
      }
    }
    const latestMusic = artifacts.music[0] ?? null;
    if (latestMusic) {
      const musicBtn = page.getByRole("button", { name: /^View Sound patch:/ }).first();
      if (await musicBtn.count()) {
        await musicBtn.scrollIntoViewIfNeeded().catch(() => {});
        await musicBtn.click({ timeout: 10000, force: true });
        await page.waitForTimeout(1800);
        const dialogText = await page.locator('[role="dialog"]').first().innerText();
        result.music_viewer = {
          expected_title: latestMusic.title,
          title_shown: dialogText.includes(latestMusic.title),
          has_bpm: /bpm/i.test(dialogText),
          has_play: /\bPlay\b/.test(dialogText),
          instruments: (dialogText.match(/piano|kalimba|handpan|ocarina|frame drum|glockenspiel|harp/gi) ?? []).slice(0, 6),
          text: dialogText.replace(/\s+/g, " ").slice(0, 350),
        };
        const shot = `artwall-music-${viewport.name}.png`;
        await page.screenshot({ path: path.join(SHOTS, shot) });
        result.screenshots.push(`screenshots/${shot}`);
        report.screenshots.push(`screenshots/${shot}`);
      }
    }
    result.overflow = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));
  } catch (e) {
    result.error = String(e).slice(0, 300);
  } finally {
    await context.close().catch(() => {});
  }
  return result;
}

async function main() {
  // 1. API-controle: welke nieuwe props staan in de live roomconfiguratie?
  const layout = await getJson("/api/v1/world/layout");
  const interiorsProbe = await getJson("/api/v1/interiors");
  report.api.layout_status = layout.status;
  report.api.interiors_status = interiorsProbe.status;
  check("/api/v1/world/layout 200", layout.status === 200 && Boolean(layout.body?.interiors), `status ${layout.status}`);

  const rooms = Array.isArray(layout.body?.interiors) ? layout.body.interiors : [];
  report.api.rooms = rooms.map((r) => ({
    building_id: r.building_id,
    name_nl: r.name_nl,
    props: (r.props ?? []).length,
    new_props: room_new_props(r).map((p) => p.asset),
  }));
  for (const room of rooms) {
    for (const prop of room_new_props(room)) {
      const entry = report.api.props[prop.asset] ?? { asset: prop.asset, rooms: [] };
      entry.rooms.push({ building_id: room.building_id, ...prop });
      report.api.props[prop.asset] = entry;
    }
  }
  for (const asset of NEW_PROPS) {
    const entry = report.api.props[asset];
    if (!entry) report.api.missing_props.push(asset);
    check(`API prop ${asset}`, Boolean(entry), entry ? `in ${entry.rooms.map((r) => r.building_id).join(", ")}; collider=${entry.rooms.every((r) => r.has_collider)}; interactions=${entry.rooms.map((r) => r.interactions.join("/")).join(",")}` : "niet in /api/v1/world/layout");
    if (entry) {
      const withCollider = entry.rooms.filter((r) => r.has_collider);
      const withInteract = entry.rooms.filter((r) => r.interactions.length > 0 && r.interact_point);
      check(`prop ${asset} heeft collision`, withCollider.length === entry.rooms.length, `${withCollider.length}/${entry.rooms.length}`);
      const decorOnly = entry.rooms.every((r) => r.placement === "decor");
      check(`prop ${asset} heeft interactiepunt`, withInteract.length > 0, decorOnly ? "alleen decor (geen interactie)" : `${withInteract.length}/${entry.rooms.length} met interactie`);
    }
  }

  // 2. Browsercontrole op de live build.
  const now = await getJson("/api/v1/now");
  const arts = await getJson("/api/v1/artifacts?limit=80");
  const items = Array.isArray(arts.body?.items) ? arts.body.items : Array.isArray(arts.body) ? arts.body : [];
  const artifacts = {
    drawings: items.filter((a) => a.kind === "drawing").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
    music: items.filter((a) => a.kind === "music_patch").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
  };
  report.api.artifacts = { drawings: artifacts.drawings.length, music: artifacts.music.length, latest_drawing: artifacts.drawings[0]?.title ?? null, latest_music: artifacts.music[0]?.title ?? null };

  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: LAUNCH_ARGS });
  const roomResults = [];
  const artResults = [];
  try {
    const roomsWithNew = rooms.filter((r) => room_new_props(r).length > 0);
    const argRooms = process.argv.find((a) => a.startsWith("--rooms="));
    const onlyRooms = argRooms ? argRooms.slice("--rooms=".length).split(",") : null;
    let targetRooms = roomsWithNew.length > 0
      ? roomsWithNew
      : rooms.filter((r) => ["atelier", "sound_corner", "roost", "archive"].includes(r.building_id));
    if (onlyRooms) targetRooms = rooms.filter((r) => onlyRooms.includes(r.building_id));
    report.browser.target_rooms = targetRooms.map((r) => r.building_id);

    for (const viewport of VIEWPORTS) {
      for (const room of targetRooms) {
        const res = await enterRoomShot(browser, room, viewport, now.body);
        roomResults.push(res);
        check(`kamer ${room.building_id} (${viewport.name}) betreden`, res.entered, res.error ?? res.hud_text.slice(0, 80));
        check(`kamer ${room.building_id} (${viewport.name}) geen overloop`, res.overflow && !res.overflow.overflow, JSON.stringify(res.overflow));
        const expected = room_new_props(room).map((p) => p.asset);
        if (expected.length > 0) {
          check(
            `kamer ${room.building_id} (${viewport.name}) nieuwe props geladen`,
            res.props_missing_glb.length === 0 && res.props_loaded.length === expected.length,
            `geladen ${res.props_loaded.join(",") || "geen"}; ontbreekt ${res.props_missing_glb.map((m) => `${m.asset}:${m.status ?? "geen request"}`).join(",") || "niets"}`,
          );
        } else {
          check(`kamer ${room.building_id} (${viewport.name}) nieuwe props geladen`, false, "geen nieuwe props in deze kamer volgens API");
        }
      }
      const art = await artWallCheck(browser, viewport, artifacts);
      artResults.push(art);
      check(`Art Wall (${viewport.name}) opent`, art.opened, art.error ?? "");
      if (art.drawing_viewer) {
        check(`Art Wall tekening (${viewport.name})`, art.drawing_viewer.title_shown, art.drawing_viewer.expected_title);
      } else {
        check(`Art Wall tekening (${viewport.name})`, false, "geen tekening-viewer gevonden");
      }
      if (art.music_viewer) {
        check(`Art Wall muziek (${viewport.name})`, art.music_viewer.title_shown && art.music_viewer.has_bpm && art.music_viewer.has_play, JSON.stringify({ title: art.music_viewer.title_shown, bpm: art.music_viewer.has_bpm, play: art.music_viewer.has_play, instruments: art.music_viewer.instruments }));
      } else {
        check(`Art Wall muziek (${viewport.name})`, false, "geen muziek-viewer gevonden");
      }
      check(`Art Wall (${viewport.name}) geen overloop`, Boolean(art.overflow && !art.overflow.overflow), JSON.stringify(art.overflow));
    }
  } finally {
    await browser.close().catch(() => {});
  }
  report.rooms = roomResults;
  report.artwall = artResults;

  check("geen page errors", report.browser.page_errors.length === 0, `${report.browser.page_errors.length} fouten`);
  const unexpectedConsole = report.browser.console_errors.filter((e) => !/Failed to load resource|404|net::ERR/i.test(e.text));
  check("geen onverwachte console errors", unexpectedConsole.length === 0, `${unexpectedConsole.length} van ${report.browser.console_errors.length}`);

  report.summary.pass = report.checks.filter((c) => c.pass).length;
  report.summary.fail = report.checks.filter((c) => !c.pass).length;
  fs.writeFileSync(path.join(__dirname, "report.json"), JSON.stringify(report, null, 2));
  console.log(`SUMMARY ${report.summary.pass}/${report.summary.pass + report.summary.fail} pass, ${report.summary.fail} fail`);
  console.log(`REPORT ${path.join(__dirname, "report.json")}`);
  process.exitCode = report.summary.fail > 0 ? 1 : 0;
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exitCode = 1;
});
