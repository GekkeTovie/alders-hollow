// Step 2 live proof: pickup is refused with TOO_FAR and a clear message on desktop and 390px.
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
const report = { at: new Date().toISOString(), base: LIVE, pages: {}, failures: [] };
const failures = report.failures;
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

async function open(id, viewport) {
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
  await p.waitForTimeout(4000);
  return { ctx, p, resp, consoleErrors, pageErrors, failed, id };
}

async function waitFor(check, timeoutMs = 9000, label = "condition") {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (await check()) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  failures.push(`timeout: ${label}`);
  return false;
}

async function pickFar(p, visitorId) {
  const viewResp = await fetch(`${LIVE}/api/v1/hands/${encodeURIComponent(visitorId)}`, { cache: "no-store" });
  const view = await viewResp.json();
  const free = (view.movable_props ?? []).filter((prop) => !prop.state?.held_by && !prop.state?.worn_by);
  const withDist = free.map((prop) => ({ id: prop.id, label: prop.label, d: dist(view.alder, prop.state), x: prop.state.x, z: prop.state.z }));
  const far = withDist.filter((prop) => prop.d > view.reach).sort((a, b) => b.d - a.d)[0];
  return { viewStatus: viewResp.status, alder: view.alder, reach: view.reach, withDist, far };
}

async function runPage(id, viewport, mobile) {
  const page = await open(id, viewport);
  const { p, resp, consoleErrors, pageErrors, failed } = page;
  const prefix = mobile ? "mobile-hands" : "hands";
  if (mobile) {
    await p.waitForSelector('[data-testid="mobile-hands-button"]', { timeout: 15000 });
    await p.locator('[data-testid="mobile-hands-button"]').click();
  }
  await p.waitForSelector(`[data-testid="${prefix}-panel"]`, { timeout: 15000 });
  await p.waitForSelector(`[data-testid="${prefix}-reach"]`, { timeout: 12000 });
  const visitorId = await p.evaluate(() => window.sessionStorage.getItem("alder.visitor_id"));
  if (!visitorId) failures.push(`${id}: missing visitor id`);
  const info = await pickFar(p, visitorId ?? "");
  if (info.viewStatus !== 200) failures.push(`${id}: hands view status ${info.viewStatus}`);
  if (!info.alder || !(info.reach > 0)) failures.push(`${id}: missing alder/reach in hands view`);
  if (!info.far) failures.push(`${id}: no prop beyond reach (dists ${JSON.stringify(info.withDist)})`);
  const reachText = await p.locator(`[data-testid="${prefix}-reach"]`).innerText();
  if (!reachText.includes(`reach ${info.reach} m`)) failures.push(`${id}: reach text mismatch: ${reachText}`);

  const result = { status: resp?.status() ?? null, visitorId, alder: info.alder, reach: info.reach, dists: info.withDist, far: info.far, reachText };
  if (info.far) {
    await p.locator(`[data-testid="${prefix}-pickup-${info.far.id}"]`).click();
    await waitFor(async () => (await p.locator(`[data-testid="${prefix}-error"]`).count()) > 0, 9000, `${id} hands error`);
    const errorText = (await p.locator(`[data-testid="${prefix}-error"]`).innerText().catch(() => "")) ?? "";
    result.errorText = errorText;
    if (!errorText.includes("too far away")) failures.push(`${id}: unclear error message: ${errorText}`);
    const stateAfter = await p.evaluate(async (vid) => {
      const r = await fetch(`/api/v1/hands/${encodeURIComponent(vid)}`);
      return r.json();
    }, visitorId);
    result.handsAfter = stateAfter.hands;
    if (stateAfter.hands?.left || stateAfter.hands?.right) failures.push(`${id}: hand filled despite TOO_FAR`);

    // Same refusal at the API boundary.
    const direct = await fetch(`${LIVE}/api/v1/hands/${encodeURIComponent(visitorId)}/pickup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prop_id: info.far.id }),
    });
    const directBody = await direct.json().catch(() => ({}));
    result.api = { status: direct.status, code: directBody?.error?.code ?? null, message: directBody?.error?.message ?? null };
    if (direct.status !== 409 || result.api.code !== "TOO_FAR") failures.push(`${id}: API expected 409 TOO_FAR, got ${direct.status} ${result.api.code}`);
  }

  const shot = path.join(shots, mobile ? "step2-too-far-390.png" : "step2-too-far-desktop.png");
  await p.screenshot({ path: shot });
  result.screenshot = shot;
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
  result.failed = failed;
  if (consoleErrors.length || pageErrors.length) failures.push(`${id}: console/page errors`);
  if (failed.length) failures.push(`${id}: failed requests`);
  report.pages[id] = result;
  await page.ctx.close();
}

await runPage("desktop", { width: 1440, height: 900 }, false);
await runPage("mobile", { width: 390, height: 844 }, true);
await browser.close();
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "step2-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
