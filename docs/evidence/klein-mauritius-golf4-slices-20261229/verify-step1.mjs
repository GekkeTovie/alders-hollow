// Step 1 live proof: Alder's live read_letter_board actions moved letters into read_letters, shown on desktop and 390px.
// The server is live at world time 09:41 (sleep window); the real read actions completed at 02:24 and 02:26 UTC.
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

async function api(pathname) {
  const r = await fetch(`${LIVE}${pathname}`, { cache: "no-store" });
  let body = null;
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  return { status: r.status, body };
}

function liveReadActions() {
  const out = execSync(
    `ssh -o BatchMode=yes tovie.it.com "cd /home/tovieit/sites/alders-hollow && sqlite3 -json data/alders-hollow.db \\"select id, world_day, world_minute, action_type, target_location, reason_why, speech, decision_source, created_at, payload_json from action_log where action_type='read_letter_board' order by id desc limit 5;\\""`,
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
  if (!out) return [];
  return JSON.parse(out).map((row) => {
    let payload = null;
    try {
      payload = JSON.parse(row.payload_json);
    } catch {
      payload = null;
    }
    return {
      id: row.id,
      world_day: row.world_day,
      world_minute: row.world_minute,
      created_at: row.created_at,
      target_location: row.target_location,
      reason_why: row.reason_why,
      speech: row.speech,
      decision_source: row.decision_source,
      letter_board: payload?.letter_board ?? null,
    };
  });
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});

async function openPage(viewport, mobile) {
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
  await p.waitForTimeout(3500);
  if (mobile) {
    await p.waitForSelector('[data-testid="mobile-letter-button"]', { timeout: 15000 });
    await p.locator('[data-testid="mobile-letter-button"]').click();
  }
  const prefix = mobile ? "mobile-letter" : "letter";
  await p.waitForSelector(`[data-testid="${prefix}-panel"]`, { timeout: 15000 });
  await p.waitForSelector(`[data-testid="${prefix}-read-count"]`, { timeout: 12000 });
  await p.waitForTimeout(800);
  return { ctx, p, resp, prefix, mobile, consoleErrors, pageErrors, failed, badResponses };
}

const view = await api("/api/v1/letter-board?visitor_id=Golf4%20Read%20Check");
if (view.status !== 200) failures.push(`letter-board status ${view.status}`);
const board = view.body.board;
const now = await api("/api/v1/now");
const actions = liveReadActions();

report.liveState = {
  at: new Date().toISOString(),
  world: now.body?.world ?? null,
  board: {
    count: board.count,
    remaining: board.remaining,
    read_count: board.read_count,
    waiting: board.letters,
    read_letters: board.read_letters,
  },
  read_actions: actions,
};

if (board.read_count < 2) failures.push(`read_count is ${board.read_count}, expected at least 2`);
if (board.read_letters.length < 2) failures.push(`read_letters has ${board.read_letters.length} entries`);
for (const text of ["Hello Alder, the letter board is open!", "A second short note from the desk."]) {
  if (!board.read_letters.some((letter) => letter.text === text && letter.read_by === "alder")) {
    failures.push(`read_letters is missing live-read letter: ${text}`);
  }
}
if (board.letters.some((letter) => board.read_letters.some((read) => read.id === letter.id))) {
  failures.push("a read letter is still in the waiting queue");
}
const completedReads = actions.filter((action) => action.letter_board && action.letter_board.read_letter_id);
if (completedReads.length < 2) failures.push(`expected at least 2 live read_letter_board action logs, got ${completedReads.length}`);
for (const action of completedReads) {
  if (typeof action.letter_board.count_after !== "number" || action.letter_board.count_after > 2) {
    failures.push(`unexpected count_after in action ${action.id}: ${JSON.stringify(action.letter_board)}`);
  }
  if (!board.read_letters.some((letter) => letter.id === action.letter_board.read_letter_id)) {
    failures.push(`action ${action.id} read letter missing from read_letters: ${action.letter_board.read_letter_id}`);
  }
  if (!String(action.speech ?? "").includes("I read the letter from")) {
    failures.push(`action ${action.id} speech missing read line: ${action.speech}`);
  }
}
const firstRead = completedReads.find((action) => action.letter_board.read_count === 1);
const secondRead = completedReads.find((action) => action.letter_board.read_count === 2);
report.measurement = {
  initial_test_queue: 3,
  first_read: firstRead
    ? { at: firstRead.created_at, letter_id: firstRead.letter_board.read_letter_id, count_after: firstRead.letter_board.count_after, read_count: firstRead.letter_board.read_count }
    : null,
  second_read: secondRead
    ? { at: secondRead.created_at, letter_id: secondRead.letter_board.read_letter_id, count_after: secondRead.letter_board.count_after, read_count: secondRead.letter_board.read_count }
    : null,
  current_read_list: board.read_letters.map((letter) => ({ id: letter.id, text: letter.text, read_by: letter.read_by, read_at: letter.read_at })),
};
if (!firstRead || !secondRead) failures.push("live action log did not show first and second reads");
if (firstRead && !(firstRead.letter_board.count_after < 3)) failures.push("first live read did not lower the queue from 3");

for (const [label, viewport, mobile] of [
  ["desktop", { width: 1440, height: 900 }, false],
  ["mobile", { width: 390, height: 844 }, true],
]) {
  const page = await openPage(viewport, mobile);
  const { p, resp, prefix, consoleErrors, pageErrors, failed, badResponses } = page;
  const readCountText = await p.locator(`[data-testid="${prefix}-read-count"]`).innerText();
  const readListText = await p.locator(`[data-testid="${prefix}-read-letters"]`).innerText();
  const panelText = await p.locator(`[data-testid="${prefix}-panel"]`).innerText();
  const overflow = mobile ? await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1) : false;
  await p.screenshot({ path: path.join(shots, `step1-read-${mobile ? "390" : "desktop"}.png`) });
  report.pages[label] = {
    status: resp?.status() ?? null,
    readCountText,
    readListText,
    panelText: panelText.slice(0, 600),
    overflow,
    consoleErrors,
    pageErrors,
    failed,
    badResponses,
  };
  if (!readCountText.includes(String(board.read_count))) failures.push(`${label} read count text: ${readCountText}`);
  if (!readListText.includes("A second short note from the desk.")) failures.push(`${label} read list missing live-read letter`);
  if (!readListText.includes("read by alder")) failures.push(`${label} read list missing read_by`);
  if (!panelText.includes(`${board.count}/12 letters`)) failures.push(`${label} queue count text: ${panelText.slice(0, 200)}`);
  if (overflow) failures.push(`${label} has horizontal overflow`);
  if (consoleErrors.length || pageErrors.length || failed.length || badResponses.length) {
    failures.push(`${label} page had console/page/network errors`);
  }
  await page.ctx.close();
}

await browser.close();
report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "step1-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ verdict: report.verdict, failures, measurement: report.measurement, pages: report.pages }, null, 2));
process.exit(failures.length === 0 ? 0 : 1);
