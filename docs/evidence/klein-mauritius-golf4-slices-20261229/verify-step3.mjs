// Step 3 live proof: carry a prop and place it while Alder is far from a valid spot -> 409 TOO_FAR at place.
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIVE = "https://alder.tovie.it.com";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const shots = path.join(__dirname, "screenshots");
fs.mkdirSync(shots, { recursive: true });
const report = { at: new Date().toISOString(), base: LIVE, pages: {}, failures: [] };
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

async function hands(visitorId) {
  const r = await api(`/api/v1/hands/${encodeURIComponent(visitorId)}`);
  return { status: r.status, body: r.body };
}

async function nowInfo() {
  const r = await api("/api/v1/now");
  return r.body;
}

async function waitFor(check, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (await check()) return true;
    } catch {
      // retry
    }
    await sleep(400);
  }
  failures.push(`timeout: ${label}`);
  return false;
}

const READ_STDIO = ["ignore", "pipe", "pipe"];
const EXEC_STDIO = ["pipe", "pipe", "pipe"];
function sqliteJson(sql) {
  const out = execSync(
    `ssh -o BatchMode=yes tovie.it.com "cd /home/tovieit/sites/alders-hollow && sqlite3 -json data/alders-hollow.db \\"${sql.replace(/"/g, '\\"')}\\""`,
    { encoding: "utf8", stdio: READ_STDIO },
  ).trim();
  return out ? JSON.parse(out) : [];
}
function sqliteExec(sql) {
  execSync('ssh -o BatchMode=yes tovie.it.com "cd /home/tovieit/sites/alders-hollow && sqlite3 data/alders-hollow.db"', {
    input: sql,
    encoding: "utf8",
    stdio: EXEC_STDIO,
  });
}
const sqlStr = (value) => (value === null || value === undefined ? "null" : `'${String(value).replace(/'/g, "''")}'`);

async function stageReachableProp() {
  const probe = await hands("Golf4 Stage Probe");
  const free = (probe.body?.movable_props ?? [])
    .filter((prop) => prop.state && !prop.state.held_by && !prop.state.worn_by)
    .map((prop) => ({
      prop,
      d: dist(probe.body.alder, { x: Number(prop.state.x), z: Number(prop.state.z) }),
    }))
    .sort((a, b) => a.d - b.d);
  if (free.some((entry) => entry.d <= probe.body.reach)) return null;
  const nearest = free[0]?.prop ?? null;
  if (!nearest) throw new Error("no free prop available for staging");
  const state = await nowInfo();
  if (!state?.world?.sleeping) return null;
  const rows = sqliteJson(
    `select id, state_json, zone_id, updated_at, updated_by from world_props_state where id='${nearest.id}'`,
  );
  const row = rows[0];
  if (!row) throw new Error("prop row not found for staging");
  const oldState = JSON.parse(row.state_json);
  const stagedState = { ...oldState, x: 2, z: -30, held_by: null, hand: null, worn_by: null };
  const nowIso = new Date().toISOString();
  sqliteExec(
    `update world_props_state set state_json=${sqlStr(JSON.stringify(stagedState))}, zone_id='hearth_ring', updated_at=${sqlStr(nowIso)}, updated_by='golf4-live-stage' where id=${sqlStr(nearest.id)};\n`,
  );
  return {
    prop_id: nearest.id,
    reason: "Alder sleeps at the Roost node and no free prop is within 4.5 m",
    from: { x: oldState.x, z: oldState.z },
    to: { x: 2, z: -30 },
    snapshot: row,
  };
}

