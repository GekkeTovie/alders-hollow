// Step 3 live proof: Roost letter board queue, per-visitor rate limit and 3D board model on desktop and 390px.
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

async function openPage(viewport, url = LIVE + "/", waitMs = 4000) {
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
  const resp = await p.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(waitMs);
  return { ctx, p, resp, consoleErrors, pageErrors, failed, badResponses };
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

async function apiBoard(visitorId) {
  const r = await fetch(`${LIVE}/api/v1/letter-board?visitor_id=${encodeURIComponent(visitorId)}`, { cache: "no-store" });
  return { status: r.status, body: await r.json() };
}

async function apiProps() {
  const r = await fetch(`${LIVE}/api/v1/world/props`, { cache: "no-store" });
  const body = await r.json();
  return body.props?.find((prop) => prop.id === "letter_board:roost") ?? null;
}

async function debugBoard(p) {
  return p.evaluate(() => {
    const props = window.__alderMovableVisuals?.props;
    if (!Array.isArray(props)) return null;
    return props.find((prop) => prop.id === "letter_board:roost") ?? null;
  });
}

async function postFromUi(p, prefix, text) {
  await p.locator(`[data-testid="${prefix}-input"]`).fill(text);
  await p.locator(`[data-testid="${prefix}-submit"]`).click();
  await waitFor(async () => (await p.locator(`[data-testid="${prefix}-note"]`).count()) > 0, 9000, `${prefix} note after submit`);
  return p.locator(`[data-testid="${prefix}-note"]`).innerText();
}

// Desktop 1440x900.
{
  const page = await openPage({ width: 1440, height: 900 });
  const { p, resp, consoleErrors, pageErrors, failed, badResponses } = page;
  await p.waitForSelector('[data-testid="letter-panel"]', { timeout: 15000 });
  await p.waitForSelector('[data-testid="letter-quota"]', { timeout: 12000 });
  await waitFor(async () => Boolean(await debugBoard(p)), 10000, "desktop board debug visual");
  const visitorId = await p.evaluate(() => window.sessionStorage.getItem("alder.visitor_id"));
  if (!visitorId) failures.push("desktop: missing visitor id");
  const initial = await apiBoard(visitorId ?? "");
  if (initial.status !== 200) failures.push(`desktop: initial board status ${initial.status}`);
  const board3d = await debugBoard(p);
  const result = { status: resp?.status() ?? null, visitorId, initialBoard: initial.body.board, board3d };
  if (!board3d) failures.push("desktop: letter board 3D visual missing");
  else if (board3d.model !== "letter_board" || board3d.anchor !== "ground" || board3d.attachedTo !== "ground" || !board3d.visible) {
    failures.push(`desktop: letter board 3D pose unexpected: ${JSON.stringify(board3d)}`);
  }
  const quotaBefore = await p.locator('[data-testid="letter-quota"]').innerText();
  if (!quotaBefore.includes("2 more of 2 per 10 min")) failures.push(`desktop: initial quota text: ${quotaBefore}`);

  const firstText = "Hello Alder, the letter board is open!";
  const firstNote = await postFromUi(p, "letter", firstText);
  await waitFor(async () => (await p.locator('[data-testid="letter-quota"]').innerText()).includes("1 more of 2"), 9000, "desktop quota after first");
  const afterFirst = await apiBoard(visitorId ?? "");
  const propAfterFirst = await apiProps();
  const secondText = "A second short note from the desk.";
  const secondNote = await postFromUi(p, "letter", secondText);
  await waitFor(async () => (await p.locator('[data-testid="letter-quota"]').innerText()).includes("0 more of 2"), 9000, "desktop quota after second");
  const afterSecond = await apiBoard(visitorId ?? "");
  const propAfterSecond = await apiProps();
  result.quotaBefore = quotaBefore;
  result.firstNote = firstNote;
  result.secondNote = secondNote;
  result.afterFirst = afterFirst.body.board;
  result.afterSecond = afterSecond.body.board;
  result.lettersOnBoard = afterSecond.body.board.letters.map((letter) => letter.text);
  result.propAfterFirst = propAfterFirst ? { id: propAfterFirst.id, kind: propAfterFirst.kind, updated_by: propAfterFirst.updated_by, letters: propAfterFirst.state?.letters?.length } : null;
  result.propAfterSecond = propAfterSecond ? { id: propAfterSecond.id, kind: propAfterSecond.kind, updated_by: propAfterSecond.updated_by, letters: propAfterSecond.state?.letters?.length, recent: propAfterSecond.state?.recent } : null;

  if (afterFirst.body.board.count !== initial.body.board.count + 1) failures.push("desktop: board count did not increase after first letter");
  if (!afterFirst.body.board.letters.some((letter) => letter.text === firstText)) failures.push("desktop: first letter not on live board");
  if (!afterFirst.body.board.letters.some((letter) => letter.visitor_id === visitorId)) failures.push("desktop: first letter visitor mismatch");
  if (afterFirst.body.board.visitor?.remaining !== 1) failures.push("desktop: quota remaining should be 1 after first");
  if (afterSecond.body.board.count !== initial.body.board.count + 2) failures.push("desktop: board count did not increase after second letter");
  if (!afterSecond.body.board.letters.some((letter) => letter.text === secondText)) failures.push("desktop: second letter not on live board");
  if (afterSecond.body.board.visitor?.remaining !== 0) failures.push("desktop: quota remaining should be 0 after second");
  if (!propAfterSecond || propAfterSecond.kind !== "letter_board") failures.push("desktop: world_props_state has no letter board");
  if (propAfterSecond && (propAfterSecond.state.letters?.length ?? 0) !== afterSecond.body.board.count) failures.push("desktop: world_props_state letters count differs from view");

  // Third letter: the HUD refuses locally with a clear message (no 429 console error).
  await p.locator('[data-testid="letter-input"]').fill("This third letter should be stopped.");
  await p.locator('[data-testid="letter-submit"]').click();
  await waitFor(async () => (await p.locator('[data-testid="letter-error"]').count()) > 0, 6000, "desktop local rate limit message");
  const errorText = (await p.locator('[data-testid="letter-error"]').innerText().catch(() => "")) ?? "";
  result.rateLimitMessage = errorText;
  if (!errorText.includes("You left enough letters")) failures.push(`desktop: unclear rate limit message: ${errorText}`);
  const afterThird = await apiBoard(visitorId ?? "");
  if (afterThird.body.board.count !== afterSecond.body.board.count) failures.push("desktop: third letter should not be stored");

  // Server rate limit still enforced at the API boundary.
  const direct = await fetch(`${LIVE}/api/v1/letter-board/letters`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ visitor_id: visitorId, text: "Direct API third letter." }),
  });
  const directBody = await direct.json().catch(() => ({}));
  result.apiRateLimit = {
    status: direct.status,
    code: directBody?.error?.code ?? null,
    retryAfter: direct.headers.get("retry-after"),
    retryAfterSeconds: directBody?.error?.retry_after_seconds ?? null,
  };
  if (direct.status !== 429 || result.apiRateLimit.code !== "RATE_LIMITED") failures.push(`desktop: API rate limit expected 429 RATE_LIMITED, got ${direct.status} ${result.apiRateLimit.code}`);

  const shot = path.join(shots, "step3-letter-board-desktop.png");
  await p.screenshot({ path: shot });
  result.screenshot = shot;
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
  result.failed = failed;
  result.badResponses = badResponses;
  if (consoleErrors.length || pageErrors.length) failures.push("desktop: console/page errors");
  if (failed.length || badResponses.length) failures.push("desktop: failed requests or 4xx/5xx responses in browser");
  report.pages.desktop = result;
  await page.ctx.close();
}

