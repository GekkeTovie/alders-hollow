// Live check for Golf 3 two hands and testbounty 4 close on https://alder.tovie.it.com.
// Uses real browser actions on desktop and 390px; captures console/page errors and API state.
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
const report = { at: new Date().toISOString(), base: LIVE, pages: {}, api: {}, browser: {}, disconnect: {}, errors: [] };
const failures = [];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});

async function openPage(id, url, viewport, waitMs = 4000) {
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
  const resp = await p.goto(LIVE + url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(waitMs);
  return { ctx, p, resp, consoleErrors, pageErrors, failed };
}

async function snapshot(p) {
  return p.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const text = document.body.innerText.replace(/\s+/g, " ").trim();
    const testIdCount = (prefix) => document.querySelectorAll(`[data-testid^="${prefix}"]`).length;
    return {
      title: document.title,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      textSample: text.slice(0, 1200),
      handsPanel: Boolean(document.querySelector('[data-testid="hands-panel"]')),
      handsProps: document.querySelectorAll('[data-testid="hands-panel"] [data-testid^="hands-prop-"]').length,
      mobileHandsButton: Boolean(document.querySelector('[data-testid="mobile-hands-button"]')),
      mobileHandsPanel: Boolean(document.querySelector('[data-testid="mobile-hands-panel"]')),
      mobileHandsProps: document.querySelectorAll('[data-testid="mobile-hands-panel"] [data-testid^="mobile-hands-prop-"]').length,
      mapPropMarkers: [...document.querySelectorAll('[data-testid="map-prop-layer"] button')].filter(visible).length,
      mapPropList: document.querySelectorAll('[data-testid="map-prop-list"] > li').length,
      mapHasHat: Boolean(document.querySelector('[data-testid="map-prop-hat:spare"]')),
      mapHasCup: Boolean(document.querySelector('[data-testid="map-prop-item:brass_cup"]')),
      mapHasLantern: Boolean(document.querySelector('[data-testid="map-prop-item:paper_lantern"]')),
      rewardNodes: testIdCount("bounty-reward-"),
    };
  });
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

async function waitFor(check, timeoutMs = 8000, label = "condition") {
  const start = Date.now();
  let lastError = null;
  while (Date.now() - start < timeoutMs) {
    try {
      if (await check()) return true;
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  failures.push(`timeout: ${label}${lastError ? ` (${String(lastError).slice(0, 120)})` : ""}`);
  return false;
}

// API baseline before browser actions.
{
  const bounties = await waitJson("/api/v1/bounties");
  const items = bounties?.items ?? [];
  const testbounty = items.find((b) => b.id === 4);
  report.api.bounties = {
    testbounty: testbounty ? { id: 4, status: testbounty.status } : null,
    starters: items.filter((b) => b.id >= 1 && b.id <= 3).map((b) => ({ id: b.id, status: b.status })),
  };
  if (testbounty?.status !== "closed") failures.push("testbounty 4 is not closed live");
  if (![1, 2, 3].every((id) => items.find((b) => b.id === id)?.status === "open")) failures.push("starter bounties not all open");

  const props = await waitJson("/api/v1/world/props");
  const propItems = props?.props ?? [];
  const movable = propItems.filter((p) => p.kind === "item" || p.kind === "hat");
  report.api.worldProps = {
    count: propItems.length,
    movable: movable.map((p) => ({ id: p.id, kind: p.kind, label: p.label, state: p.state })),
  };
  if (movable.length !== 3) failures.push(`expected 3 movable props live, got ${movable.length}`);
  if (!movable.some((p) => p.kind === "hat")) failures.push("no hat prop live");

  const hands = await waitJson("/api/v1/hands/Evidence%20Viewer");
  report.api.handsView = {
    status: hands ? 200 : null,
    visitor_id: hands?.visitor_id ?? null,
    hands: hands?.hands ?? null,
    hat_on_alder: hands?.hat_on_alder ?? null,
    movable_count: hands?.movable_props?.length ?? null,
  };
  if (hands?.visitor_id !== "Evidence Viewer" || hands?.movable_props?.length !== 3) failures.push("hands view missing live");

  const notHeld = await fetch(LIVE + "/api/v1/hands/Evidence%20Viewer/place", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hand: "left", x: 1, z: -25 }),
  });
  const notHeldBody = await notHeld.json().catch(() => ({}));
  report.api.placeEmptyHand = { status: notHeld.status, code: notHeldBody?.error?.code ?? null };
  if (notHeld.status !== 409 || notHeldBody?.error?.code !== "NOT_HELD") failures.push("place empty hand expected 409 NOT_HELD");
}