function restoreStagedProp(staged) {
  if (!staged) return true;
  const sql = `update world_props_state set state_json=${sqlStr(staged.snapshot.state_json)}, zone_id=${sqlStr(staged.snapshot.zone_id)}, updated_at=${sqlStr(staged.snapshot.updated_at)}, updated_by=${sqlStr(staged.snapshot.updated_by)} where id=${sqlStr(staged.prop_id)};\n`;
  sqliteExec(sql);
  return true;
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function candidateSpots(alder, reach) {
  const out = [];
  for (let ring = 1; ring <= 12; ring += 1) {
    const radius = ring * 6;
    for (let i = 0; i < 16; i += 1) {
      const angle = (i / 16) * Math.PI * 2;
      const x = Math.round((alder.x + Math.cos(angle) * radius) * 10) / 10;
      const z = Math.round((alder.z + Math.sin(angle) * radius) * 10) / 10;
      if (x < -98 || x > 98 || z < -68 || z > 73) continue;
      if (dist(alder, { x, z }) <= reach + 1) continue;
      out.push({ x, z });
    }
  }
  return out;
}

function nearSpots(alder) {
  const out = [{ x: Math.round(alder.x * 10) / 10, z: Math.round(alder.z * 10) / 10 }];
  for (let ring = 1; ring <= 8; ring += 1) {
    const radius = ring * 0.5;
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2;
      out.push({
        x: Math.round((alder.x + Math.cos(angle) * radius) * 10) / 10,
        z: Math.round((alder.z + Math.sin(angle) * radius) * 10) / 10,
      });
    }
  }
  return out;
}

async function lureAlderToProps(pointToken) {
  const state = await nowInfo();
  if (state?.world?.sleeping) return;
  const propsResp = await api("/api/v1/world/props");
  const free = (propsResp.body?.props ?? []).filter(
    (prop) => (prop.kind === "item" || prop.kind === "hat") && prop.state && !prop.state.held_by && !prop.state.worn_by,
  );
  if (free.length === 0) return;
  const alder = state?.pos ?? { x: 0, z: 0 };
  const near = free
    .map((prop) => ({ prop, d: dist(alder, { x: Number(prop.state.x), z: Number(prop.state.z) }) }))
    .sort((a, b) => a.d - b.d)[0];
  if (!near) return;
  await api("/api/v1/interact/point", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      x: Number(near.prop.state.x),
      z: Number(near.prop.state.z),
      visitor_id: pointToken,
    }),
  });
}

async function findReachableProp(visitorId, label) {
  const deadline = Date.now() + 15 * 60 * 1000;
  let lastPointAt = 0;
  while (Date.now() < deadline) {
    const view = await hands(visitorId);
    if (view.status === 200) {
      const free = (view.body.movable_props ?? [])
        .filter((prop) => prop.state && !prop.state.held_by && !prop.state.worn_by)
        .map((prop) => ({
          prop,
          d: dist(view.body.alder, { x: Number(prop.state.x), z: Number(prop.state.z) }),
        }))
        .sort((a, b) => a.d - b.d);
      const reachable = free.find((entry) => entry.d <= view.body.reach);
      if (reachable) {
        return { view: view.body, prop: reachable.prop, dist: reachable.d, free };
      }
    }
    const state = await nowInfo();
    if (state?.world?.sleeping) {
      await sleep(4000);
      continue;
    }
    if (Date.now() - lastPointAt > 7000) {
      lastPointAt = Date.now();
      await lureAlderToProps(`Golf4 Lure ${label}`).catch(() => {});
    }
    await sleep(4000);
  }
  failures.push(`${label}: no free prop came within Alder reach in time`);
  return null;
}

