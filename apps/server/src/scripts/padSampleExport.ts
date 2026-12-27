import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildAlderPadSample,
  buildPrintSvg,
  checkPrintReady,
  renderPrintPng,
} from "../sim/DrawingExport";

/**
 * Writes one real Alder pad-rules drawing (offline planner) plus its print-ready
 * SVG/PNG, print check and shirt mockups as evidence files. Run from apps/server:
 *   ./node_modules/.bin/tsx src/scripts/padSampleExport.ts
 */
function main(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, "..", "..", "..", "..");
  const outDir = path.join(root, "docs", "evidence", "alder-pad-bank-obscura-20261227", "drawing");
  fs.mkdirSync(outDir, { recursive: true });

  const nowIso = new Date().toISOString();
  const { plan, drawing } = buildAlderPadSample({
    motif: "a hinged rune that opens like a door",
    seed: 20261227,
    nowIso,
  });
  const svg = buildPrintSvg(drawing);
  const png = renderPrintPng(drawing);
  const check = checkPrintReady(drawing);

  fs.writeFileSync(path.join(outDir, "alder-pad-sample.svg"), svg, "utf8");
  fs.writeFileSync(path.join(outDir, "alder-pad-sample.png"), png);
  fs.writeFileSync(
    path.join(outDir, "alder-pad-sample.provenance.json"),
    JSON.stringify({ motif: drawing.motif, seed: drawing.seed, planner: drawing.planner, tool: drawing.tool, provenance: drawing.provenance, plan, shapes: drawing.shapes.length }, null, 2),
    "utf8",
  );
  fs.writeFileSync(
    path.join(outDir, "print-check.json"),
    JSON.stringify({ at: nowIso, artifact: "alder-pad-sample", print_check: check, downloads: { svg: "alder-pad-sample.svg", png: "alder-pad-sample.png" } }, null, 2),
    "utf8",
  );

  const embedded = Buffer.from(svg, "utf8").toString("base64");
  const mockup = (tone: "light" | "dark") => {
    const shirt = tone === "light" ? "#EFEAE0" : "#1B1B1F";
    const shade = tone === "light" ? "#CFC5B2" : "#34343C";
    const seam = tone === "light" ? "#B9AE99" : "#40414B";
    const panel = tone === "light" ? "#151922" : "#0b0d12";
    const label = tone === "light" ? "#2a2620" : "#e8d9b8";
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700" viewBox="0 0 600 700">
  <rect width="600" height="700" fill="${panel}"/>
  <g transform="translate(0 30)">
    <path d="M184 68 L124 96 L36 188 L104 260 L156 220 L156 588 L444 588 L444 220 L496 260 L564 188 L476 96 L416 68 Q376 112 300 112 Q224 112 184 68 Z" fill="${shirt}" stroke="${seam}" stroke-width="5"/>
    <path d="M168 104 Q300 164 432 104" fill="none" stroke="${seam}" stroke-width="6"/>
    <path d="M36 188 L104 260 M564 188 L496 260" stroke="${shade}" stroke-width="6"/>
    <image x="180" y="250" width="240" height="240" href="data:image/svg+xml;base64,${embedded}"/>
  </g>
  <text x="300" y="676" text-anchor="middle" font-family="Georgia, Cambria, serif" font-size="18" fill="${label}">Alder · ${tone} shirt mockup · ${check.print_size_in.width} × ${check.print_size_in.height} in / 300 DPI</text>
</svg>
`;
  };
  fs.writeFileSync(path.join(outDir, "shirt-mockup-light.svg"), mockup("light"), "utf8");
  fs.writeFileSync(path.join(outDir, "shirt-mockup-dark.svg"), mockup("dark"), "utf8");

  console.log(
    JSON.stringify(
      {
        outDir,
        files: fs.readdirSync(outDir).sort(),
        print_ok: check.ok,
        issues: check.issues,
        png_bytes: png.length,
        provenance: drawing.provenance,
      },
      null,
      2,
    ),
  );
}

main();
