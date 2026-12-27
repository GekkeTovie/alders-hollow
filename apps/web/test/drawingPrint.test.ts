import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");

describe("drawing provenance, print export and shirt mockup UI", () => {
  it("exposes provenance, downloads, print check and light/dark shirt mockups", () => {
    const pad = fs.readFileSync(path.join(ROOT, "src/components/DrawingPad.tsx"), "utf8");
    expect(pad).toContain("Authorship &amp; print");
    expect(pad).toContain("Download SVG master");
    expect(pad).toContain("Download PNG · 300 DPI");
    expect(pad).toContain("print-check");
    expect(pad).toContain("ShirtMockup");
    expect(pad).toContain('tone="light"');
    expect(pad).toContain('tone="dark"');
    expect(pad).toContain("Alder pad rules");
    expect(pad).toContain("provenance?.author");
  });

  it("passes the artifact id from ArtifactViewer to the pad and keeps print transparency", () => {
    const viewer = fs.readFileSync(path.join(ROOT, "src/components/ArtifactViewer.tsx"), "utf8");
    expect(viewer).toContain("<DrawingPad data={model.data} artifactId={artifact.id} />");
    expect(viewer).toContain('parsed.planner === "pad_rules"');
    expect(viewer).toContain("parsed.provenance");
    const pad = fs.readFileSync(path.join(ROOT, "src/components/DrawingPad.tsx"), "utf8");
    expect(pad).toContain("transparent");
    expect(pad).toContain("apiUrl(`/api/v1/artifacts/${artifactId}/export.svg`)");
    expect(pad).toContain("apiUrl(`/api/v1/artifacts/${artifactId}/export.png`)");
  });
});
