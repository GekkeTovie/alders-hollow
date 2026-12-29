// Golf 7 live proof: Alder notices a moved prop and its return on desktop and 390px.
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
  staged: [],
  before: null,
  pages: {},
  serverRefusals: null,
  after: null,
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

function summarizeNotebook(body) {
  const n = body?.notebook;
  if (!n) return null;
  return {
    prop_id: n.prop_id,
    label: n.label,
    x: n.x,
    z: n.z,
    cooldown_ms: n.cooldown_ms,
    notes: n.notes.map((note) => ({
      id: note.id,
      kind: note.kind,
      prop_id: note.prop_id,
      label: note.label,
      x: note.x,
      z: note.z,
      home_x: note.home_x,
      home_z: note.home_z,
      text: note.text,
      created_by: note.created_by,
      created_at: note.created_at,
    })),
    places: n.places.map((place) => ({
      prop_id: place.prop_id,
      slug: place.slug,
      status: place.status,
      x: place.x,
      z: place.z,
      home_x: place.home_x,
      home_z: place.home_z,
      last_note_kind: place.last_note_kind,
      note_count: place.note_count,
    })),
    counts: n.counts,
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

function snapshotCup() {
  const raw = ssh(
    `${REMOTE_DB} "SELECT state_json FROM world_props_state WHERE id = 'item:brass_cup'"`,
  );
  return JSON.parse(raw);
}

function stageCup(x, z, label) {
  const state = snapshotCup();
  const next = { ...state, x, z, held_by: null, hand: null, worn_by: null };
  const json = JSON.stringify(next).replace(/'/g, "''");
  const now = new Date().toISOString();
  ssh(
    REMOTE_DB,
    `UPDATE world_props_state SET state_json = '${json}', updated_at = '${now}', updated_by = 'Golf7 Live' WHERE id = 'item:brass_cup';\n`,
  );
  const verify = snapshotCup();
  if (verify.x !== x || verify.z !== z) {
    failures.push(`stage ${label}: cup is at (${verify.x}, ${verify.z})`);
  }
  report.staged.push({
    label,
    at: now,
    previous: { x: state.x, z: state.z },
    next: { x: verify.x, z: verify.z, home_x: verify.home_x, home_z: verify.home_z },
  });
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
  const observeResponses = [];
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 240));
  });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 240)));
  p.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`.slice(0, 240)));
  p.on("response", (r) => {
    const url = r.url();
    if (r.status() >= 400) badResponses.push(`${r.status()} ${url}`.slice(0, 240));
    if (url.includes("/api/v1/notebook/observe") && r.request().method() === "POST") {
      const entry = { at: new Date().toISOString(), status: r.status(), body: null };
      observeResponses.push(entry);
      void r
        .json()
        .then((body) => {
          entry.body = body;
        })
        .catch(() => {});
    }
  });
  return { consoleErrors, pageErrors, failed, badResponses, observeResponses };
}

async function clickCheck(p, label) {
  const button = p.getByTestId(`${label}-check`);
  await button.waitFor({ state: "visible", timeout: 15000 });
  await button.click();
}

try {
  report.before = summarizeNotebook((await api("/api/v1/notebook")).body);
  const originalCup = snapshotCup();
  report.originalCup = originalCup;
  stageCup(2, -29, "moved-first");
  report.beforeStaged = summarizeNotebook((await api("/api/v1/notebook")).body);

  // ---------------- Desktop 1440x900 ----------------
  {
    const label = "desktop";
    const prefix = "notebook";
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const listeners = await attachPage(p);
    const response = await p.goto(LIVE, { waitUntil: "domcontentloaded", timeout: 45000 });
    await p.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    const panel = p.getByTestId(`${prefix}-panel`);
    await panel.waitFor({ state: "visible", timeout: 20000 });
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-latest-text`).innerText().catch(() => "")).includes("Small brass cup is no longer"),
      15000,
      `${label}: first moved note`,
    );
    const firstNoteText = await p.getByTestId(`${prefix}-latest-text`).innerText();
    await waitFor(
      async () => listeners.observeResponses.some((entry) => entry.body?.note?.kind === "moved"),
      10000,
      `${label}: first moved observe response`,
    );
    const firstEntry = listeners.observeResponses.find((entry) => entry.body?.note?.kind === "moved") ?? null;
    const firstNote = firstEntry?.body?.note ?? null;
    const firstPlace = {
      status: await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-status"),
      x: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-x")),
      z: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-z")),
      homeX: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-home-x")),
      homeZ: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-home-z")),
      noteCount: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-note-count")),
    };
    // Second move inside the 10 s rest period: no new note, position tracks the move.
    // Stage and check immediately, before any screenshot or slow work, to stay inside the rest.
    stageCup(2.6, -29.2, "moved-during-cooldown");
    const suppressedAt = Date.now();
    await clickCheck(p, prefix);
    await waitFor(
      async () => listeners.observeResponses.some((entry) => entry.body?.changed === true && entry.body?.note === null),
      10000,
      `${label}: suppressed observe response`,
    );
    const suppressedEntry =
      listeners.observeResponses.find((entry) => entry.body?.changed === true && entry.body?.note === null) ?? null;
    const suppressedBody = suppressedEntry?.body ?? null;
    const suppressedNotes = suppressedBody?.notebook?.notes?.length ?? -1;
    const suppressedPlace = {
      status: await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-status"),
      x: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-x")),
      z: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-z")),
    };
    const suppressedText = await p.getByTestId(`${prefix}-latest-text`).innerText();
    const cooldownElapsedMs = suppressedEntry ? Date.parse(suppressedEntry.at) - Date.parse(firstNote?.created_at ?? suppressedEntry.at) : -1;
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, "notebook-moved-desktop.png") });

    // After the rest period one pending note for the latest moved position appears.
    const waitUntil = Date.parse(firstNote?.created_at ?? new Date().toISOString()) + 10_800;
    if (waitUntil > Date.now()) await sleep(waitUntil - Date.now());
    await clickCheck(p, prefix);
    await waitFor(
      async () =>
        listeners.observeResponses.some(
          (entry) => entry.body?.note?.kind === "moved" && entry.body?.note?.x === 2.6 && entry.body?.note?.z === -29.2,
        ),
      10000,
      `${label}: pending note after rest`,
    );
    const pendingEntry =
      listeners.observeResponses.find(
        (entry) => entry.body?.note?.kind === "moved" && entry.body?.note?.x === 2.6 && entry.body?.note?.z === -29.2,
      ) ?? null;
    const pendingNote = pendingEntry?.body?.note ?? null;
    const pendingNotes = pendingEntry?.body?.notebook?.notes?.length ?? -1;
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-latest-text`).innerText().catch(() => "")).includes("(2.6, -29.2)"),
      10000,
      `${label}: pending note visible`,
    );
    const pendingText = await p.getByTestId(`${prefix}-latest-text`).innerText();
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, "notebook-second-desktop.png") });

    // Put the cup back on its fixed place after the rest period: Alder notes the return.
    await sleep(10_800);
    stageCup(4.5, -27, "returned-home");
    await clickCheck(p, prefix);
    await waitFor(
      async () => listeners.observeResponses.some((entry) => entry.body?.note?.kind === "returned"),
      10000,
      `${label}: returned observe response`,
    );
    const returnedEntry = listeners.observeResponses.find((entry) => entry.body?.note?.kind === "returned") ?? null;
    const returnedNote = returnedEntry?.body?.note ?? null;
    const returnedNotes = returnedEntry?.body?.notebook?.notes?.length ?? -1;
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-latest-text`).innerText().catch(() => "")).includes("back in its fixed place"),
      10000,
      `${label}: returned note visible`,
    );
    const returnedText = await p.getByTestId(`${prefix}-latest-text`).innerText();
    const returnedPlace = {
      status: await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-status"),
      x: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-x")),
      z: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-z")),
      homeX: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-home-x")),
      homeZ: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-home-z")),
      noteCount: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-note-count")),
    };
    const noteCountDom = await p.getByTestId(`${prefix}-note`).count();
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, "notebook-returned-desktop.png") });
    const layout = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="notebook-panel"]');
      const rect = el ? el.getBoundingClientRect() : null;
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        panel: rect
          ? {
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              top: Math.round(rect.top),
              bottom: Math.round(rect.bottom),
              scrollWidth: el?.scrollWidth ?? 0,
              clientWidth: el?.clientWidth ?? 0,
            }
          : null,
      };
    });
    await ctx.close();

    report.pages.desktop = {
      status: response?.status() ?? 0,
      viewport: { width: 1440, height: 900 },
      firstNote,
      firstNoteText,
      firstPlace,
      suppressed: {
        at: suppressedEntry?.at ?? null,
        cooldownElapsedMs,
        changed: suppressedBody?.changed ?? null,
        note: suppressedBody?.note ?? null,
        notes: suppressedNotes,
        place: suppressedPlace,
        latestTextUnchanged: suppressedText === firstNoteText,
        stagedAt: new Date(suppressedAt).toISOString(),
      },
      pending: {
        note: pendingNote,
        notes: pendingNotes,
        text: pendingText,
      },
      returned: {
        note: returnedNote,
        notes: returnedNotes,
        text: returnedText,
        place: returnedPlace,
        domNotes: noteCountDom,
      },
      observeCalls: listeners.observeResponses.map((entry) => ({
        at: entry.at,
        status: entry.status,
        changed: entry.body?.changed ?? null,
        observed: entry.body?.observed ?? null,
        noteKind: entry.body?.note?.kind ?? null,
        noteX: entry.body?.note?.x ?? null,
        noteZ: entry.body?.note?.z ?? null,
        notes: entry.body?.notebook?.notes?.length ?? null,
      })),
      layout,
      consoleErrors: listeners.consoleErrors,
      pageErrors: listeners.pageErrors,
      failed: listeners.failed,
      badResponses: listeners.badResponses,
    };

    if (response?.status() !== 200) failures.push(`${label}: document status ${response?.status()}`);
    if (!firstNote || firstNote.kind !== "moved" || firstNote.x !== 2 || firstNote.z !== -29) {
      failures.push(`${label}: first moved note mismatch`);
    }
    if (!firstNoteText.includes("Small brass cup is no longer in its fixed place (4.5, -27). It now stands at (2, -29).")) {
      failures.push(`${label}: first note text mismatch`);
    }
    if (firstPlace.status !== "moved" || firstPlace.x !== 2 || firstPlace.z !== -29 || firstPlace.homeX !== 4.5 || firstPlace.homeZ !== -27) {
      failures.push(`${label}: first fixed place view mismatch`);
    }
    if (!suppressedBody || suppressedBody.note !== null || suppressedNotes !== 1) {
      failures.push(`${label}: move inside cooldown was not suppressed`);
    }
    if (!(cooldownElapsedMs >= 0 && cooldownElapsedMs < 10_000)) {
      failures.push(`${label}: suppressed observe was not inside the 10 s rest (${cooldownElapsedMs} ms)`);
    }
    if (suppressedPlace.x !== 2.6 || suppressedPlace.z !== -29.2 || suppressedPlace.status !== "moved") {
      failures.push(`${label}: suppressed move did not track the new position`);
    }
    if (!suppressedText.includes("(2, -29)")) failures.push(`${label}: latest note changed during cooldown`);
    if (!pendingNote || pendingNote.kind !== "moved" || pendingNote.x !== 2.6 || pendingNote.z !== -29.2 || pendingNotes !== 2) {
      failures.push(`${label}: pending note after rest mismatch`);
    }
    if (!pendingText.includes("It now stands at (2.6, -29.2)")) failures.push(`${label}: pending note text mismatch`);
    if (!returnedNote || returnedNote.kind !== "returned" || returnedNote.x !== 4.5 || returnedNote.z !== -27 || returnedNotes !== 3) {
      failures.push(`${label}: returned note mismatch`);
    }
    if (!returnedText.includes("Small brass cup is back in its fixed place at (4.5, -27).")) {
      failures.push(`${label}: returned text mismatch`);
    }
    if (returnedPlace.status !== "home" || returnedPlace.x !== 4.5 || returnedPlace.z !== -27 || returnedPlace.noteCount !== 3) {
      failures.push(`${label}: returned place view mismatch`);
    }
    if (noteCountDom !== 3) failures.push(`${label}: expected 3 note rows, got ${noteCountDom}`);
    if (layout.overflowX) failures.push(`${label}: horizontal page overflow`);
    if (layout.panel && layout.panel.scrollWidth > layout.panel.clientWidth + 1) {
      failures.push(`${label}: notebook panel horizontal overflow`);
    }
    if (listeners.consoleErrors.length > 0) failures.push(`${label}: console errors`);
    if (listeners.pageErrors.length > 0) failures.push(`${label}: page errors`);
    if (listeners.failed.length > 0) failures.push(`${label}: failed requests`);
    if (listeners.badResponses.length > 0) failures.push(`${label}: HTTP errors`);
  }

  // ---------------- Mobile 390x844 ----------------
  {
    const label = "390";
    const prefix = "mobile-notebook";
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const listeners = await attachPage(p);
    const response = await p.goto(LIVE, { waitUntil: "domcontentloaded", timeout: 45000 });
    await p.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    const button = p.getByTestId("mobile-notebook-button");
    await button.waitFor({ state: "visible", timeout: 20000 });
    await button.click();
    const panel = p.getByTestId(`${prefix}-panel`);
    await panel.waitFor({ state: "visible", timeout: 15000 });
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-latest-text`).innerText().catch(() => "")).includes("back in its fixed place"),
      15000,
      `${label}: returned note visible`,
    );
    const latestText = await p.getByTestId(`${prefix}-latest-text`).innerText();
    const place = {
      status: await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-status"),
      x: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-x")),
      z: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-z")),
      homeX: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-home-x")),
      homeZ: Number(await p.getByTestId(`${prefix}-place-brass_cup`).getAttribute("data-home-z")),
    };
    const noteRows = await p.getByTestId(`${prefix}-note`).count();
    const noteKinds = await p.getByTestId(`${prefix}-note`).evaluateAll((els) => els.map((el) => el.getAttribute("data-kind")));
    const panelText = await panel.innerText();
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, "notebook-mobile-390.png") });
    const layout = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="mobile-notebook-panel"]');
      const rect = el ? el.getBoundingClientRect() : null;
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: document.documentElement.scrollWidth,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        panel: rect
          ? {
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              top: Math.round(rect.top),
              bottom: Math.round(rect.bottom),
              scrollWidth: el?.scrollWidth ?? 0,
              clientWidth: el?.clientWidth ?? 0,
            }
          : null,
      };
    });
    await ctx.close();

    report.pages["390"] = {
      status: response?.status() ?? 0,
      viewport: { width: 390, height: 844 },
      latestText,
      place,
      noteRows,
      noteKinds,
      panelHasAll: ["Small brass cup", "Paper lantern", "Spare brimmed hat"].every((name) => panelText.includes(name)),
      layout,
      consoleErrors: listeners.consoleErrors,
      pageErrors: listeners.pageErrors,
      failed: listeners.failed,
      badResponses: listeners.badResponses,
    };

    if (response?.status() !== 200) failures.push(`${label}: document status ${response?.status()}`);
    if (!latestText.includes("Small brass cup is back in its fixed place at (4.5, -27).")) {
      failures.push(`${label}: returned note text mismatch`);
    }
    if (place.status !== "home" || place.x !== 4.5 || place.z !== -27 || place.homeX !== 4.5 || place.homeZ !== -27) {
      failures.push(`${label}: mobile place view mismatch`);
    }
    if (noteRows !== 3) failures.push(`${label}: expected 3 note rows, got ${noteRows}`);
    if (noteKinds[0] !== "returned" || noteKinds[1] !== "moved" || noteKinds[2] !== "moved") {
      failures.push(`${label}: note order mismatch ${JSON.stringify(noteKinds)}`);
    }
    if (!report.pages["390"].panelHasAll) failures.push(`${label}: fixed places missing from panel`);
    if (layout.overflowX) failures.push(`${label}: horizontal page overflow`);
    if (layout.panel && layout.panel.scrollWidth > layout.panel.clientWidth + 1) {
      failures.push(`${label}: notebook panel horizontal overflow`);
    }
    if (listeners.consoleErrors.length > 0) failures.push(`${label}: console errors`);
    if (listeners.pageErrors.length > 0) failures.push(`${label}: page errors`);
    if (listeners.failed.length > 0) failures.push(`${label}: failed requests`);
    if (listeners.badResponses.length > 0) failures.push(`${label}: HTTP errors`);
  }
} finally {
  await browser.close();
}

// Direct server refusals outside the browser so expected 4xx counts are not browser console errors.
const post = (pathname, payload) =>
  api(pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
const extraField = await post("/api/v1/notebook/observe", { visitor_id: "Golf7 Live", extra: true });
const emptyBody = await post("/api/v1/notebook/observe", {});
const emptyVisitor = await post("/api/v1/notebook/observe", { visitor_id: "" });
report.serverRefusals = {
  extraField: { status: extraField.status, code: extraField.body?.error?.code ?? null },
  emptyBody: { status: emptyBody.status, code: emptyBody.body?.error?.code ?? null },
  emptyVisitor: { status: emptyVisitor.status, code: emptyVisitor.body?.error?.code ?? null },
};
for (const [name, entry] of Object.entries(report.serverRefusals)) {
  if (entry.status !== 400 || entry.code !== "VALIDATION_ERROR") failures.push(`live refusal mismatch ${name}`);
}

const after = await api("/api/v1/notebook");
report.after = summarizeNotebook(after.body);
if (after.status !== 200 || !report.after) {
  failures.push(`after: notebook GET ${after.status}`);
} else {
  if (report.after.notes.length !== 3) failures.push("after: expected 3 notes");
  if (report.after.notes[0]?.kind !== "returned") failures.push("after: newest note should be returned");
  const cup = report.after.places.find((place) => place.slug === "brass_cup");
  if (!cup || cup.status !== "home" || cup.x !== 4.5 || cup.z !== -27 || cup.home_x !== 4.5 || cup.home_z !== -27) {
    failures.push("after: cup not home at its fixed place");
  }
  const lantern = report.after.places.find((place) => place.slug === "paper_lantern");
  const hat = report.after.places.find((place) => place.slug === "spare_hat");
  if (!lantern || lantern.status !== "home") failures.push("after: lantern should remain home");
  if (!hat || hat.status !== "home") failures.push("after: hat should remain home");
}

report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "moved-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.verdict === "PASS" ? 0 : 1);
