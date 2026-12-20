import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CANONICAL_LOCATION_IDS } from "@alders-hollow/shared";

const configDir = fs.existsSync(path.resolve(process.cwd(), "config", "base-library.json"))
  ? path.resolve(process.cwd(), "config")
  : path.resolve(process.cwd(), "apps", "server", "config");

interface BaseLibraryEntry {
  id: string;
  topic: string;
  summary: string;
  detail: string;
  facts: string[];
  tags: string[];
  spark: string;
  locations: string[];
  actions: string[];
}

function collectActions(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectActions(item, out);
    return;
  }
  if (!node || typeof node !== "object") return;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "actions" && Array.isArray(value)) {
      for (const item of value) out.add(typeof item === "string" ? item : String((item as { id?: string })?.id ?? ""));
    }
    collectActions(value, out);
  }
}

describe("base library config", () => {
  it("has 20-40 new English topics with 5-10 short facts each and valid places and actions", () => {
    const raw = JSON.parse(fs.readFileSync(path.join(configDir, "base-library.json"), "utf8")) as {
      version: number;
      description: string;
      entries: BaseLibraryEntry[];
    };
    const existing = JSON.parse(fs.readFileSync(path.join(configDir, "interest-library.json"), "utf8")) as {
      entries: Array<{ id: string; topic: string }>;
    };
    const town = JSON.parse(fs.readFileSync(path.join(configDir, "town-layout.json"), "utf8")) as {
      locations: Array<{ actions: Array<{ id: string }> }>;
      global_actions: Array<{ id: string }>;
    };
    const interiors = JSON.parse(fs.readFileSync(path.join(configDir, "building-interiors.json"), "utf8")) as unknown;
    const validActions = new Set<string>([
      ...town.locations.flatMap((loc) => loc.actions.map((action) => action.id)),
      ...town.global_actions.map((action) => action.id),
    ]);
    collectActions(interiors, validActions);

    expect(raw.version).toBe(1);
    expect(raw.entries.length).toBeGreaterThanOrEqual(20);
    expect(raw.entries.length).toBeLessThanOrEqual(40);
    expect(new Set(raw.entries.map((e) => e.id)).size).toBe(raw.entries.length);
    expect(new Set(raw.entries.map((e) => e.topic.toLowerCase())).size).toBe(raw.entries.length);

    const existingIds = new Set(existing.entries.map((e) => e.id));
    const existingTopics = new Set(existing.entries.map((e) => e.topic.toLowerCase()));
    let factCount = 0;
    for (const entry of raw.entries) {
      expect(entry.id).toMatch(/^[a-z0-9_]+$/);
      expect(existingIds.has(entry.id), `duplicate id ${entry.id}`).toBe(false);
      expect(existingTopics.has(entry.topic.toLowerCase()), `duplicate topic ${entry.topic}`).toBe(false);
      expect(entry.summary.length).toBeGreaterThan(10);
      expect(entry.summary.length).toBeLessThanOrEqual(70);
      expect(entry.detail.length).toBeGreaterThanOrEqual(140);
      expect(entry.detail.length).toBeLessThanOrEqual(260);
      expect(entry.facts.length).toBeGreaterThanOrEqual(5);
      expect(entry.facts.length).toBeLessThanOrEqual(10);
      for (const fact of entry.facts) {
        expect(fact.length).toBeGreaterThan(15);
        expect(fact.length).toBeLessThanOrEqual(130);
        expect(fact.trim().endsWith(".") || fact.trim().endsWith("?")).toBe(true);
      }
      factCount += entry.facts.length;
      expect(entry.tags.length).toBeGreaterThanOrEqual(3);
      expect(entry.tags.length).toBeLessThanOrEqual(5);
      expect(entry.spark.length).toBeGreaterThan(10);
      // Plain ASCII English only: no accented characters.
      expect(/[^\x20-\x7e]/.test(JSON.stringify(entry)), `non-ascii in ${entry.id}`).toBe(false);
      // No Dutch function words leaking into the English library.
      expect(/\b(het|een|niet|van|voor|maar|zijn|wordt|naar|ook|nog|wel|geen|mijn|jouw|de|en)\b/i.test(
        `${entry.summary} ${entry.detail} ${entry.facts.join(" ")}`,
      )).toBe(false);
      expect(entry.locations.length).toBeGreaterThanOrEqual(2);
      expect(entry.locations.length).toBeLessThanOrEqual(4);
      for (const loc of entry.locations) expect(CANONICAL_LOCATION_IDS).toContain(loc);
      expect(entry.actions.length).toBeGreaterThanOrEqual(2);
      expect(entry.actions.length).toBeLessThanOrEqual(5);
      for (const action of entry.actions) expect(validActions.has(action), `${entry.id}: ${action}`).toBe(true);
    }
    expect(factCount).toBeGreaterThanOrEqual(raw.entries.length * 5);
  });
});
