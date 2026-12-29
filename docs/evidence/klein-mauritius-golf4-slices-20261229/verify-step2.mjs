// Step 2 live proof: the authenticated cleanup route removes the test letters and the board starts empty.
// Before and after states are captured on desktop and 390px; pages are opened one at a time for stable software WebGL.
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
const ORIGINAL_TEST_IDS = ["letter-7a61a795", "letter-dc8e1b2d", "letter-9832aa02"];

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

async function board() {
  const r = await api("/api/v1/letter-board");
  if (r.status !== 200) throw new Error(`letter-board status ${r.status}`);
  return r.body.board;
}

function workerToken() {
  const out = execSync(
    "ssh -o BatchMode=yes tovie.it.com \"grep '^TRELLIS_WORKER_TOKEN=' /home/tovieit/sites/alders-hollow/.env | head -1\"",
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
  );
  const line = out.trim();
  const raw = line.includes("=") ? line.slice(line.indexOf("=") + 1).trim() : line;
  return raw.replace(/^["']|["']$/g, "");
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});

async function capturePage(label, viewport, mobile) {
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
  await p.waitForTimeout(5000);
  if (mobile) {
    await p.waitForSelector('[data-testid="mobile-letter-button"]', { timeout: 20000 });
    await p.locator('[data-testid="mobile-letter-button"]').click();
  }
  const prefix = mobile ? "mobile-letter" : "letter";
  await p.waitForSelector(`[data-testid="${prefix}-panel"]`, { timeout: 20000 });
  await p.waitForSelector(`[data-testid="${prefix}-read-count"]`, { timeout: 15000 });
  await p.waitForTimeout(900);
  const text = await p.locator(`[data-testid="${prefix}-panel"]`).innerText();
  const readCount = await p.locator(`[data-testid="${prefix}-read-count"]`).innerText();
  const readList = await p.locator(`[data-testid="${prefix}-read-letters"]`).innerText();
  const overflow = mobile ? await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1) : false;
  return { ctx, p, resp, label, text, readCount, readList, overflow, consoleErrors, pageErrors, failed, badResponses };
}

async function closeCapture(page, stage) {
  await page.p.screenshot({ path: path.join(shots, `step2-${stage}-${page.label === "mobile" ? "390" : "desktop"}.png`) });
  const result = {
    status: page.resp?.status() ?? null,
    text: page.text.slice(0, 500),
    readCount: page.readCount,
    readList: page.readList,
    overflow: page.overflow,
    consoleErrors: page.consoleErrors,
    pageErrors: page.pageErrors,
    failed: page.failed,
    badResponses: page.badResponses,
  };
  if (page.consoleErrors.length || page.pageErrors.length || page.failed.length || page.badResponses.length) {
    failures.push(`${page.label} ${stage}: page had console/page/network errors`);
  }
  if (page.overflow) failures.push(`${page.label} ${stage}: horizontal overflow`);
  await page.ctx.close();
  return result;
}

const before = await board();
const beforeIds = [...new Set([...before.letters.map((l) => l.id), ...before.read_letters.map((l) => l.id)])];
report.before = {
  count: before.count,
  read_count: before.read_count,
  waiting: before.letters.map((l) => ({ id: l.id, text: l.text, visitor_id: l.visitor_id })),
  read: before.read_letters.map((l) => ({ id: l.id, text: l.text, visitor_id: l.visitor_id })),
  ids: beforeIds,
  original_test_ids_present: ORIGINAL_TEST_IDS.filter((id) => beforeIds.includes(id)),
};
if (beforeIds.length === 0) failures.push("board was already empty before cleanup evidence");
for (const id of ORIGINAL_TEST_IDS) {
  if (!beforeIds.includes(id)) failures.push(`original test letter missing before cleanup: ${id}`);
}

