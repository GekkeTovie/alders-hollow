// Live meting van de Pino-vergelijking: /winkel, /dagboek en /facts op desktop en mobiel.
// Alleen lezen en UI openen; er wordt geen prent geclaimd en geen data gewijzigd.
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

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"],
});

async function measure(page, url, viewport, id) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failed = [];
  p.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 200)); });
  p.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 200)));
  p.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`.slice(0, 200)));
  const resp = await p.goto(LIVE + url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(3500);
  const data = await p.evaluate(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const smallTouch = [...document.querySelectorAll("button, a, input, [role=button]")]
      .filter(visible)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { text: (el.innerText || el.getAttribute("aria-label") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
      })
      .filter((x) => x.w < 44 || x.h < 44);
    const h1 = document.querySelector("h1");
    const text = document.body.innerText.replace(/\s+/g, " ");
    return {
      title: document.title,
      h1: h1?.innerText ?? null,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      smallTouch,
      textSample: text.slice(0, 1200),
      fullLength: text.length,
      buttons: [...document.querySelectorAll("button")].filter(visible).map((b) => b.innerText.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 20),
      links: [...document.querySelectorAll("a")].filter(visible).map((a) => `${a.innerText.replace(/\s+/g, " ").trim().slice(0, 30)}|${a.getAttribute("href")}`).slice(0, 40),
      svgCount: document.querySelectorAll("svg").length,
      imgCount: document.querySelectorAll("img").length,
    };
  });
  const file = path.join(shots, `${id}.png`);
  await p.screenshot({ path: file });
  report.pages[id] = { url, status: resp?.status() ?? null, ...data, consoleErrors, pageErrors, failed, screenshot: file };
  await ctx.close();
}

await measure(null, "/winkel", { width: 1440, height: 900 }, "winkel-desktop");
await measure(null, "/winkel", { width: 390, height: 844 }, "winkel-mobile");
await measure(null, "/dagboek", { width: 1440, height: 900 }, "dagboek-desktop");
await measure(null, "/dagboek", { width: 390, height: 844 }, "dagboek-mobile");
await measure(null, "/facts", { width: 1440, height: 900 }, "facts-desktop");
await measure(null, "/facts", { width: 390, height: 844 }, "facts-mobile");

// Interactie op /winkel zonder te claimen: formulier openen en controleren.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(LIVE + "/winkel", { waitUntil: "domcontentloaded", timeout: 60000 });
  await p.waitForTimeout(3000);
  const btn = p.locator("button", { hasText: /Take this print/i }).first();
  const count = await btn.count();
  let form = null;
  if (count > 0) {
    await btn.click({ force: true });
    await p.waitForTimeout(400);
    form = await p.evaluate(() => {
      const input = document.querySelector('input[id^="shop-name-"]');
      const submit = [...document.querySelectorAll('button[type="submit"]')].find((b) => /Take this print/i.test(b.innerText));
      const r = input?.getBoundingClientRect();
      const s = submit?.getBoundingClientRect();
      return {
        inputPresent: Boolean(input),
        inputWidth: r ? Math.round(r.width) : null,
        inputHeight: r ? Math.round(r.height) : null,
        submitHeight: s ? Math.round(s.height) : null,
        submitText: submit?.innerText?.replace(/\s+/g, " ").trim() ?? null,
      };
    });
    await p.screenshot({ path: path.join(shots, "winkel-mobile-form.png") });
  }
  report.winkelOpenForm = { takeButtons: count, form };
  await ctx.close();
}

await browser.close();

// Live API's (alleen GET + een ongeldige POST zonder data-effect).
for (const [name, pathname] of Object.entries({
  shop: "/api/v1/shop",
  purse: "/api/v1/purse",
  facts: "/api/v1/facts",
  memories: "/api/v1/memories",
  mind: "/api/v1/mind",
  who: "/api/v1/who",
  diary: "/api/v1/artifacts?kind=diary&limit=3",
  compass: "/api/v1/artifacts?kind=compass&limit=3",
})) {
  const r = await fetch(LIVE + pathname);
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch {}
  report.api[name] = { status: r.status, bytes: text.length, keys: j ? Object.keys(j) : null };
  if (name === "shop" && j?.shop) {
    report.api.shop.summary = {
      name: j.shop.name,
      items: j.shop.items.length,
      available: j.shop.available_count,
      sold: j.shop.sold_count,
      goal: j.shop.goal,
      first: j.shop.items[0] ? { artifact_id: j.shop.items[0].artifact_id, title: j.shop.items[0].title, price: j.shop.items[0].price, status: j.shop.items[0].status } : null,
    };
  }
  if (name === "purse") report.api.purse.summary = j?.purse ?? null;
  if (name === "facts") {
    report.api.facts.summary = {
      model_calls_today: j?.model_calls_today,
      zero_llm_share_24h: j?.zero_llm_share_24h,
      lived_days: j?.lived_days,
      circuit_open: j?.llm?.circuit_open,
      sources: j?.decision_sources_24h,
    };
  }
}
const invalidClaim = await fetch(LIVE + "/api/v1/shop/claim", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ artifact_id: 999999999, visitor_name: "QA bezoeker" }),
});
const invalidText = await invalidClaim.text();
report.api.invalidClaim = { status: invalidClaim.status, body: invalidText.slice(0, 400) };

fs.writeFileSync(path.join(__dirname, "verify-live.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({
  pages: Object.fromEntries(Object.entries(report.pages).map(([k, v]) => [k, { status: v.status, h1: v.h1, overflowX: v.overflowX, smallTouch: v.smallTouch.length, consoleErrors: v.consoleErrors.length, pageErrors: v.pageErrors.length, failed: v.failed.length, fullLength: v.fullLength, buttons: v.buttons.length, svgCount: v.svgCount }])),
  winkelOpenForm: report.winkelOpenForm,
  api: report.api,
}, null, 2).slice(0, 6000));
