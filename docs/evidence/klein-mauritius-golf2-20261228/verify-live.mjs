// Live check for Klein Mauritius golf 2 on https://alder.tovie.it.com.
// Read-only browser checks (no forms submitted); only invalid/unknown POSTs to prove route handling.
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

async function openPage(id, url, viewport, opts = {}) {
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
  await p.waitForTimeout(opts.waitMs ?? 4000);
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
      h1: document.querySelector("h1")?.innerText ?? null,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      textLength: text.length,
      textSample: text.slice(0, 1600),
      mapPropLayer: document.querySelectorAll('[data-testid="map-prop-layer"] [data-testid^="map-prop-"]').length,
      mapPropMarkers: [...document.querySelectorAll('[data-testid="map-prop-layer"] button')].filter(visible).length,
      mapZoneOverlays: document.querySelectorAll('[data-testid="map-zone-layer"] [data-testid^="map-zone-"]').length,
      mapPropsSection: Boolean(document.querySelector('[data-testid="map-props-section"]')),
      mapPropList: document.querySelectorAll('[data-testid="map-prop-list"] > li').length,
      mapPropTestIds: [...document.querySelectorAll('[data-testid^="map-prop-"]')].slice(0, 30).map((el) => el.getAttribute("data-testid")),
      residentWantsPanel: Boolean(document.querySelector('[data-testid="resident-wants-panel"]')),
      residentCards: testIdCount("resident-card-"),
      residentWantRows: testIdCount("resident-want-"),
      rewardNodes: testIdCount("bounty-reward-"),
    };
  });
}

// Map — desktop
{
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage("map-desktop", "/map", { width: 1440, height: 900 });
  const data = await snapshot(p);
  let selected = null;
  const marker = p.locator('[data-testid="map-prop-layer"] button').first();
  if (await marker.count()) {
    await marker.click({ force: true });
    await p.waitForTimeout(500);
    selected = await p.evaluate(() => {
      const panel = document.querySelector('[data-testid="map-props-section"]');
      return panel ? panel.innerText.replace(/\s+/g, " ").trim().slice(0, 700) : null;
    });
  }
  const shot = path.join(shots, "map-desktop.png");
  await p.screenshot({ path: shot });
  report.pages["map-desktop"] = { url: "/map", viewport: "1440x900", status: resp?.status() ?? null, ...data, selected, consoleErrors, pageErrors, failed, screenshot: shot };
  if ((resp?.status() ?? 0) !== 200) failures.push("map-desktop status");
  if (consoleErrors.length || pageErrors.length) failures.push("map-desktop console/page errors");
  if (!data.mapPropsSection || data.mapPropList < 1 || data.mapPropMarkers < 1) failures.push("map-desktop live props missing");
  if (data.mapZoneOverlays < 1) failures.push("map-desktop zone overlays missing");
  if (data.overflowX) failures.push("map-desktop overflowX");
  await ctx.close();
}

// Map — 390px
{
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage("map-mobile", "/map", { width: 390, height: 844 });
  const data = await snapshot(p);
  const shot = path.join(shots, "map-390.png");
  await p.screenshot({ path: shot });
  report.pages["map-390"] = { url: "/map", viewport: "390x844", status: resp?.status() ?? null, ...data, consoleErrors, pageErrors, failed, screenshot: shot };
  if ((resp?.status() ?? 0) !== 200) failures.push("map-390 status");
  if (consoleErrors.length || pageErrors.length) failures.push("map-390 console/page errors");
  if (!data.mapPropsSection || data.mapPropList < 1) failures.push("map-390 live props missing");
  if (data.overflowX) failures.push("map-390 overflowX");
  await ctx.close();
}

// Developers — desktop and 390px
for (const [id, viewport] of [["developers-desktop", { width: 1440, height: 900 }], ["developers-390", { width: 390, height: 844 }]]) {
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage(id, "/developers", viewport);
  const data = await snapshot(p);
  const required = ["/api/v1/wants/residents", "/api/v1/bounties/:id/review", "/api/v1/bounties/:id/close", "resident_wants_updated", "/api/v1/world/props"];
  const present = await p.evaluate((needles) => {
    const text = document.body.innerText.replace(/\s+/g, " ");
    return Object.fromEntries(needles.map((needle) => [needle, text.includes(needle)]));
  }, required);
  const shot = path.join(shots, `${id}.png`);
  await p.screenshot({ path: shot });
  report.pages[id] = { url: "/developers", viewport: `${viewport.width}x${viewport.height}`, status: resp?.status() ?? null, ...data, textSample: data.textSample.slice(0, 900), present, consoleErrors, pageErrors, failed, screenshot: shot };
  if ((resp?.status() ?? 0) !== 200) failures.push(`${id} status`);
  if (consoleErrors.length || pageErrors.length) failures.push(`${id} console/page errors`);
  for (const key of required) if (!present[key]) failures.push(`${id} missing ${key}`);
  if (data.overflowX) failures.push(`${id} overflowX`);
  await ctx.close();
}