// Before state on both viewports.
for (const [label, viewport, mobile] of [
  ["desktop", { width: 1440, height: 900 }, false],
  ["mobile", { width: 390, height: 844 }, true],
]) {
  const page = await capturePage(label, viewport, mobile);
  const entry = await closeCapture(page, "before");
  report.pages[label] = { before: entry };
  if (!entry.text.includes(`${before.count}/12 letters`)) failures.push(`${label} before count missing: ${entry.text.slice(0, 120)}`);
  if (!entry.readCount.includes(String(before.read_count))) failures.push(`${label} before read count missing: ${entry.readCount}`);
}

// The cleanup route must reject requests without the worker token.
const noAuth = await api("/api/v1/letter-board/letters", {
  method: "DELETE",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ids: beforeIds }),
});
report.noAuth = { status: noAuth.status, code: noAuth.body?.error?.code ?? null };
if (noAuth.status !== 401 || noAuth.body?.error?.code !== "UNAUTHORIZED") {
  failures.push(`no-auth cleanup was not 401 UNAUTHORIZED: ${noAuth.status} ${JSON.stringify(noAuth.body)}`);
}

// Cleanup with the real worker token; never print the token.
const token = workerToken();
if (!token) failures.push("worker token not available on the server");
const removed = await api("/api/v1/letter-board/letters", {
  method: "DELETE",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify({ ids: beforeIds }),
});
report.removed = {
  status: removed.status,
  removed: removed.body?.removed ?? null,
  removed_ids: removed.body?.removed_ids ?? null,
  board: removed.body?.board
    ? {
        count: removed.body.board.count,
        read_count: removed.body.board.read_count,
        letters: removed.body.board.letters.length,
        read_letters: removed.body.board.read_letters.length,
      }
    : null,
};
if (removed.status !== 200) failures.push(`cleanup status ${removed.status}: ${JSON.stringify(removed.body)}`);
if (removed.body?.removed !== beforeIds.length) failures.push(`cleanup removed ${removed.body?.removed}, expected ${beforeIds.length}`);
for (const id of ORIGINAL_TEST_IDS) {
  if (!(removed.body?.removed_ids ?? []).includes(id)) failures.push(`cleanup did not report original test letter ${id}`);
}
if (removed.body?.board?.count !== 0 || removed.body?.board?.read_count !== 0) {
  failures.push("board not empty in cleanup response");
}

const after = await board();
const propsResp = await api("/api/v1/world/props");
const boardProp = propsResp.body?.props?.find((prop) => prop.id === "letter_board:roost") ?? null;
report.after = {
  count: after.count,
  remaining: after.remaining,
  read_count: after.read_count,
  letters: after.letters.length,
  read_letters: after.read_letters.length,
  prop_state: boardProp
    ? {
        letters: Array.isArray(boardProp.state?.letters) ? boardProp.state.letters.length : null,
        read_letters: Array.isArray(boardProp.state?.read_letters) ? boardProp.state.read_letters.length : null,
        updated_by: boardProp.updated_by ?? null,
      }
    : null,
};
if (after.count !== 0 || after.read_count !== 0 || after.letters.length !== 0 || after.read_letters.length !== 0) {
  failures.push("board is not empty after cleanup");
}
if (!boardProp || (boardProp.state?.letters ?? []).length !== 0 || (boardProp.state?.read_letters ?? []).length !== 0) {
  failures.push("world_props_state still holds letters after cleanup");
}

// After state on both viewports.
for (const [label, viewport, mobile] of [
  ["desktop", { width: 1440, height: 900 }, false],
  ["mobile", { width: 390, height: 844 }, true],
]) {
  const page = await capturePage(label, viewport, mobile);
  const entry = await closeCapture(page, "clean");
  report.pages[label].after = entry;
  if (!entry.text.includes("0/12 letters")) failures.push(`${label} after count missing: ${entry.text.slice(0, 160)}`);
  if (!entry.readCount.includes("0")) failures.push(`${label} after read count not 0: ${entry.readCount}`);
  if (!entry.readList.includes("No letters read yet")) failures.push(`${label} after read list not empty: ${entry.readList}`);
}

await browser.close();
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "step2-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