// Home desktop: pick up, two hands full, place, hat on/off, disconnect drop.
{
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage("home-desktop", "/", { width: 1440, height: 900 }, 5000);
  await p.waitForSelector('[data-testid="hands-panel"]', { timeout: 15000 });
  await waitFor(
    async () => (await p.locator('[data-testid="hands-panel"] [data-testid^="hands-prop-"]').count()) === 3,
    8000,
    "desktop movable props list",
  );
  const initial = await snapshot(p);
  const actions = [];

  await p.locator('[data-testid="hands-pickup-item:brass_cup"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="hands-slot-left"]').getAttribute("data-prop-id")) === "item:brass_cup",
    8000,
    "desktop pickup cup into left hand",
  );
  actions.push({ action: "pickup cup", left: await p.locator('[data-testid="hands-slot-left"]').innerText(), right: await p.locator('[data-testid="hands-slot-right"]').innerText() });

  await p.locator('[data-testid="hands-pickup-item:paper_lantern"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="hands-slot-right"]').getAttribute("data-prop-id")) === "item:paper_lantern",
    8000,
    "desktop pickup lantern into right hand",
  );
  actions.push({ action: "pickup lantern", left: await p.locator('[data-testid="hands-slot-left"]').innerText(), right: await p.locator('[data-testid="hands-slot-right"]').innerText() });
  const fullDisabled = await p.locator('[data-testid="hands-pickup-hat:spare"]').isDisabled();
  if (!fullDisabled) failures.push("pickup hat should be disabled while both hands are full");

  await p.locator('[data-testid="hands-place-left"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="hands-slot-left"]').getAttribute("data-prop-id")) === "",
    8000,
    "desktop place cup at feet",
  );
  const placedText = await p.locator('[data-testid="hands-note"]').innerText();
  actions.push({ action: "place cup", note: placedText, left: await p.locator('[data-testid="hands-slot-left"]').innerText(), right: await p.locator('[data-testid="hands-slot-right"]').innerText() });

  await p.locator('[data-testid="hands-pickup-hat:spare"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="hands-slot-left"]').getAttribute("data-prop-id")) === "hat:spare",
    8000,
    "desktop pickup hat into left hand",
  );
  actions.push({ action: "pickup hat", left: await p.locator('[data-testid="hands-slot-left"]').innerText(), right: await p.locator('[data-testid="hands-slot-right"]').innerText() });

  await p.locator('[data-testid="hands-put-hat"]').click();
  await waitFor(async () => (await p.locator('[data-testid="hands-take-hat"]').count()) === 1, 8000, "desktop put hat on Alder");
  const hatOnPanel = await p.locator('[data-testid="hands-prop-hat:spare"]').innerText();
  actions.push({ action: "put hat on Alder", row: hatOnPanel, left: await p.locator('[data-testid="hands-slot-left"]').innerText(), right: await p.locator('[data-testid="hands-slot-right"]').innerText() });

  await p.locator('[data-testid="hands-take-hat"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="hands-slot-left"]').getAttribute("data-prop-id")) === "hat:spare",
    8000,
    "desktop take hat off into free hand",
  );
  actions.push({ action: "take hat off", left: await p.locator('[data-testid="hands-slot-left"]').innerText(), right: await p.locator('[data-testid="hands-slot-right"]').innerText() });

  const mid = await snapshot(p);
  const visitorId = await p.evaluate(() => window.sessionStorage.getItem("alder.visitor_id"));
  const handsBeforeClose = await waitJson(`/api/v1/hands/${encodeURIComponent(visitorId ?? "")}`);
  const shot = path.join(shots, "home-desktop-hands.png");
  await p.screenshot({ path: shot });
  report.pages["home-desktop"] = {
    url: "/",
    viewport: "1440x900",
    status: resp?.status() ?? null,
    initial,
    actions,
    mid,
    visitorId,
    handsBeforeClose: handsBeforeClose
      ? {
          left: handsBeforeClose.hands?.left?.id ?? null,
          right: handsBeforeClose.hands?.right?.id ?? null,
          hat_on_alder: handsBeforeClose.hat_on_alder,
        }
      : null,
    consoleErrors,
    pageErrors,
    failed,
    screenshot: shot,
  };
  if ((resp?.status() ?? 0) !== 200) failures.push("home-desktop status");
  if (consoleErrors.length || pageErrors.length) failures.push("home-desktop console/page errors");
  if (failed.length) failures.push("home-desktop failed requests");
  if (initial.overflowX) failures.push("home-desktop overflowX");
  if (!initial.handsPanel || initial.handsProps !== 3) failures.push("home-desktop hands panel/props missing");
  if (handsBeforeClose?.hands?.left?.id !== "hat:spare" || handsBeforeClose?.hands?.right?.id !== "item:paper_lantern") {
    failures.push("home-desktop server hands state not hat+lantern before disconnect");
  }
  if (handsBeforeClose?.hat_on_alder) failures.push("hat still on Alder after take_off");
  await ctx.close();

  const dropped = await waitFor(
    async () => {
      const v = await waitJson(`/api/v1/hands/${encodeURIComponent(visitorId ?? "")}`);
      return Boolean(v && !v.hands?.left && !v.hands?.right);
    },
    10000,
    "desktop disconnect drops both hands",
  );
  const propsAfter = await waitJson("/api/v1/world/props");
  const movableAfter = (propsAfter?.props ?? []).filter((prop) => prop.kind === "item" || prop.kind === "hat");
  const lantern = movableAfter.find((prop) => prop.id === "item:paper_lantern");
  const hat = movableAfter.find((prop) => prop.id === "hat:spare");
  const cup = movableAfter.find((prop) => prop.id === "item:brass_cup");
  const handsAfter = await waitJson(`/api/v1/hands/${encodeURIComponent(visitorId ?? "")}`);
  report.disconnect = {
    visitorId,
    dropped,
    handsAfter: handsAfter ? { left: handsAfter.hands?.left ?? null, right: handsAfter.hands?.right ?? null } : null,
    props: {
      lantern: lantern?.state ?? null,
      hat: hat?.state ?? null,
      cup: cup?.state ?? null,
    },
  };
  if (!dropped) failures.push("desktop disconnect did not drop held props");
  if (lantern?.state?.held_by || hat?.state?.held_by) failures.push("dropped props still have held_by after disconnect");
  if (cup?.state?.held_by || cup?.state?.worn_by) failures.push("placed cup unexpectedly held/worn");
}