async function runPage(label, viewport, mobile) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failed = [];
  const badResponses = [];
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 240));
  });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 240)));
  p.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`.slice(0, 240)));
  p.on("response", (r) => {
    if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`.slice(0, 240));
  });
  const resp = await p.goto(LIVE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(3000);
  if (mobile) {
    await p.waitForSelector('[data-testid="mobile-hands-button"]', { timeout: 15000 });
    await p.locator('[data-testid="mobile-hands-button"]').click();
  }
  const prefix = mobile ? "mobile-hands" : "hands";
  await p.waitForSelector(`[data-testid="${prefix}-panel"]`, { timeout: 15000 });
  await p.waitForSelector(`[data-testid="${prefix}-reach"]`, { timeout: 12000 });
  const visitorId = await p.evaluate(() => window.sessionStorage.getItem("alder.visitor_id"));
  if (!visitorId) failures.push(`${label}: missing visitor id`);
  const result = { status: resp?.status() ?? null, visitorId };
  const target = await findReachableProp(visitorId ?? "", label);
  if (!target) {
    await ctx.close();
    report.pages[label] = { ...result, consoleErrors, pageErrors, failed, badResponses };
    return;
  }
  const propId = target.prop.id;
  const propBefore = { id: propId, label: target.prop.label, x: target.prop.state.x, z: target.prop.state.z, d: target.dist };
  result.alderBefore = target.view.alder;
  result.reach = target.view.reach;
  result.propBefore = propBefore;
  result.freeProps = target.free.map((entry) => ({
    id: entry.prop.id,
    x: entry.prop.state.x,
    z: entry.prop.state.z,
    d: entry.d,
  }));

  // Wait until the panel's live view includes this prop and pickup is allowed, then pick up via the UI.
  const pickupButton = p.locator(`[data-testid="${prefix}-pickup-${propId}"]`);
  await pickupButton.waitFor({ timeout: 12000 });
  await pickupButton.click();
  await waitFor(
    async () =>
      (await p.locator(`[data-testid="${prefix}-slot-left"]`).getAttribute("data-prop-id")) === propId ||
      (await p.locator(`[data-testid="${prefix}-slot-right"]`).getAttribute("data-prop-id")) === propId,
    12000,
    `${label} prop in hand slot`,
  );
  const hand = (await p.locator(`[data-testid="${prefix}-slot-left"]`).getAttribute("data-prop-id")) === propId ? "left" : "right";
  result.hand = hand;
  const heldView = await hands(visitorId ?? "");
  result.held = {
    status: heldView.status,
    hands: heldView.body?.hands,
    state: (heldView.body?.movable_props ?? []).find((prop) => prop.id === propId)?.state ?? null,
  };
  if (heldView.status !== 200 || heldView.body?.hands?.[hand]?.id !== propId) {
    failures.push(`${label}: pickup did not put ${propId} in ${hand} hand`);
  }
  const visualHeld = await waitFor(
    async () => {
      const v = await p.evaluate((id) => {
        const list = window.__alderMovableVisuals?.props;
        return Array.isArray(list) ? list.find((entry) => entry.id === id) ?? null : null;
      }, propId);
      return Boolean(v && (v.anchor === `${hand}-hand` || v.anchor === "left-hand" || v.anchor === "right-hand") && v.attachedTo === "alder");
    },
    10000,
    `${label} 3D held visual`,
  );
  result.visualHeld = await p.evaluate((id) => {
    const list = window.__alderMovableVisuals?.props;
    return Array.isArray(list) ? list.find((entry) => entry.id === id) ?? null : null;
  }, propId);
  if (!visualHeld) failures.push(`${label}: held 3D visual did not attach to Alder hand`);

  // A valid spot far from Alder must return 409 TOO_FAR at place; the prop stays in hand.
  const viewNow = await hands(visitorId ?? "");
  const alderNow = viewNow.body?.alder ?? target.view.alder;
  const reachNow = viewNow.body?.reach ?? target.view.reach;
  let farResponse = null;
  let farSpot = null;
  for (const spot of candidateSpots(alderNow, reachNow).slice(0, 80)) {
    const r = await api(`/api/v1/hands/${encodeURIComponent(visitorId ?? "")}/place`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hand, x: spot.x, z: spot.z }),
    });
    if (r.status === 409 && r.body?.error?.code === "TOO_FAR") {
      farResponse = r;
      farSpot = spot;
      break;
    }
  }
  result.alderAtPlace = alderNow;
  result.reachAtPlace = reachNow;
  result.farSpot = farSpot;
  result.farResponse = farResponse
    ? { status: farResponse.status, code: farResponse.body?.error?.code ?? null, message: farResponse.body?.error?.message ?? null }
    : null;
  if (!farResponse) failures.push(`${label}: place did not return TOO_FAR at a valid far spot`);
  else {
    if (!String(farResponse.body?.error?.message ?? "").includes("4.5")) {
      failures.push(`${label}: TOO_FAR place message missing reach: ${farResponse.body?.error?.message}`);
    }
  }
  const afterFar = await hands(visitorId ?? "");
  result.afterFar = {
    status: afterFar.status,
    hands: afterFar.body?.hands,
    state: (afterFar.body?.movable_props ?? []).find((prop) => prop.id === propId)?.state ?? null,
  };
  if (afterFar.body?.hands?.[hand]?.id !== propId) failures.push(`${label}: prop left the hand after TOO_FAR`);
  const errorText = await p.locator(`[data-testid="${prefix}-error"]`).innerText().catch(() => "");
  result.errorText = errorText;
  await p.screenshot({ path: path.join(shots, `step3-place-too-far-${mobile ? "390" : "desktop"}.png`) });

  // Put the prop back so the world stays tidy: first its original spot, else any valid spot near Alder.
  let restored = null;
  for (const spot of [{ x: propBefore.x, z: propBefore.z }, ...nearSpots(afterFar.body?.alder ?? alderNow)]) {
    const r = await api(`/api/v1/hands/${encodeURIComponent(visitorId ?? "")}/place`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hand, x: spot.x, z: spot.z }),
    });
    if (r.status === 200) {
      restored = { spot, status: r.status, prop_state: r.body?.prop?.state ?? null };
      break;
    }
  }
  result.restored = restored;
  if (!restored) failures.push(`${label}: could not restore prop after proof`);
  await waitFor(
    async () =>
      (await p.locator(`[data-testid="${prefix}-slot-left"]`).getAttribute("data-prop-id")) !== propId &&
      (await p.locator(`[data-testid="${prefix}-slot-right"]`).getAttribute("data-prop-id")) !== propId,
    8000,
    `${label} hand emptied after restore`,
  );
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
  result.failed = failed;
  result.badResponses = badResponses;
  if (consoleErrors.length || pageErrors.length || failed.length || badResponses.length) {
    failures.push(`${label}: page had console/page/network errors`);
  }
  report.pages[label] = result;
  await ctx.close();
}

