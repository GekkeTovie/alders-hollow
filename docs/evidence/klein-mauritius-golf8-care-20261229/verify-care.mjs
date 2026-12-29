// Golf 8 live proof: thirst/hunger, HUD notice, water butt/ditch, feed trough on desktop and 390px.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIVE = "https://alder.tovie.it.com";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const SSH = "tovie.it.com";
const REMOTE_DB = "cd /home/tovieit/sites/alders-hollow && sqlite3 data/alders-hollow.db";
const shots = path.join(__dirname, "screenshots");
fs.mkdirSync(shots, { recursive: true });
const report = {
  at: new Date().toISOString(),
  base: LIVE,
  apiRefusals: [],
  staged: [],
  before: null,
  pages: {},
  after: null,
  finalDb: null,
  failures: [],
  verdict: "FAIL",
};
const failures = report.failures;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(pathname, init) {
  const r = await fetch(`${LIVE}${pathname}`, { cache: "no-store", ...init });
  let body = null;
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  return { status: r.status, body };
}

const post = (pathname, payload) =>
  api(pathname, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });

function summarizeCare(body) {
  const c = body?.care;
  if (!c) return null;
  return {
    thirst: c.thirst,
    hunger: c.hunger,
    thresholds: c.thresholds,
    effects: c.effects,
    warning: c.warning,
    waters: c.waters.map((w) => ({ source: w.source, label: w.label, level: w.level, cost: w.cost, can_drink: w.can_drink })),
    trough: {
      prop_id: c.trough.prop_id,
      label: c.trough.label,
      feed: c.trough.feed,
      capacity: c.trough.capacity,
      pocket_feed: c.trough.pocket_feed,
      can_eat: c.trough.can_eat,
      can_fill: c.trough.can_fill,
      can_empty: c.trough.can_empty,
    },
    updated_at: c.updated_at,
  };
}

async function waitFor(check, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (await check()) return true;
    } catch {
      // retry
    }
    await sleep(200);
  }
  failures.push(`timeout: ${label}`);
  return false;
}

const ssh = (command, input) =>
  execFileSync("ssh", ["-o", "BatchMode=yes", SSH, command], {
    input,
    encoding: "utf8",
  }).trim();

function snapshot(id) {
  const raw = ssh(`${REMOTE_DB} "SELECT state_json FROM world_props_state WHERE id = '${id}'"`);
  return JSON.parse(raw);
}

function writeState(id, state, actor = "Golf8 Live") {
  const json = JSON.stringify(state).replace(/'/g, "''");
  const now = new Date().toISOString();
  ssh(
    REMOTE_DB,
    `UPDATE world_props_state SET state_json = '${json}', updated_at = '${now}', updated_by = '${actor}' WHERE id = '${id}';\n`,
  );
  const verify = snapshot(id);
  if (JSON.stringify(verify) !== JSON.stringify(state)) {
    failures.push(`writeState ${id}: verification mismatch`);
  }
  return verify;
}

function stageCare(thirst, hunger, label) {
  const previous = snapshot("care:alder");
  const now = new Date().toISOString();
  const next = { ...previous, thirst, hunger, last_tick_at: now };
  const verify = writeState("care:alder", next, "Golf8 Live");
  report.staged.push({ label, at: now, previous: { thirst: previous.thirst, hunger: previous.hunger }, next: { thirst: verify.thirst, hunger: verify.hunger, last_tick_at: verify.last_tick_at } });
  return verify;
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
    "--disable-gpu-sandbox",
    "--no-sandbox",
  ],
});