// Home 390px: mobile hands button/panel, pickup, place, pickup, disconnect drop.
{
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage("home-390", "/", { width: 390, height: 844 }, 5000);
  await p.waitForSelector('[data-testid="mobile-hands-button"]', { timeout: 15000 });
  await p.locator('[data-testid="mobile-hands-button"]').click();
  await p.waitForSelector('[data-testid="mobile-hands-panel"]', { timeout: 10000 });
  await waitFor(
    async () => (await p.locator('[data-testid="mobile-hands-panel"] [data-testid^="mobile-hands-prop-"]').count()) === 3,
    8000,
    "mobile movable props list",
  );
  await p.locator('[data-testid="mobile-hands-pickup-item:brass_cup"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="mobile-hands-slot-left"]').getAttribute("data-prop-id")) === "item:brass_cup",
    8000,
    "mobile pickup cup into left hand",
  );
  const pickupShot = path.join(shots, "home-390-hands-pickup.png");
  await p.screenshot({ path: pickupShot });
  await p.locator('[data-testid="mobile-hands-place-left"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="mobile-hands-slot-left"]').getAttribute("data-prop-id")) === "",
    8000,
    "mobile place cup",
  );
  await p.locator('[data-testid="mobile-hands-pickup-item:paper_lantern"]').click();
  await waitFor(
    async () => (await p.locator('[data-testid="mobile-hands-slot-left"]').getAttribute("data-prop-id")) === "item:paper_lantern",
    8000,
    "mobile pickup lantern into left hand",
  );
  const visitorId = await p.evaluate(() => window.sessionStorage.getItem("alder.visitor_id"));
  const data = await snapshot(p);
  const shot = path.join(shots, "home-390-hands.png");
  await p.screenshot({ path: shot });
  report.pages["home-390"] = {
    url: "/",
    viewport: "390x844",
    status: resp?.status() ?? null,
    ...data,
    visitorId,
    handText: await p.locator('[data-testid="mobile-hands-panel"]').innerText(),
    consoleErrors,
    pageErrors,
    failed,
    screenshot: shot,
  };
  if ((resp?.status() ?? 0) !== 200) failures.push("home-390 status");
  if (consoleErrors.length || pageErrors.length) failures.push("home-390 console/page errors");
  if (failed.length) failures.push("home-390 failed requests");
  if (data.overflowX) failures.push("home-390 overflowX");
  if (!data.mobileHandsPanel || data.mobileHandsProps !== 3) failures.push("home-390 mobile hands panel missing");
  await ctx.close();
  await waitFor(
    async () => {
      const v = await waitJson(`/api/v1/hands/${encodeURIComponent(visitorId ?? "")}`);
      return Boolean(v && !v.hands?.left && !v.hands?.right);
    },
    10000,
    "mobile disconnect drops held lantern",
  );
}

