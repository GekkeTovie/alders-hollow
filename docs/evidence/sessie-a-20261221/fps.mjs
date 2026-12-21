// Sessie A / A1: FPS-meting in de draaiende wereld per kwaliteitsstand en viewport.
// Gebruik: node docs/evidence/sessie-a-20261221/fps.mjs [--base=http://127.0.0.1:3000] [--swiftshader]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/TovieIT/Projects/alders-hollow/.swarm/tmp/qa/node_modules/playwright-core");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argBase = process.argv.find((a) => a.startsWith("--base="));
const BASE = (argBase ? argBase.slice("--base=".length) : "http://127.0.0.1:3000").replace(/\/$/, "");
const SW = process.argv.includes("--swiftshader");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const args = SW
  ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox"]
  : ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-sandbox", "--no-sandbox", "--enable-features=VaapiVideoDecoder"];
const report = { generated_at: new Date().toISOString(), base: BASE, flags: args, results: [], gpu: null };
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args });
for (const vp of [
  { id: "desktop", width: 1440, height: 900, throttle: 1 },
  { id: "mobile", width: 390, height: 844, throttle: 1 },
  { id: "mobile-cpu4x", width: 390, height: 844, throttle: 4 },
]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  if (!report.gpu) {
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    report.gpu = await page.evaluate(() => {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2") || c.getContext("webgl");
      if (!gl) return { renderer: "no-webgl" };
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      };
    });
  }
  const cdp = await ctx.newCDPSession(page);
  if (vp.throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: vp.throttle }).catch(() => {});
  for (const quality of ["low", "medium", "high"]) {
    await page.addInitScript((q) => {
      try {
        window.localStorage.setItem("alders-hollow-quality", q);
      } catch {}
    }, quality);
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForTimeout(8000);
    const m = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const times = [];
          let last = performance.now();
          const start = last;
          const loop = (t) => {
            times.push(t - last);
            last = t;
            if (t - start < 5000) requestAnimationFrame(loop);
            else {
              const sorted = [...times].sort((a, b) => a - b);
              resolve({
                frames: times.length,
                seconds: (t - start) / 1000,
                fps: Math.round((times.length / ((t - start) / 1000)) * 10) / 10,
                p95_ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
                max_ms: Math.round(Math.max(...times) * 10) / 10,
                canvas: document.querySelectorAll("canvas").length,
              });
            }
          };
          requestAnimationFrame(loop);
        }),
    );
    report.results.push({ ...vp, quality, ...m });
    console.log(`${vp.id} ${quality}: ${m.fps} fps (p95 ${m.p95_ms} ms, max ${m.max_ms} ms, frames ${m.frames})`);
  }
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(__dirname, SW ? "fps-swiftshader.json" : "fps.json"), JSON.stringify(report, null, 2));
console.log("GPU:", JSON.stringify(report.gpu));
process.exit(0);
