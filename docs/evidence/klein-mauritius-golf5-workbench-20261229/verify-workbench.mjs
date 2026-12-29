// Golf 5 live proof: workbench with one successful and one refused combination on desktop and 390px.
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
const report = {
  at: new Date().toISOString(),
  base: LIVE,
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

function summarizeWorkbench(body) {
  const w = body?.workbench;
  if (!w) return null;
  return {
    prop_id: w.prop_id,
    label: w.label,
    x: w.x,
    z: w.z,
    parts: w.parts.map((part) => ({
      id: part.id,
      prop_id: part.prop_id,
      state: part.state,
      available: part.available,
    })),
    recipe_ids: w.recipes.map((recipe) => recipe.id),
    success_count: w.success_count,
    failed_count: w.failed_count,
    prototypes: w.prototypes.map((prototype) => ({
      id: prototype.id,
      outcome: prototype.outcome,
      recipe_id: prototype.recipe_id,
      output_id: prototype.output_id,
      output_label: prototype.output_label,
      code: prototype.code,
      parts: prototype.parts.map((part) => part.id),
      created_by: prototype.created_by,
    })),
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
    await sleep(250);
  }
  failures.push(`timeout: ${label}`);
  return false;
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

async function runPage(label, viewport, mobile) {
  const prefix = mobile ? "mobile-workbench" : "workbench";
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failed = [];
  const badResponses = [];
  const combineResponses = [];
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 240));
  });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 240)));
  p.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`.slice(0, 240)));
  p.on("response", (r) => {
    const url = r.url();
    if (r.status() >= 400) badResponses.push(`${r.status()} ${url}`.slice(0, 240));
    if (url.includes("/api/v1/workbench/combine")) {
      const entry = { url, status: r.status() };
      combineResponses.push(entry);
      void r
        .json()
        .then((body) => {
          entry.accepted = body?.accepted;
          entry.code = body?.code;
          entry.prototype = body?.prototype
            ? {
                outcome: body.prototype.outcome,
                code: body.prototype.code,
                output_label: body.prototype.output_label,
                parts: (body.prototype.parts ?? []).map((part) => part.id),
              }
            : null;
        })
        .catch(() => {});
    }
  });

  const response = await p.goto(LIVE, { waitUntil: "domcontentloaded", timeout: 45000 });
  await p.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await waitFor(
    async () =>
      (await p.evaluate(() => {
        const state = window.__alderMovableVisuals;
        return Boolean(state?.props?.some((prop) => prop.id === "workbench:roost"));
      })) === true,
    25000,
    `${label}: workbench 3D visual`,
  );
  const visual = await p.evaluate(() => {
    const prop = window.__alderMovableVisuals?.props?.find((entry) => entry.id === "workbench:roost") ?? null;
    return prop
      ? {
          id: prop.id,
          kind: prop.kind,
          model: prop.model,
          anchor: prop.anchor,
          attachedTo: prop.attachedTo,
          x: prop.x,
          z: prop.z,
          visible: prop.visible,
        }
      : null;
  });

  if (mobile) {
    await p.getByTestId("mobile-workbench-button").waitFor({ state: "visible", timeout: 15000 });
    await p.getByTestId("mobile-workbench-button").click();
  }
  const panel = p.getByTestId(`${prefix}-panel`);
  await panel.waitFor({ state: "visible", timeout: 15000 });
  await p.getByTestId(`${prefix}-part-brass_cup`).waitFor({ state: "visible", timeout: 15000 });
  await waitFor(async () => {
    const text = await panel.innerText();
    return text.includes("Roost workbench") && text.includes("Lantern cup");
  }, 15000, `${label}: workbench view`);

  const beforePanel = await panel.innerText();
  const initialCountsText = await p.getByTestId(`${prefix}-counts`).innerText();
  const initialCounts = /made (\d+) · failed (\d+)/.exec(initialCountsText);
  const startMade = Number(initialCounts?.[1] ?? 0);
  const startFailed = Number(initialCounts?.[2] ?? 0);

  // Successful combination: Small brass cup + Paper lantern -> Lantern cup.
  await p.getByTestId(`${prefix}-part-brass_cup`).click();
  await p.getByTestId(`${prefix}-part-paper_lantern`).click();
  await p.getByTestId(`${prefix}-combine`).click();
  const successVisible = await waitFor(
    async () => (await p.getByTestId(`${prefix}-note`).innerText().catch(() => "")).includes("Lantern cup"),
    12000,
    `${label}: success note`,
  );
  const successNote = successVisible ? await p.getByTestId(`${prefix}-note`).innerText() : "";
  const afterSuccessCounts = await p.getByTestId(`${prefix}-counts`).innerText();
  const successProto = await p
    .locator(`[data-testid="${prefix}-prototype"][data-outcome="success"]`)
    .first()
    .evaluate((el) => ({
      outcome: el.getAttribute("data-outcome"),
      code: el.getAttribute("data-code"),
      text: el.textContent ?? "",
    }))
    .catch(() => null);
  await panel.scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(shots, `workbench-success-${label}.png`) });

  // Refused combination: Small brass cup + Spare brimmed hat -> kept failed prototype.
  await p.getByTestId(`${prefix}-part-brass_cup`).click();
  await p.getByTestId(`${prefix}-part-spare_hat`).click();
  await p.getByTestId(`${prefix}-combine`).click();
  const failedVisible = await waitFor(
    async () => {
      const text = await p.getByTestId(`${prefix}-error`).innerText().catch(() => "");
      return text.includes("WORKBENCH_NO_RECIPE") && text.toLowerCase().includes("failed prototype");
    },
    12000,
    `${label}: failed prototype error`,
  );
  const errorText = failedVisible ? await p.getByTestId(`${prefix}-error`).innerText() : "";
  await waitFor(
    async () => (await p.getByTestId(`${prefix}-counts`).innerText()).includes(`failed ${startFailed + 1}`),
    8000,
    `${label}: failed count`,
  );
  const afterFailedCounts = await p.getByTestId(`${prefix}-counts`).innerText();
  const failedProto = await p
    .locator(`[data-testid="${prefix}-prototype"][data-outcome="failed"]`)
    .first()
    .evaluate((el) => ({
      outcome: el.getAttribute("data-outcome"),
      code: el.getAttribute("data-code"),
      text: el.textContent ?? "",
    }))
    .catch(() => null);
  const afterPanel = await panel.innerText();
  await panel.scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(shots, `workbench-result-${label}.png`) });

  const layout = await p.evaluate(() => {
    const el = document.querySelector('[data-testid$="-workbench-panel"]');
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

  await waitFor(
    async () => combineResponses.filter((entry) => entry.code !== undefined).length >= 2,
    8000,
    `${label}: combine responses`,
  );
  report.pages[label] = {
    status: response?.status() ?? 0,
    viewport,
    mobile,
    visual,
    beforePanel,
    afterPanel,
    successNote,
    afterSuccessCounts,
    successProto,
    errorText,
    afterFailedCounts,
    failedProto,
    combineResponses,
    layout,
    consoleErrors,
    pageErrors,
    failed,
    badResponses,
  };

  if (response?.status() !== 200) failures.push(`${label}: document status ${response?.status()}`);
  if (!visual || visual.model !== "workbench" || visual.anchor !== "ground" || visual.visible !== true) {
    failures.push(`${label}: workbench 3D visual missing`);
  }
  if (!successVisible) failures.push(`${label}: success note missing`);
  if (successProto?.outcome !== "success" || successProto?.code !== "OK") failures.push(`${label}: success prototype missing`);
  if (!failedVisible) failures.push(`${label}: failed prototype error missing`);
  if (failedProto?.outcome !== "failed" || failedProto?.code !== "WORKBENCH_NO_RECIPE") {
    failures.push(`${label}: failed prototype missing`);
  }
  if (
    !afterSuccessCounts.includes(`made ${startMade + 1}`) ||
    !afterFailedCounts.includes(`failed ${startFailed + 1}`)
  ) {
    failures.push(`${label}: counts did not update`);
  }
  if (!layout.overflowX) {
    // ok
  } else {
    failures.push(`${label}: horizontal page overflow`);
  }
  if (layout.panel && layout.panel.scrollWidth > layout.panel.clientWidth + 1) {
    failures.push(`${label}: workbench panel horizontal overflow`);
  }
  if (consoleErrors.length > 0) failures.push(`${label}: console errors`);
  if (pageErrors.length > 0) failures.push(`${label}: page errors`);
  if (failed.length > 0) failures.push(`${label}: failed requests`);
  if (badResponses.length > 0) failures.push(`${label}: HTTP errors`);
  if (combineResponses.length !== 2) failures.push(`${label}: expected 2 combine responses`);
  const successResponse = combineResponses.find((entry) => entry.code === "OK");
  const failedResponse = combineResponses.find((entry) => entry.code === "WORKBENCH_NO_RECIPE");
  if (successResponse?.status !== 201 || successResponse?.accepted !== true) failures.push(`${label}: success response mismatch`);
  if (failedResponse?.status !== 200 || failedResponse?.accepted !== false) failures.push(`${label}: failed response mismatch`);

  await ctx.close();
}

const before = await api("/api/v1/workbench");
report.before = summarizeWorkbench(before.body);
if (before.status !== 200 || !report.before) failures.push(`before: workbench GET ${before.status}`);

try {
  await runPage("desktop", { width: 1440, height: 900 }, false);
  await runPage("390", { width: 390, height: 844 }, true);
} finally {
  await browser.close();
}

// Server-side refusals, tested outside the browser so an expected 4xx is not a browser console error.
const unknownPart = await api("/api/v1/workbench/combine", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ visitor_id: "Golf5 Live", parts: ["brass_cup", "banana"] }),
});
const onePart = await api("/api/v1/workbench/combine", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ visitor_id: "Golf5 Live", parts: ["brass_cup"] }),
});
report.serverRefusals = {
  unknownPart: {
    status: unknownPart.status,
    code: unknownPart.body?.error?.code ?? null,
    issues: unknownPart.body?.error?.issues ?? null,
  },
  onePart: {
    status: onePart.status,
    code: onePart.body?.error?.code ?? null,
    issues: onePart.body?.error?.issues ?? null,
  },
};
if (report.serverRefusals.unknownPart.status !== 400 || report.serverRefusals.unknownPart.code !== "UNKNOWN_WORKBENCH_PART") {
  failures.push("live unknown whitelist part refusal mismatch");
}
if (report.serverRefusals.onePart.status !== 400 || report.serverRefusals.onePart.code !== "VALIDATION_ERROR") {
  failures.push("live one-part validation refusal mismatch");
}

const after = await api("/api/v1/workbench");
report.after = summarizeWorkbench(after.body);
if (after.status !== 200 || !report.after) {
  failures.push(`after: workbench GET ${after.status}`);
} else if (report.before) {
  const deltaSuccess = report.after.success_count - report.before.success_count;
  const deltaFailed = report.after.failed_count - report.before.failed_count;
  if (deltaSuccess !== 2) failures.push(`expected 2 new success prototypes, got ${deltaSuccess}`);
  if (deltaFailed !== 2) failures.push(`expected 2 new failed prototypes, got ${deltaFailed}`);
  const latest = report.after.prototypes.slice(-2);
  if (!latest.some((prototype) => prototype.outcome === "failed" && prototype.code === "WORKBENCH_NO_RECIPE")) {
    failures.push("latest stored prototypes miss failed evidence");
  }
}

report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "workbench-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.verdict === "PASS" ? 0 : 1);