// Mobile 390px.
{
  const page = await openPage({ width: 390, height: 844 });
  const { p, resp, consoleErrors, pageErrors, failed, badResponses } = page;
  await p.waitForSelector('[data-testid="mobile-letter-button"]', { timeout: 15000 });
  await p.locator('[data-testid="mobile-letter-button"]').click();
  await p.waitForSelector('[data-testid="mobile-letter-panel"]', { timeout: 10000 });
  await p.waitForSelector('[data-testid="mobile-letter-quota"]', { timeout: 12000 });
  await waitFor(async () => Boolean(await debugBoard(p)), 10000, "mobile board debug visual");
  const visitorId = await p.evaluate(() => window.sessionStorage.getItem("alder.visitor_id"));
  if (!visitorId) failures.push("mobile: missing visitor id");
  const initial = await apiBoard(visitorId ?? "");
  const board3d = await debugBoard(p);
  const overflowX = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  const result = { status: resp?.status() ?? null, visitorId, initialBoard: initial.body.board, board3d, overflowX };
  if ((resp?.status() ?? 0) !== 200) failures.push("mobile: status");
  if (overflowX) failures.push("mobile: overflowX");
  if (!board3d || board3d.model !== "letter_board" || board3d.anchor !== "ground") failures.push("mobile: letter board 3D visual missing or misplaced");

  const mobileText = "A short hello from the 390px letter board.";
  const mobileNote = await postFromUi(p, "mobile-letter", mobileText);
  await waitFor(async () => (await p.locator('[data-testid="mobile-letter-quota"]').innerText()).includes("1 more of 2"), 9000, "mobile quota after letter");
  const after = await apiBoard(visitorId ?? "");
  result.note = mobileNote;
  result.after = after.body.board;
  if (after.body.board.count !== initial.body.board.count + 1) failures.push("mobile: board count did not increase");
  if (!after.body.board.letters.some((letter) => letter.text === mobileText)) failures.push("mobile: letter not on live board");
  if (after.body.board.visitor?.remaining !== 1) failures.push("mobile: quota remaining should be 1");
  const mobileBoard = await debugBoard(p);
  result.board3dAfter = mobileBoard;
  const shot = path.join(shots, "step3-letter-board-390.png");
  await p.screenshot({ path: shot });
  result.screenshot = shot;
  result.consoleErrors = consoleErrors;
  result.pageErrors = pageErrors;
  result.failed = failed;
  result.badResponses = badResponses;
  if (consoleErrors.length || pageErrors.length) failures.push("mobile: console/page errors");
  if (failed.length || badResponses.length) failures.push("mobile: failed requests or 4xx/5xx responses in browser");
  report.pages.mobile = result;
  await page.ctx.close();
}

// Orbit view of the Roost with the 3D letter board (desktop).
{
  const view = await openPage({ width: 1440, height: 900 }, LIVE + "/?debugLocation=roost", 6000);
  const { p, resp, consoleErrors, pageErrors, failed, badResponses } = view;
  await waitFor(async () => Boolean(await debugBoard(p)), 10000, "roost board debug visual");
  const board3d = await debugBoard(p);
  const shot = path.join(shots, "step3-roost-board.png");
  await p.screenshot({ path: shot });
  report.pages.roostView = {
    status: resp?.status() ?? null,
    board3d,
    screenshot: shot,
    consoleErrors,
    pageErrors,
    failed,
    badResponses,
  };
  if ((resp?.status() ?? 0) !== 200) failures.push("roost view status");
  if (!board3d || board3d.model !== "letter_board" || !board3d.visible) failures.push("roost view: board visual missing");
  if (consoleErrors.length || pageErrors.length || failed.length || badResponses.length) failures.push("roost view: console/request errors");
  await view.ctx.close();
}

await browser.close();
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "step3-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
