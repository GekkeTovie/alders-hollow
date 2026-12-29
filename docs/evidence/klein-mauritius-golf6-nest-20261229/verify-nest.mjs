// Golf 6 live proof: nest gifts, pots with shards and favorite on desktop and 390px.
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

function summarizeNest(body) {
  const n = body?.nest;
  if (!n) return null;
  return {
    prop_id: n.prop_id,
    label: n.label,
    x: n.x,
    z: n.z,
    gifts: n.gifts.map((gift) => ({
      id: gift.id,
      slug: gift.slug,
      status: gift.status,
      inspected: gift.inspected,
      inspected_by: gift.inspected_by,
      x: gift.x,
      z: gift.z,
      visible: gift.visible,
      pick_count: gift.pick_count,
      message: gift.message,
    })),
    pots: n.pots.map((pot) => ({
      id: pot.id,
      slug: pot.slug,
      status: pot.status,
      x: pot.x,
      z: pot.z,
      shard_count: pot.shard_count,
      visible: pot.visible,
      message: pot.message,
    })),
    favorite: n.favorite
      ? {
          gift_id: n.favorite.gift_id,
          slug: n.favorite.slug,
          label: n.favorite.label,
          pick_count: n.favorite.pick_count,
          line: n.favorite.line,
          obsession: n.favorite.obsession,
        }
      : null,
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

async function visualOf(p, id) {
  return p.evaluate((propId) => {
    const prop = window.__alderMovableVisuals?.props?.find((entry) => entry.id === propId) ?? null;
    return prop
      ? {
          id: prop.id,
          kind: prop.kind,
          model: prop.model,
          anchor: prop.anchor,
          attachedTo: prop.attachedTo,
          x: prop.x,
          z: prop.z,
          position: prop.position,
          visible: prop.visible,
        }
      : null;
  }, id);
}

async function allVisuals(p) {
  return p.evaluate(() => (window.__alderMovableVisuals?.props ?? []).map((prop) => ({
    id: prop.id,
    kind: prop.kind,
    model: prop.model,
    anchor: prop.anchor,
    x: prop.x,
    z: prop.z,
    position: prop.position,
    visible: prop.visible,
  })));
}

async function runPage(label, viewport, mobile) {
  const prefix = mobile ? "mobile-nest" : "nest";
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failed = [];
  const badResponses = [];
  const actionResponses = [];
  p.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 240));
  });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 240)));
  p.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`.slice(0, 240)));
  p.on("response", (r) => {
    const url = r.url();
    if (r.status() >= 400) badResponses.push(`${r.status()} ${url}`.slice(0, 240));
    if (url.includes("/api/v1/nest/")) {
      const entry = { url, status: r.status() };
      actionResponses.push(entry);
      void r
        .json()
        .then((body) => {
          entry.gift = body?.gift ? { status: body.gift.status, x: body.gift.x, z: body.gift.z, visible: body.gift.visible, pick_count: body.gift.pick_count } : null;
          entry.pot = body?.pot ? { status: body.pot.status, x: body.pot.x, z: body.pot.z, shard_count: body.pot.shard_count, visible: body.pot.visible } : null;
          entry.favorite = body?.nest?.favorite ? { gift_id: body.nest.favorite.gift_id, pick_count: body.nest.favorite.pick_count } : null;
          entry.error = body?.error?.code ?? null;
        })
        .catch(() => {});
    }
  });

  const response = await p.goto(LIVE, { waitUntil: "domcontentloaded", timeout: 45000 });
  await p.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
  await waitFor(
    async () =>
      (await p.evaluate(() => {
        const ids = (window.__alderMovableVisuals?.props ?? []).map((prop) => prop.id);
        return (
          ids.includes("nest:roost") &&
          ids.includes("gift:roost:bell") &&
          ids.includes("pot:roost:glazed")
        );
      })) === true,
    30000,
    `${label}: nest 3D visuals`,
  );
  const initialVisuals = await allVisuals(p);

  if (mobile) {
    await p.getByTestId("mobile-nest-button").waitFor({ state: "visible", timeout: 15000 });
    await p.getByTestId("mobile-nest-button").click();
  }
  const panel = p.getByTestId(`${prefix}-panel`);
  await panel.waitFor({ state: "visible", timeout: 15000 });
  await waitFor(
    async () => {
      const text = await panel.innerText();
      return text.includes("Roost nest") && text.includes("Little brass bell") && text.includes("Terracotta herb pot");
    },
    15000,
    `${label}: nest view`,
  );
  const beforePanel = await panel.innerText();

  if (!mobile) {
    // Desktop: inspect + approve + favorite/pick bell.
    await p.getByTestId(`${prefix}-gift-inspect-bell`).click();
    const inspected = await waitFor(
      async () => (await p.getByTestId(`${prefix}-gift-bell`).getAttribute("data-status")) === "waiting",
      8000,
      `${label}: bell inspect state`,
    );
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-note`).innerText().catch(() => "")).includes("Alder inspected Little brass bell"),
      10000,
      `${label}: bell inspect note`,
    );
    const inspectNote = await p.getByTestId(`${prefix}-note`).innerText();
    await p.screenshot({ path: path.join(shots, `nest-inspect-${label}.png`) });

    await p.getByTestId(`${prefix}-gift-approve-bell`).click();
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-gift-bell`).getAttribute("data-status")) === "approved",
      10000,
      `${label}: bell approved state`,
    );
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-favorite-label`).innerText().catch(() => "")).includes("Little brass bell"),
      10000,
      `${label}: favorite after approve`,
    );
    const approveNote = await p.getByTestId(`${prefix}-note`).innerText();
    const favoriteAfterApprove = {
      label: await p.getByTestId(`${prefix}-favorite-label`).innerText(),
      line: await p.getByTestId(`${prefix}-favorite-line`).innerText(),
      obsession: await p.getByTestId(`${prefix}-obsession`).innerText(),
    };
    await waitFor(async () => {
      const bell = await visualOf(p, "gift:roost:bell");
      return Boolean(bell && bell.visible === true && Math.abs(bell.x - 2.2) < 0.01 && Math.abs(bell.z + 28.9) < 0.01);
    }, 15000, `${label}: approved bell fixed 3D spot`);
    const bellFixedVisual = await visualOf(p, "gift:roost:bell");
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, `nest-approved-${label}.png`) });

    await p.getByTestId(`${prefix}-gift-pick-bell`).click();
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-favorite-label`).innerText().catch(() => "")).includes("picked 2×"),
      10000,
      `${label}: favorite picked twice`,
    );
    const pickNote = await p.getByTestId(`${prefix}-note`).innerText();
    const favoriteAfterPick = {
      label: await p.getByTestId(`${prefix}-favorite-label`).innerText(),
      line: await p.getByTestId(`${prefix}-favorite-line`).innerText(),
      obsession: await p.getByTestId(`${prefix}-obsession`).innerText(),
    };
    const bellPickCount = await p.getByTestId(`${prefix}-gift-bell`).getAttribute("data-pick-count");

    // Desktop: inspect + toss leaf -> gone in 3D.
    await p.getByTestId(`${prefix}-gift-inspect-leaf`).click();
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-note`).innerText().catch(() => "")).includes("Alder inspected Pressed moon leaf"),
      10000,
      `${label}: leaf inspect note`,
    );
    await p.getByTestId(`${prefix}-gift-toss-leaf`).click();
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-gift-leaf`).getAttribute("data-status")) === "tossed",
      10000,
      `${label}: leaf tossed state`,
    );
    const tossNote = await p.getByTestId(`${prefix}-note`).innerText();
    const leafView = {
      status: await p.getByTestId(`${prefix}-gift-leaf`).getAttribute("data-status"),
      visible: await p.getByTestId(`${prefix}-gift-leaf`).getAttribute("data-visible"),
      text: await p.getByTestId(`${prefix}-gift-leaf`).innerText(),
    };
    await waitFor(async () => (await visualOf(p, "gift:roost:leaf")) === null, 15000, `${label}: tossed leaf hidden in 3D`);
    const leafTossedVisual = await visualOf(p, "gift:roost:leaf");

    // Desktop: place clay pot -> breaks with persistent shards, then clean up -> 3D gone.
    await p.getByTestId(`${prefix}-pot-place-clay`).click();
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-pot-clay`).getAttribute("data-status")) === "broken",
      10000,
      `${label}: clay pot broken state`,
    );
    const placeNote = await p.getByTestId(`${prefix}-note`).innerText();
    const clayBrokenView = {
      status: await p.getByTestId(`${prefix}-pot-clay`).getAttribute("data-status"),
      shards: await p.getByTestId(`${prefix}-pot-clay`).getAttribute("data-shards"),
      text: await p.getByTestId(`${prefix}-pot-clay`).innerText(),
    };
    await waitFor(async () => {
      const shards = await visualOf(p, "pot:roost:clay");
      return Boolean(shards && shards.visible === true && shards.model === "pot_shards");
    }, 15000, `${label}: broken pot shards in 3D`);
    const clayBrokenVisual = await visualOf(p, "pot:roost:clay");
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, `nest-shards-${label}.png`) });

    await p.getByTestId(`${prefix}-pot-clean-clay`).click();
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-pot-clay`).getAttribute("data-status")) === "cleaned",
      10000,
      `${label}: clay pot cleaned state`,
    );
    const cleanNote = await p.getByTestId(`${prefix}-note`).innerText();
    const clayCleanedView = {
      status: await p.getByTestId(`${prefix}-pot-clay`).getAttribute("data-status"),
      shards: await p.getByTestId(`${prefix}-pot-clay`).getAttribute("data-shards"),
    };
    await waitFor(async () => (await visualOf(p, "pot:roost:clay")) === null, 15000, `${label}: cleaned shards gone in 3D`);
    const clayCleanedVisual = await visualOf(p, "pot:roost:clay");
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, `nest-cleaned-${label}.png`) });

    // Glazed pot and tin stay waiting/intact for Merlijn to try.
    const afterPanel = await panel.innerText();
    const layout = await p.evaluate(() => {
      const el = document.querySelector('[data-testid$="-nest-panel"]');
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
      async () => actionResponses.filter((entry) => entry.gift || entry.pot || entry.error).length >= 7,
      10000,
      `${label}: nest action responses`,
    );
    report.pages[label] = {
      status: response?.status() ?? 0,
      viewport,
      mobile,
      initialVisuals,
      beforePanel,
      afterPanel,
      inspectNote,
      approveNote,
      pickNote,
      favoriteAfterApprove,
      favoriteAfterPick,
      bellPickCount,
      bellFixedVisual,
      tossNote,
      leafView,
      leafTossedVisual,
      placeNote,
      clayBrokenView,
      clayBrokenVisual,
      cleanNote,
      clayCleanedView,
      clayCleanedVisual,
      actionResponses,
      layout,
      consoleErrors,
      pageErrors,
      failed,
      badResponses,
    };

    if (response?.status() !== 200) failures.push(`${label}: document status ${response?.status()}`);
    if (!inspected) failures.push(`${label}: bell inspect state missing`);
    if (!bellFixedVisual || bellFixedVisual.visible !== true || bellFixedVisual.model !== "gift_bell") {
      failures.push(`${label}: approved bell 3D visual missing`);
    }
    if (favoriteAfterApprove.label.indexOf("Little brass bell") < 0) failures.push(`${label}: favorite after approve missing`);
    if (!favoriteAfterPick.label.includes("picked 2×")) failures.push(`${label}: pick count not visible in HUD`);
    if (!favoriteAfterPick.line.includes("Alder keeps reaching for the Little brass bell")) failures.push(`${label}: favorite line missing`);
    if (!favoriteAfterPick.obsession.includes("turns the Little brass bell over")) failures.push(`${label}: obsession missing`);
    if (bellPickCount !== "2") failures.push(`${label}: bell pick_count attribute is ${bellPickCount}`);
    if (leafView.status !== "tossed" || leafView.visible !== "false") failures.push(`${label}: leaf tossed view mismatch`);
    if (!leafView.text.includes("no longer pickable")) failures.push(`${label}: tossed leaf text missing`);
    if (leafTossedVisual !== null) failures.push(`${label}: tossed leaf still in 3D`);
    if (clayBrokenView.status !== "broken" || clayBrokenView.shards !== "3") failures.push(`${label}: broken pot view mismatch`);
    if (!clayBrokenVisual || clayBrokenVisual.visible !== true || clayBrokenVisual.model !== "pot_shards") {
      failures.push(`${label}: broken pot shards 3D missing`);
    }
    if (clayCleanedView.status !== "cleaned" || clayCleanedView.shards !== "0") failures.push(`${label}: cleaned pot view mismatch`);
    if (clayCleanedVisual !== null) failures.push(`${label}: cleaned shards still in 3D`);
    if (layout.overflowX) failures.push(`${label}: horizontal page overflow`);
    if (layout.panel && layout.panel.scrollWidth > layout.panel.clientWidth + 1) {
      failures.push(`${label}: nest panel horizontal overflow`);
    }
    if (consoleErrors.length > 0) failures.push(`${label}: console errors`);
    if (pageErrors.length > 0) failures.push(`${label}: page errors`);
    if (failed.length > 0) failures.push(`${label}: failed requests`);
    if (badResponses.length > 0) failures.push(`${label}: HTTP errors`);
    if (actionResponses.length !== 7) failures.push(`${label}: expected 7 nest action responses, got ${actionResponses.length}`);
    if (actionResponses.some((entry) => entry.status !== 200)) failures.push(`${label}: nest action status not 200`);
  } else {
    // Mobile 390px: verify the shared state from the desktop actions and pick the favorite once more.
    const initialView = {
      bellStatus: await p.getByTestId(`${prefix}-gift-bell`).getAttribute("data-status"),
      bellPickCount: await p.getByTestId(`${prefix}-gift-bell`).getAttribute("data-pick-count"),
      leafStatus: await p.getByTestId(`${prefix}-gift-leaf`).getAttribute("data-status"),
      clayStatus: await p.getByTestId(`${prefix}-pot-clay`).getAttribute("data-status"),
      glazedStatus: await p.getByTestId(`${prefix}-pot-glazed`).getAttribute("data-status"),
      favoriteLabel: await p.getByTestId(`${prefix}-favorite-label`).innerText(),
      favoriteLine: await p.getByTestId(`${prefix}-favorite-line`).innerText(),
      obsession: await p.getByTestId(`${prefix}-obsession`).innerText(),
    };
    const mobileVisualsBefore = await allVisuals(p);
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, `nest-mobile-before-${label}.png`) });

    await p.getByTestId(`${prefix}-gift-pick-bell`).click();
    await waitFor(
      async () => (await p.getByTestId(`${prefix}-favorite-label`).innerText().catch(() => "")).includes("picked 3×"),
      10000,
      `${label}: mobile pick favorite update`,
    );
    const pickNote = await p.getByTestId(`${prefix}-note`).innerText();
    const afterPick = {
      bellStatus: await p.getByTestId(`${prefix}-gift-bell`).getAttribute("data-status"),
      bellPickCount: await p.getByTestId(`${prefix}-gift-bell`).getAttribute("data-pick-count"),
      favoriteLabel: await p.getByTestId(`${prefix}-favorite-label`).innerText(),
      favoriteLine: await p.getByTestId(`${prefix}-favorite-line`).innerText(),
      obsession: await p.getByTestId(`${prefix}-obsession`).innerText(),
    };
    await panel.scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(shots, `nest-mobile-result-${label}.png`) });

    const mobileVisualsAfter = await allVisuals(p);
    const bellMobileVisual = await visualOf(p, "gift:roost:bell");
    const leafMobileVisual = await visualOf(p, "gift:roost:leaf");
    const clayMobileVisual = await visualOf(p, "pot:roost:clay");
    const glazedMobileVisual = await visualOf(p, "pot:roost:glazed");
    const layout = await p.evaluate(() => {
      const el = document.querySelector('[data-testid$="-nest-panel"]');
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
      async () => actionResponses.filter((entry) => entry.gift || entry.error).length >= 1,
      10000,
      `${label}: mobile nest action responses`,
    );
    report.pages[label] = {
      status: response?.status() ?? 0,
      viewport,
      mobile,
      initialVisuals,
      mobileVisualsBefore,
      mobileVisualsAfter,
      beforePanel,
      initialView,
      afterPick,
      pickNote,
      bellMobileVisual,
      leafMobileVisual,
      clayMobileVisual,
      glazedMobileVisual,
      actionResponses,
      layout,
      consoleErrors,
      pageErrors,
      failed,
      badResponses,
    };

    if (response?.status() !== 200) failures.push(`${label}: document status ${response?.status()}`);
    if (initialView.bellStatus !== "approved" || initialView.bellPickCount !== "2") failures.push(`${label}: shared bell state missing`);
    if (initialView.leafStatus !== "tossed") failures.push(`${label}: shared leaf tossed state missing`);
    if (initialView.clayStatus !== "cleaned") failures.push(`${label}: shared clay cleaned state missing`);
    if (initialView.glazedStatus !== "intact") failures.push(`${label}: glazed pot should stay intact`);
    if (!initialView.favoriteLabel.includes("picked 2×")) failures.push(`${label}: shared favorite missing`);
    if (!afterPick.favoriteLabel.includes("picked 3×") || afterPick.bellPickCount !== "3") {
      failures.push(`${label}: mobile pick did not update favorite`);
    }
    if (!afterPick.favoriteLine.includes("Alder keeps reaching for the Little brass bell")) failures.push(`${label}: mobile favorite line missing`);
    if (!afterPick.obsession.includes("turns the Little brass bell over")) failures.push(`${label}: mobile obsession missing`);
    if (leafMobileVisual !== null) failures.push(`${label}: tossed leaf visible on mobile 3D`);
    if (clayMobileVisual !== null) failures.push(`${label}: cleaned shards visible on mobile 3D`);
    if (!bellMobileVisual || bellMobileVisual.visible !== true || bellMobileVisual.model !== "gift_bell") {
      failures.push(`${label}: bell 3D missing on mobile`);
    }
    if (!glazedMobileVisual || glazedMobileVisual.visible !== true || glazedMobileVisual.model !== "pot") {
      failures.push(`${label}: intact glazed pot 3D missing on mobile`);
    }
    if (layout.overflowX) failures.push(`${label}: horizontal page overflow`);
    if (layout.panel && layout.panel.scrollWidth > layout.panel.clientWidth + 1) {
      failures.push(`${label}: nest panel horizontal overflow`);
    }
    if (consoleErrors.length > 0) failures.push(`${label}: console errors`);
    if (pageErrors.length > 0) failures.push(`${label}: page errors`);
    if (failed.length > 0) failures.push(`${label}: failed requests`);
    if (badResponses.length > 0) failures.push(`${label}: HTTP errors`);
    if (actionResponses.length !== 1 || actionResponses[0]?.status !== 200) {
      failures.push(`${label}: expected one 200 pick response`);
    }
  }

  await ctx.close();
}

const before = await api("/api/v1/nest");
report.before = summarizeNest(before.body);
if (before.status !== 200 || !report.before) failures.push(`before: nest GET ${before.status}`);

try {
  await runPage("desktop", { width: 1440, height: 900 }, false);
  await runPage("390", { width: 390, height: 844 }, true);
} finally {
  await browser.close();
}

// Server-side refusals, tested outside the browser so an expected 4xx is not a browser console error.
const post = (pathname, payload) =>
  api(pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
const unknownGift = await post("/api/v1/nest/gifts/inspect", { visitor_id: "Golf6 Live", gift_id: "gift:roost:banana" });
const extraField = await post("/api/v1/nest/gifts/inspect", {
  visitor_id: "Golf6 Live",
  gift_id: "gift:roost:bell",
  extra: true,
});
const earlyApprove = await post("/api/v1/nest/gifts/approve", { visitor_id: "Golf6 Live", gift_id: "gift:roost:tin" });
const pickTossed = await post("/api/v1/nest/gifts/pick", { visitor_id: "Golf6 Live", gift_id: "gift:roost:leaf" });
const unknownPot = await post("/api/v1/nest/pots/place", {
  visitor_id: "Golf6 Live",
  pot_id: "pot:roost:banana",
  x: 0.6,
  z: -29.6,
});
const invalidPlace = await post("/api/v1/nest/pots/place", {
  visitor_id: "Golf6 Live",
  pot_id: "pot:roost:glazed",
  x: 500,
  z: 500,
});
const cleanIntact = await post("/api/v1/nest/pots/clean", { visitor_id: "Golf6 Live", pot_id: "pot:roost:glazed" });
report.serverRefusals = {
  unknownGift: { status: unknownGift.status, code: unknownGift.body?.error?.code ?? null },
  extraField: { status: extraField.status, code: extraField.body?.error?.code ?? null },
  earlyApprove: { status: earlyApprove.status, code: earlyApprove.body?.error?.code ?? null },
  pickTossed: { status: pickTossed.status, code: pickTossed.body?.error?.code ?? null },
  unknownPot: { status: unknownPot.status, code: unknownPot.body?.error?.code ?? null },
  invalidPlace: { status: invalidPlace.status, code: invalidPlace.body?.error?.code ?? null },
  cleanIntact: { status: cleanIntact.status, code: cleanIntact.body?.error?.code ?? null },
};
const expectRefusal = (name, status, code) => {
  if (report.serverRefusals[name].status !== status || report.serverRefusals[name].code !== code) {
    failures.push(`live refusal mismatch ${name}`);
  }
};
expectRefusal("unknownGift", 400, "UNKNOWN_NEST_GIFT");
expectRefusal("extraField", 400, "VALIDATION_ERROR");
expectRefusal("earlyApprove", 409, "GIFT_NOT_INSPECTED");
expectRefusal("pickTossed", 409, "GIFT_TOSSED");
expectRefusal("unknownPot", 400, "UNKNOWN_NEST_POT");
expectRefusal("invalidPlace", 409, "INVALID_PLACE");
expectRefusal("cleanIntact", 409, "POT_NOT_BROKEN");

const after = await api("/api/v1/nest");
report.after = summarizeNest(after.body);
if (after.status !== 200 || !report.after) {
  failures.push(`after: nest GET ${after.status}`);
} else {
  if (report.after.counts.waiting !== 1 || report.after.counts.approved !== 1 || report.after.counts.tossed !== 1) {
    failures.push("after: gift counts mismatch");
  }
  if (report.after.counts.intact !== 1 || report.after.counts.cleaned !== 1 || report.after.counts.shards_remaining !== 0) {
    failures.push("after: pot counts mismatch");
  }
  if (!report.after.favorite || report.after.favorite.gift_id !== "gift:roost:bell" || report.after.favorite.pick_count !== 3) {
    failures.push("after: favorite mismatch");
  }
  const bell = report.after.gifts.find((gift) => gift.id === "gift:roost:bell");
  const leaf = report.after.gifts.find((gift) => gift.id === "gift:roost:leaf");
  const tin = report.after.gifts.find((gift) => gift.id === "gift:roost:tin");
  if (!bell || bell.status !== "approved" || bell.x !== 2.2 || bell.z !== -28.9 || bell.pick_count !== 3) {
    failures.push("after: bell fixed spot/pick mismatch");
  }
  if (!leaf || leaf.status !== "tossed" || leaf.visible !== false) failures.push("after: leaf not tossed/hidden");
  if (!tin || tin.status !== "waiting" || tin.inspected !== false) failures.push("after: tin should stay waiting");
  const clay = report.after.pots.find((pot) => pot.id === "pot:roost:clay");
  const glazed = report.after.pots.find((pot) => pot.id === "pot:roost:glazed");
  if (!clay || clay.status !== "cleaned" || clay.shard_count !== 0) failures.push("after: clay pot not cleaned");
  if (!glazed || glazed.status !== "intact" || glazed.visible !== true) failures.push("after: glazed pot should stay intact");
}

report.verdict = failures.length === 0 ? "PASS" : "FAIL";
fs.writeFileSync(path.join(__dirname, "nest-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(report.verdict === "PASS" ? 0 : 1);