// Wants and bounties UI (live data, read-only)
for (const [id, url, viewport] of [
  ["wants-desktop", "/wants", { width: 1440, height: 900 }],
  ["wants-390", "/wants", { width: 390, height: 844 }],
  ["bounties-desktop", "/bounties", { width: 1440, height: 900 }],
  ["bounties-390", "/bounties", { width: 390, height: 844 }],
]) {
  const { ctx, p, resp, consoleErrors, pageErrors, failed } = await openPage(id, url, viewport);
  const data = await snapshot(p);
  const shot = path.join(shots, `${id}.png`);
  await p.screenshot({ path: shot });
  report.pages[id] = { url, viewport: `${viewport.width}x${viewport.height}`, status: resp?.status() ?? null, ...data, textSample: data.textSample.slice(0, 900), consoleErrors, pageErrors, failed, screenshot: shot };
  if ((resp?.status() ?? 0) !== 200) failures.push(`${id} status`);
  if (consoleErrors.length || pageErrors.length) failures.push(`${id} console/page errors`);
  if (id.startsWith("wants")) {
    if (!data.residentWantsPanel || data.residentCards < 3) failures.push(`${id} resident wants panel missing`);
  }
  if (id.startsWith("bounties")) {
    if (data.rewardNodes < 1) failures.push(`${id} bounty reward missing`);
  }
  if (data.overflowX) failures.push(`${id} overflowX`);
  await ctx.close();
}

await browser.close();

// API checks (read-only; invalid/unknown POSTs do not change data).
async function getJson(name, pathname) {
  const r = await fetch(LIVE + pathname);
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch {}
  report.api[name] = { status: r.status, bytes: text.length, keys: j ? Object.keys(j) : null };
  if (r.status !== 200) failures.push(`api ${name} status ${r.status}`);
  return j;
}

const health = await getJson("health", "/api/v1/health");
report.api.health.ok = health?.ok === true && health?.ready === true;
if (!report.api.health.ok) failures.push("health not ready");

const wants = await getJson("wants", "/api/v1/wants");
report.api.wants.summary = {
  requests: wants?.requests?.length ?? null,
  residents: wants?.residents?.map((r) => r.id) ?? null,
  resident_wants: wants?.resident_wants?.length ?? null,
};
if (!Array.isArray(wants?.residents) || wants.residents.length !== 3) failures.push("wants residents missing");

const residents = await getJson("wantsResidents", "/api/v1/wants/residents");
report.api.wantsResidents.summary = {
  residents: residents?.residents?.map((r) => r.id) ?? null,
  wants: residents?.wants?.length ?? null,
  active_count: residents?.active_count ?? null,
  fulfilled_count: residents?.fulfilled_count ?? null,
  sample: residents?.wants?.slice(0, 2).map((w) => ({ resident_id: w.resident_id, status: w.status, need_key: w.need_key, action_id: w.action_id, steps: w.plan?.length, reaction: w.reaction })) ?? null,
};
if (!residents?.wants?.length) failures.push("no resident wants live");
if (residents?.wants?.some((w) => !w.plan?.every((s) => s.action_id && s.location_id))) failures.push("want plan not real");

const bounties = await getJson("bounties", "/api/v1/bounties");
report.api.bounties.summary = {
  count: bounties?.items?.length ?? null,
  rewards: bounties?.items?.map((b) => ({ id: b.id, title: b.title, reward_embers: b.reward_embers, status: b.status })) ?? null,
};
if (!bounties?.items?.length || bounties.items.some((b) => !(b.reward_embers > 0))) failures.push("bounty rewards missing");

const props = await getJson("worldProps", "/api/v1/world/props");
const propItems = props?.props ?? props?.items ?? [];
report.api.worldProps.summary = {
  count: propItems.length,
  keys: props ? Object.keys(props) : null,
};
report.api.worldProps.sample = propItems.slice(0, 6).map((p) => ({ id: p.id, kind: p.kind, locked: p.locked, state: p.state }));
if (!propItems.length) failures.push("world props missing");

for (const [name, pathname, payload] of [
  ["reviewUnknown", "/api/v1/bounties/99999/review", { submission_id: 1, decision: "rejected" }],
  ["closeUnknown", "/api/v1/bounties/99999/close", {}],
  ["reviewInvalid", "/api/v1/bounties/1/review", { submission_id: 1, decision: "maybe" }],
]) {
  const r = await fetch(LIVE + pathname, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch {}
  report.api[name] = { status: r.status, error: j?.error?.code ?? null };
  const expected = name === "reviewInvalid" ? 400 : 404;
  if (r.status !== expected) failures.push(`api ${name} expected ${expected} got ${r.status}`);
}

report.failures = failures;
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "live-check.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  verdict: report.verdict,
  failures,
  pages: Object.fromEntries(Object.entries(report.pages).map(([k, v]) => [k, {
    status: v.status,
    errors: v.consoleErrors.length + v.pageErrors.length,
    overflowX: v.overflowX,
    mapPropLayer: v.mapPropLayer,
    mapPropMarkers: v.mapPropMarkers,
    mapZoneOverlays: v.mapZoneOverlays,
    mapPropList: v.mapPropList,
    residentCards: v.residentCards,
    residentWantRows: v.residentWantRows,
    rewardNodes: v.rewardNodes,
  }])),
  api: report.api,
}, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
