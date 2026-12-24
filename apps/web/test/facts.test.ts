import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { FactsResponse } from "@alders-hollow/shared";
import {
  RAW_ENDPOINTS,
  compactNumber,
  feelingPercent,
  formatSigned,
  formatWorldMinute,
  modelIsOffline,
  modelStatus,
  ratioPercent,
  sourceBreakdown,
  sourceLabel,
  sourceTone,
} from "../src/lib/facts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function factsFixture(overrides: {
  enabled?: boolean;
  circuit_open?: boolean;
  sources?: Array<{ source: string; count: number }>;
} = {}): Pick<FactsResponse, "llm" | "decision_sources_24h"> {
  return {
    llm: {
      enabled: overrides.enabled ?? true,
      endpoint_host: "127.0.0.1:11435",
      small_model: "inkling-2-mini-sq-10",
      big_model: "inkling-2-mini-sq-10",
      timeout_ms: 60000,
      circuit_open: overrides.circuit_open ?? false,
      last_latency_ms: 180,
      last_success_at: "2026-12-24T10:00:00.000Z",
      fallbacks_today: 2,
    },
    decision_sources_24h: overrides.sources ?? [
      { source: "small_model", count: 12 },
      { source: "queued", count: 30 },
      { source: "autopilot", count: 8 },
      { source: "fallback", count: 5 },
    ],
  };
}

describe("facts view helpers", () => {
  it("calls the model offline when the circuit is open, disabled, or it chose nothing in 24h", () => {
    expect(modelIsOffline(factsFixture())).toBe(false);
    expect(modelIsOffline(factsFixture({ circuit_open: true }))).toBe(true);
    expect(modelIsOffline(factsFixture({ enabled: false }))).toBe(true);
    expect(modelIsOffline(factsFixture({ sources: [{ source: "queued", count: 40 }, { source: "fallback", count: 9 }] }))).toBe(true);
    expect(modelIsOffline(factsFixture({ sources: [{ source: "big_model", count: 2 }] }))).toBe(false);
    expect(modelIsOffline(null)).toBe(true);
  });

  it("describes the live model status and model-source count", () => {
    const live = modelStatus(factsFixture());
    expect(live.offline).toBe(false);
    expect(live.label).toBe("Model live");
    expect(live.modelSources24h).toBe(12);
    const offline = modelStatus(factsFixture({ circuit_open: true, sources: [{ source: "fallback", count: 3 }] }));
    expect(offline.offline).toBe(true);
    expect(offline.label).toBe("Model offline");
    expect(offline.detail).toContain("carrying on from queued moves, autopilot and fallback");
  });

  it("breaks decision sources down by count and share", () => {
    const rows = sourceBreakdown([
      { source: "fallback", count: 5 },
      { source: "queued", count: 30 },
      { source: "autopilot", count: 5 },
    ]);
    expect(rows.map((r) => r.source)).toEqual(["queued", "autopilot", "fallback"]);
    expect(rows[0].count).toBe(30);
    expect(rows[0].label).toBe("Queued move");
    expect(rows[0].share).toBeCloseTo(0.75, 5);
    expect(sourceBreakdown([])).toEqual([]);
    expect(sourceBreakdown(null)).toEqual([]);
    expect(sourceLabel("small_model")).toBe("Model · small");
    expect(sourceLabel("mystery")).toBe("mystery");
    expect(sourceTone("fallback")).toBe("amber");
    expect(sourceTone("queued")).toBe("sky");
  });

  it("formats percentages, world minutes, numbers and signed mood modifiers safely", () => {
    expect(ratioPercent(0.62)).toBe("62%");
    expect(ratioPercent(2)).toBe("100%");
    expect(ratioPercent(-1)).toBe("0%");
    expect(ratioPercent(Number.NaN)).toBe("0%");
    expect(feelingPercent(0)).toBe("50%");
    expect(feelingPercent(1)).toBe("100%");
    expect(feelingPercent(-1)).toBe("0%");
    expect(feelingPercent(4)).toBe("100%");
    expect(formatWorldMinute(0)).toBe("00:00");
    expect(formatWorldMinute(545)).toBe("09:05");
    expect(formatWorldMinute(1439)).toBe("23:59");
    expect(formatWorldMinute(1445)).toBe("00:05");
    expect(formatWorldMinute(-5)).toBe("23:55");
    expect(compactNumber(1234)).toBe("1,234");
    expect(compactNumber(undefined)).toBe("0");
    expect(formatSigned(0.06)).toBe("+0.06");
    expect(formatSigned(-0.13)).toBe("-0.13");
    expect(formatSigned(Number.NaN)).toBe("+0.00");
  });

  it("links the raw data endpoints and documents the public page", () => {
    const paths = RAW_ENDPOINTS.map((endpoint) => endpoint.path);
    for (const required of [
      "/api/v1/now",
      "/api/v1/feed",
      "/api/v1/mind",
      "/api/v1/memories",
      "/api/v1/who",
      "/api/v1/facts",
      "/api/v1/learning",
      "/api/v1/brain/mri",
      "/api/v1/artifacts",
      "/api/v1/shop",
      "/api/v1/purse",
      "/api/v1/economy",
      "/api/v1/world/layout",
    ]) {
      expect(paths).toContain(required);
    }
    const page = fs.readFileSync(path.join(ROOT, "src/app/facts/page.tsx"), "utf8");
    expect(page).toContain("FactsView");
    expect(page).toContain("fetchPurse");
    expect(page).not.toContain("redirect(");
    const view = fs.readFileSync(path.join(ROOT, "src/components/FactsView.tsx"), "utf8");
    expect(view).toContain("How Alder works");
    expect(view).toContain("What decides right now");
    const helpers = fs.readFileSync(path.join(ROOT, "src/lib/facts.ts"), "utf8");
    expect(helpers).toContain("carrying on from queued moves");
    const footer = fs.readFileSync(path.join(ROOT, "src/components/SiteFooter.tsx"), "utf8");
    expect(footer).toContain('href: "/facts"');
  });
});