const reportAction = { staged: null };
report.staged = await stageReachableProp();
if (report.staged) {
  await sleep(800);
  const check = await hands("Golf4 Stage Probe");
  const stagedProp = (check.body?.movable_props ?? []).find((prop) => prop.id === report.staged.prop_id);
  if (!stagedProp || Number(stagedProp.state.x) !== 2 || Number(stagedProp.state.z) !== -30) {
    failures.push("staged prop did not appear at the reachable live spot");
  } else {
    report.staged.live_after_stage = { x: stagedProp.state.x, z: stagedProp.state.z, held_by: stagedProp.state.held_by };
  }
}
try {
  await runPage("desktop", { width: 1440, height: 900 }, false);
  await runPage("mobile", { width: 390, height: 844 }, true);
} finally {
  restoreStagedProp(report.staged);
  await sleep(500);
  if (report.staged) {
    const propsResp = await api("/api/v1/world/props");
    const restored = propsResp.body?.props?.find((prop) => prop.id === report.staged.prop_id) ?? null;
    report.restored_world_prop = restored
      ? { id: restored.id, state: restored.state, updated_by: restored.updated_by }
      : null;
    if (
      !restored ||
      Number(restored.state?.x) !== Number(report.staged.from.x) ||
      Number(restored.state?.z) !== Number(report.staged.from.z) ||
      restored.state?.held_by ||
      restored.state?.hand ||
      restored.state?.worn_by
    ) {
      failures.push("staged prop was not restored to its original live state");
    }
  }
}

await browser.close();
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "step3-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