// Map desktop + 390: new movable props must be visible without errors.
for (const [id, viewport] of [["map-desktop", { width: 1440, height: 900 }], ["map-390", { width: 390, height: 844 }]]) {
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage(id, "/map", viewport, 4500);
  const data = await snapshot(p);
  const shot = path.join(shots, `${id}.png`);
  await p.screenshot({ path: shot });
  report.pages[id] = { url: "/map", viewport: `${viewport.width}x${viewport.height}`, status: resp?.status() ?? null, ...data, consoleErrors, pageErrors, failed, screenshot: shot };
  if ((resp?.status() ?? 0) !== 200) failures.push(`${id} status`);
  if (consoleErrors.length || pageErrors.length) failures.push(`${id} console/page errors`);
  if (data.overflowX) failures.push(`${id} overflowX`);
  if (data.mapPropList < 3 || !data.mapHasHat || !data.mapHasCup || !data.mapHasLantern) failures.push(`${id} movable props missing on map`);
  await ctx.close();
}

// Developers desktop + 390: docs list the hands routes, no errors.
for (const [id, viewport] of [["developers-desktop", { width: 1440, height: 900 }], ["developers-390", { width: 390, height: 844 }]]) {
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage(id, "/developers", viewport, 3500);
  const data = await snapshot(p);
  const required = ["/api/v1/hands/:visitor_id", "/api/v1/hands/:visitor_id/pickup", "/api/v1/hands/:visitor_id/place", "/api/v1/hands/:visitor_id/hat"];
  const present = await p.evaluate((needles) => {
    const text = document.body.innerText;
    return needles.map((needle) => ({ needle, present: text.includes(needle) }));
  }, required);
  const shot = path.join(shots, `${id}.png`);
  await p.screenshot({ path: shot });
  report.pages[id] = { url: "/developers", viewport: `${viewport.width}x${viewport.height}`, status: resp?.status() ?? null, overflowX: data.overflowX, present, consoleErrors, pageErrors, failed, screenshot: shot };
  if ((resp?.status() ?? 0) !== 200) failures.push(`${id} status`);
  if (consoleErrors.length || pageErrors.length) failures.push(`${id} console/page errors`);
  if (data.overflowX) failures.push(`${id} overflowX`);
  if (!present.every((entry) => entry.present)) failures.push(`${id} hands routes missing from docs page`);
  await ctx.close();
}

// Final state: all movable props should be free after both browser disconnects.
{
  const props = await waitJson("/api/v1/world/props");
  const movable = (props?.props ?? []).filter((p) => p.kind === "item" || p.kind === "hat");
  report.api.finalMovable = movable.map((p) => ({ id: p.id, state: p.state }));
  const stillHeld = movable.filter((p) => p.state?.held_by || p.state?.worn_by);
  if (stillHeld.length) failures.push(`movable props still held/worn live: ${stillHeld.map((p) => p.id).join(", ")}`);
}

await browser.close();
report.failures = failures;
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "live-check.json"), JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    {
      verdict: report.verdict,
      failures,
      pages: Object.fromEntries(
        Object.entries(report.pages).map(([k, v]) => [
          k,
          {
            status: v.status,
            errors: v.consoleErrors.length + v.pageErrors.length,
            overflowX: v.overflowX,
            handsPanel: v.handsPanel,
            handsProps: v.handsProps,
            mobileHandsPanel: v.mobileHandsPanel,
            mobileHandsProps: v.mobileHandsProps,
            mapPropList: v.mapPropList,
            mapHasHat: v.mapHasHat,
          },
        ]),
      ),
      api: report.api,
      disconnect: report.disconnect,
    },
    null,
    2,
  ),
);
process.exit(failures.length === 0 ? 0 : 1);