async function attachPage(p) {
  const consoleErrors = [];
  const pageErrors = [];
  const failed = [];
  const badResponses = [];
  const careResponses = [];
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 240));
  });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 240)));
  p.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`.slice(0, 240)));
  p.on("response", (r) => {
    const url = r.url();
    if (r.status() >= 400) badResponses.push(`${r.status()} ${url}`.slice(0, 240));
    if (url.includes("/api/v1/care")) {
      const pathname = new URL(url).pathname;
      const entry = { at: new Date().toISOString(), method: r.request().method(), path: pathname, status: r.status(), body: null };
      careResponses.push(entry);
      void r
        .json()
        .then((body) => {
          entry.body = body;
        })
        .catch(() => {});
    }
  });
  return { consoleErrors, pageErrors, failed, badResponses, careResponses };
}

function postEntry(listeners, pathname, predicate = () => true) {
  return (
    listeners.careResponses.find(
      (entry) => entry.method === "POST" && entry.path === pathname && entry.status === 200 && entry.body && predicate(entry.body),
    ) ?? null
  );
}

function summarizeCalls(careResponses) {
  return careResponses
    .filter((entry) => entry.method === "POST")
    .map((entry) => ({
      at: entry.at,
      method: entry.method,
      path: entry.path,
      status: entry.status,
      note: entry.body?.note ?? null,
      care: summarizeCare(entry.body),
      changed_props: (entry.body?.changed_props ?? []).map((prop) => ({ id: prop.id, kind: prop.kind, state: prop.state })),
    }));
}

try {
  // ---------------- Direct server refusals outside the browser ----------------
  const original = {
    care: snapshot("care:alder"),
    butt: snapshot("water:butt"),
    ditch: snapshot("water:ditch"),
    trough: snapshot("trough:roost"),
  };
  writeState("water:butt", { ...original.butt, level: 0 });
  writeState("trough:roost", { ...original.trough, feed: 0, pocket_feed: 0 });
  const refusalCases = [
    { label: "drink empty butt", path: "/api/v1/care/drink", payload: { visitor_id: "Golf8 Live", source: "butt" }, status: 409, code: "WATER_EMPTY" },
    { label: "eat empty trough", path: "/api/v1/care/eat", payload: { visitor_id: "Golf8 Live" }, status: 409, code: "TROUGH_EMPTY" },
    { label: "empty already empty trough", path: "/api/v1/care/trough/empty", payload: { visitor_id: "Golf8 Live" }, status: 409, code: "TROUGH_ALREADY_EMPTY" },
    { label: "fill with empty pocket", path: "/api/v1/care/trough/fill", payload: { visitor_id: "Golf8 Live" }, status: 409, code: "POCKET_EMPTY" },
  ];
  const results = [];
  for (const c of refusalCases) {
    const r = await post(c.path, c.payload);
    results.push({ ...c, actualStatus: r.status, actualCode: r.body?.error?.code ?? null, message: r.body?.error?.message ?? null });
  }
  writeState("trough:roost", { ...original.trough, feed: 4, capacity: 4, pocket_feed: 3 });
  const fullRes = await post("/api/v1/care/trough/fill", { visitor_id: "Golf8 Live" });
  results.push({ label: "fill full trough", path: "/api/v1/care/trough/fill", status: 409, code: "TROUGH_FULL", actualStatus: fullRes.status, actualCode: fullRes.body?.error?.code ?? null, message: fullRes.body?.error?.message ?? null });
  const extraRes = await post("/api/v1/care/drink", { visitor_id: "Golf8 Live", source: "butt", extra: true });
  results.push({ label: "drink extra field", path: "/api/v1/care/drink", status: 400, code: "VALIDATION_ERROR", actualStatus: extraRes.status, actualCode: extraRes.body?.error?.code ?? null, message: extraRes.body?.error?.message ?? null });
  const srcRes = await post("/api/v1/care/drink", { visitor_id: "Golf8 Live", source: "pond" });
  results.push({ label: "drink invalid source", path: "/api/v1/care/drink", status: 400, code: "VALIDATION_ERROR", actualStatus: srcRes.status, actualCode: srcRes.body?.error?.code ?? null, message: srcRes.body?.error?.message ?? null });
  const eatInvalid = await post("/api/v1/care/eat", {});
  results.push({ label: "eat missing visitor", path: "/api/v1/care/eat", status: 400, code: "VALIDATION_ERROR", actualStatus: eatInvalid.status, actualCode: eatInvalid.body?.error?.code ?? null, message: eatInvalid.body?.error?.message ?? null });
  for (const r of results) {
    r.ok = r.actualStatus === r.status && r.actualCode === r.code;
    if (!r.ok) failures.push(`api refusal ${r.label}: expected ${r.status} ${r.code}, got ${r.actualStatus} ${r.actualCode}`);
  }
  report.apiRefusals = results;
  writeState("water:butt", original.butt);
  writeState("trough:roost", original.trough);

  // ---------------- Desktop 1440x900 ----------------
  stageCare(0.92, 0.86, "desktop-high-warning");
  report.before = summarizeCare((await api("/api/v1/care")).body);
  {
    const label = "desktop";
    const prefix = "care";
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const listeners = await attachPage(p);
    const response = await p.goto(LIVE, { waitUntil: "domcontentloaded", timeout: 45000 });
    await p.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    const panel = p.getByTestId(`${prefix}-panel`);
    await panel.waitFor({ state: "visible", timeout: 20000 });
    await waitFor(async () => Number(await p.getByTestId(`${prefix}-thirst`).getAttribute("data-value")) > 0.85, 15000, `${label}: high thirst loaded`);
    await waitFor(async () => (await p.getByTestId("care-hud-alert").count()) > 0, 10000, `${label}: HUD alert visible`);
    const alertText = await p.getByTestId("care-hud-alert").innerText();
    const alertKind = await p.getByTestId("care-hud-alert").getAttribute("data-kind");
    const warningInPanel = await p.getByTestId(`${prefix}-warning`).innerText();
    const initial = {
      thirst: Number(await p.getByTestId(`${prefix}-thirst`).getAttribute("data-value")),
      hunger: Number(await p.getByTestId(`${prefix}-hunger`).getAttribute("data-value")),
      quiet: await p.getByTestId(`${prefix}-effects`).getAttribute("data-quiet"),
      movementScale: Number(await p.getByTestId(`${prefix}-effects`).getAttribute("data-movement-scale")),
      butt: Number(await p.getByTestId(`${prefix}-water-butt`).getAttribute("data-level")),
      ditch: Number(await p.getByTestId(`${prefix}-water-ditch`).getAttribute("data-level")),
      feed: Number(await p.getByTestId(`${prefix}-trough`).getAttribute("data-feed")),
      pocket: Number(await p.getByTestId(`${prefix}-trough`).getAttribute("data-pocket")),
    };
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, "care-warning-desktop.png") });

    await p.getByTestId(`${prefix}-drink-butt`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/drink", (b) => b.note?.includes("Roost water butt"))), 12000, `${label}: drink butt`);
    const buttEntry = postEntry(listeners, "/api/v1/care/drink", (b) => b.note?.includes("Roost water butt"));
    await waitFor(async () => Number(await p.getByTestId(`${prefix}-thirst`).getAttribute("data-value")) < 0.6, 8000, `${label}: thirst eased after butt`);
    await sleep(600);
    const alertAfterButt = await p.getByTestId("care-hud-alert").innerText().catch(() => null);

    await p.getByTestId(`${prefix}-drink-ditch`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/drink", (b) => b.note?.includes("kitchen garden ditch"))), 12000, `${label}: drink ditch`);
    const ditchEntry = postEntry(listeners, "/api/v1/care/drink", (b) => b.note?.includes("kitchen garden ditch"));

    await p.getByTestId(`${prefix}-eat`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/eat")), 12000, `${label}: eat`);
    const eatEntry = postEntry(listeners, "/api/v1/care/eat");
    await waitFor(async () => Number(await p.getByTestId(`${prefix}-hunger`).getAttribute("data-value")) < 0.55, 8000, `${label}: hunger eased`);
    await waitFor(async () => (await p.getByTestId("care-hud-alert").count()) === 0, 12000, `${label}: HUD alert gone`);

    await p.getByTestId(`${prefix}-trough-empty`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/trough/empty")), 12000, `${label}: trough empty`);
    const emptyEntry = postEntry(listeners, "/api/v1/care/trough/empty");
    await waitFor(async () => (await p.getByTestId(`${prefix}-trough`).getAttribute("data-feed")) === "0", 8000, `${label}: feed 0 in DOM`);
    const eatDisabledWhenEmpty = await p.getByTestId(`${prefix}-eat`).isDisabled();

    await p.getByTestId(`${prefix}-trough-fill`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/trough/fill")), 12000, `${label}: trough fill`);
    const fillEntry = postEntry(listeners, "/api/v1/care/trough/fill");
    await waitFor(async () => (await p.getByTestId(`${prefix}-trough`).getAttribute("data-feed")) === "1", 8000, `${label}: feed 1 in DOM`);

    const done = {
      thirst: Number(await p.getByTestId(`${prefix}-thirst`).getAttribute("data-value")),
      hunger: Number(await p.getByTestId(`${prefix}-hunger`).getAttribute("data-value")),
      quiet: await p.getByTestId(`${prefix}-effects`).getAttribute("data-quiet"),
      movementScale: Number(await p.getByTestId(`${prefix}-effects`).getAttribute("data-movement-scale")),
      butt: Number(await p.getByTestId(`${prefix}-water-butt`).getAttribute("data-level")),
      ditch: Number(await p.getByTestId(`${prefix}-water-ditch`).getAttribute("data-level")),
      feed: Number(await p.getByTestId(`${prefix}-trough`).getAttribute("data-feed")),
      pocket: Number(await p.getByTestId(`${prefix}-trough`).getAttribute("data-pocket")),
      note: await p.getByTestId(`${prefix}-note`).innerText(),
      alertVisible: (await p.getByTestId("care-hud-alert").count()) > 0,
    };
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, "care-done-desktop.png") });
    const layout = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="care-panel"]');
      const rect = el ? el.getBoundingClientRect() : null;
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        panel: rect
          ? { left: Math.round(rect.left), right: Math.round(rect.right), top: Math.round(rect.top), bottom: Math.round(rect.bottom), scrollWidth: el?.scrollWidth ?? 0, clientWidth: el?.clientWidth ?? 0 }
          : null,
      };
    });
    await ctx.close();

    const desktop = {
      status: response?.status() ?? 0,
      viewport: { width: 1440, height: 900 },
      alert: { text: alertText, kind: alertKind },
      warningInPanel,
      initial,
      alertAfterButt,
      afterDrinkButt: { note: buttEntry?.body?.note ?? null, care: summarizeCare(buttEntry?.body) },
      afterDrinkDitch: { note: ditchEntry?.body?.note ?? null, care: summarizeCare(ditchEntry?.body) },
      afterEat: { note: eatEntry?.body?.note ?? null, care: summarizeCare(eatEntry?.body) },
      afterEmpty: { note: emptyEntry?.body?.note ?? null, care: summarizeCare(emptyEntry?.body), eatDisabledWhenEmpty },
      afterFill: { note: fillEntry?.body?.note ?? null, care: summarizeCare(fillEntry?.body) },
      done,
      calls: summarizeCalls(listeners.careResponses),
      layout,
      consoleErrors: listeners.consoleErrors,
      pageErrors: listeners.pageErrors,
      failed: listeners.failed,
      badResponses: listeners.badResponses,
    };
    report.pages.desktop = desktop;

    if (response?.status() !== 200) failures.push(`${label}: document status ${response?.status()}`);
    if (!alertText.includes("thirsty and hungry") || alertKind !== "both") failures.push(`${label}: warning alert mismatch (${alertKind} ${alertText})`);
    if (!warningInPanel.includes("thirsty and hungry")) failures.push(`${label}: panel warning missing`);
    if (!(initial.movementScale < 1) || initial.quiet !== "true") failures.push(`${label}: high care did not slow Alder (${initial.movementScale})`);
    if (!buttEntry || buttEntry.body?.care?.thirst >= initial.thirst - 0.4) failures.push(`${label}: drink butt did not lower thirst enough`);
    const buttWater = buttEntry?.body?.care?.waters?.find((w) => w.source === "butt");
    if (!buttWater || buttWater.level >= initial.butt - 0.07) failures.push(`${label}: butt level drop mismatch`);
    if (!ditchEntry || ditchEntry.body?.care?.thirst >= 0.1) failures.push(`${label}: drink ditch did not lower thirst to near zero`);
    if (!eatEntry || eatEntry.body?.care?.hunger >= initial.hunger - 0.4) failures.push(`${label}: eat did not lower hunger enough`);
    if (eatEntry?.body?.care?.trough?.feed !== 1) failures.push(`${label}: eat did not take one feed`);
    if (!emptyEntry || emptyEntry.body?.care?.trough?.feed !== 0 || !eatDisabledWhenEmpty) failures.push(`${label}: empty trough mismatch`);
    if (!fillEntry || fillEntry.body?.care?.trough?.feed !== 1 || fillEntry.body?.care?.trough?.pocket_feed !== 2) failures.push(`${label}: fill trough mismatch`);
    if (done.feed !== 1 || done.pocket !== 2) failures.push(`${label}: DOM trough state mismatch`);
    if (done.alertVisible) failures.push(`${label}: HUD alert still visible after care`);
    if (done.quiet !== "false" || done.movementScale !== 1) failures.push(`${label}: effects not steady after care`);
    if (layout.overflowX) failures.push(`${label}: horizontal page overflow`);
    if (layout.panel && layout.panel.scrollWidth > layout.panel.clientWidth + 1) failures.push(`${label}: care panel horizontal overflow`);
    if (listeners.consoleErrors.length > 0) failures.push(`${label}: console errors`);
    if (listeners.pageErrors.length > 0) failures.push(`${label}: page errors`);
    if (listeners.failed.length > 0) failures.push(`${label}: failed requests`);
    if (listeners.badResponses.length > 0) failures.push(`${label}: HTTP errors`);
  }

  // ---------------- Mobile 390x844 ----------------
  stageCare(0.92, 0.86, "mobile-high-warning");
  {
    const label = "390";
    const prefix = "mobile-care";
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const listeners = await attachPage(p);
    const response = await p.goto(LIVE, { waitUntil: "domcontentloaded", timeout: 45000 });
    await p.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    const button = p.getByTestId("mobile-care-button");
    await button.waitFor({ state: "visible", timeout: 20000 });
    await waitFor(async () => (await p.getByTestId("care-hud-alert").count()) > 0, 10000, `${label}: mobile HUD alert visible`);
    const alertText = await p.getByTestId("care-hud-alert").innerText();
    const alertKind = await p.getByTestId("care-hud-alert").getAttribute("data-kind");
    const bar = await p.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('[data-testid^="mobile-"]')).filter((el) => el.closest(".grid"));
      const grid = buttons[0]?.closest(".grid");
      return {
        innerWidth: window.innerWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        buttons: buttons.length,
        labels: buttons.map((el) => el.textContent?.trim() ?? ""),
        gridRect: grid ? { left: Math.round(grid.getBoundingClientRect().left), right: Math.round(grid.getBoundingClientRect().right) } : null,
      };
    });
    await p.screenshot({ path: path.join(shots, "care-hud-mobile-390.png") });

    await button.click();
    const panel = p.getByTestId(`${prefix}-panel`);
    await panel.waitFor({ state: "visible", timeout: 15000 });
    await waitFor(async () => Number(await p.getByTestId(`${prefix}-thirst`).getAttribute("data-value")) > 0.85, 15000, `${label}: high thirst in mobile panel`);
    const warningInPanel = await p.getByTestId(`${prefix}-warning`).innerText();
    await p.screenshot({ path: path.join(shots, "care-warning-mobile-390.png") });

    await p.getByTestId(`${prefix}-drink-butt`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/drink", (b) => b.note?.includes("Roost water butt"))), 12000, `${label}: mobile drink butt`);
    await waitFor(async () => Number(await p.getByTestId(`${prefix}-thirst`).getAttribute("data-value")) < 0.6, 8000, `${label}: mobile thirst eased`);
    await p.getByTestId(`${prefix}-eat`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/eat")), 12000, `${label}: mobile eat`);
    await waitFor(async () => Number(await p.getByTestId(`${prefix}-hunger`).getAttribute("data-value")) < 0.55, 8000, `${label}: mobile hunger eased`);
    await waitFor(async () => (await p.getByTestId("care-hud-alert").count()) === 0, 12000, `${label}: mobile HUD alert gone`);
    await p.getByTestId(`${prefix}-trough-fill`).click();
    await waitFor(async () => Boolean(postEntry(listeners, "/api/v1/care/trough/fill")), 12000, `${label}: mobile trough fill`);
    await waitFor(async () => (await p.getByTestId(`${prefix}-trough`).getAttribute("data-feed")) === "1", 8000, `${label}: mobile feed 1`);

    const done = {
      thirst: Number(await p.getByTestId(`${prefix}-thirst`).getAttribute("data-value")),
      hunger: Number(await p.getByTestId(`${prefix}-hunger`).getAttribute("data-value")),
      quiet: await p.getByTestId(`${prefix}-effects`).getAttribute("data-quiet"),
      movementScale: Number(await p.getByTestId(`${prefix}-effects`).getAttribute("data-movement-scale")),
      butt: Number(await p.getByTestId(`${prefix}-water-butt`).getAttribute("data-level")),
      ditch: Number(await p.getByTestId(`${prefix}-water-ditch`).getAttribute("data-level")),
      feed: Number(await p.getByTestId(`${prefix}-trough`).getAttribute("data-feed")),
      pocket: Number(await p.getByTestId(`${prefix}-trough`).getAttribute("data-pocket")),
      note: await p.getByTestId(`${prefix}-note`).innerText(),
      alertVisible: (await p.getByTestId("care-hud-alert").count()) > 0,
    };
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, "care-done-mobile-390.png") });
    const layout = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="mobile-care-panel"]');
      const rect = el ? el.getBoundingClientRect() : null;
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        panel: rect
          ? { left: Math.round(rect.left), right: Math.round(rect.right), top: Math.round(rect.top), bottom: Math.round(rect.bottom), scrollWidth: el?.scrollWidth ?? 0, clientWidth: el?.clientWidth ?? 0 }
          : null,
      };
    });
    await ctx.close();

    const mobile = {
      status: response?.status() ?? 0,
      viewport: { width: 390, height: 844 },
      alert: { text: alertText, kind: alertKind },
      warningInPanel,
      bar,
      done,
      calls: summarizeCalls(listeners.careResponses),
      layout,
      consoleErrors: listeners.consoleErrors,
      pageErrors: listeners.pageErrors,
      failed: listeners.failed,
      badResponses: listeners.badResponses,
    };
    report.pages["390"] = mobile;

    if (response?.status() !== 200) failures.push(`${label}: document status ${response?.status()}`);
    if (!alertText.includes("thirsty and hungry") || alertKind !== "both") failures.push(`${label}: mobile HUD alert mismatch`);
    if (!warningInPanel.includes("thirsty and hungry")) failures.push(`${label}: mobile panel warning missing`);
    if (bar.overflowX || bar.buttons !== 10) failures.push(`${label}: mobile bar mismatch (${bar.buttons} buttons, overflow ${bar.overflowX})`);
    if (!bar.labels.includes("Care")) failures.push(`${label}: Care button missing`);
    if (bar.gridRect && (bar.gridRect.left < 0 || bar.gridRect.right > bar.innerWidth)) failures.push(`${label}: mobile bar outside viewport`);
    if (done.feed !== 1 || done.pocket !== 1) failures.push(`${label}: mobile DOM trough mismatch`);
    if (done.quiet !== "false" || done.movementScale !== 1) failures.push(`${label}: mobile effects not steady after care`);
    if (done.alertVisible) failures.push(`${label}: mobile HUD alert still visible after care`);
    if (layout.overflowX) failures.push(`${label}: mobile horizontal page overflow`);
    if (layout.panel && layout.panel.scrollWidth > layout.panel.clientWidth + 1) failures.push(`${label}: mobile care panel horizontal overflow`);
    if (listeners.consoleErrors.length > 0) failures.push(`${label}: console errors`);
    if (listeners.pageErrors.length > 0) failures.push(`${label}: page errors`);
    if (listeners.failed.length > 0) failures.push(`${label}: failed requests`);
    if (listeners.badResponses.length > 0) failures.push(`${label}: HTTP errors`);
  }

  // ---------------- Final live state ----------------
  report.after = summarizeCare((await api("/api/v1/care")).body);
  report.finalDb = {
    care: snapshot("care:alder"),
    butt: snapshot("water:butt"),
    ditch: snapshot("water:ditch"),
    trough: snapshot("trough:roost"),
  };
  const after = report.after;
  if (!after) failures.push("final: no care view");
  else {
    if (after.warning?.active) failures.push("final: warning still active");
    if (after.effects?.quiet !== false || after.effects?.movement_scale !== 1) failures.push("final: effects not steady");
    if (after.trough?.feed !== 1 || after.trough?.pocket_feed !== 1) failures.push(`final: trough mismatch ${JSON.stringify(after.trough)}`);
    if (Math.abs(after.waters.find((w) => w.source === "butt")?.level - 0.84) > 0.01) failures.push("final: butt level mismatch");
    if (Math.abs(after.waters.find((w) => w.source === "ditch")?.level - 0.96) > 0.01) failures.push("final: ditch level mismatch");
    if (!(after.thirst < 0.6 && after.hunger < 0.6)) failures.push("final: meters not low");
  }
  report.verdict = failures.length === 0 ? "PASS" : "FAIL";
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(__dirname, "care-live.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ at: report.at, verdict: report.verdict, failures, apiRefusals: report.apiRefusals.map((r) => `${r.label}:${r.actualStatus}:${r.actualCode}`), desktopAlert: report.pages.desktop?.alert, desktopDone: report.pages.desktop?.done, mobileAlert: report.pages["390"]?.alert, mobileDone: report.pages["390"]?.done, after: report.after && { thirst: report.after.thirst, hunger: report.after.hunger, effects: report.after.effects, warning: report.after.warning, trough: report.after.trough, waters: report.after.waters } }, null, 2));
if (report.verdict !== "PASS") process.exitCode = 1;
