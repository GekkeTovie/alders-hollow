import { describe, expect, it } from "vitest";
import { MemoryManager } from "../src/brain/MemoryManager";
import { FakeBrainStore } from "./helpers/brainFakeStore";

const FIXED_NOW = 1_700_000_000_000;
const nowIso = (ms = FIXED_NOW) => new Date(ms).toISOString();

describe("MemoryManager", () => {
  it("berekent de evictiescore als strength * recency_decay + ln(recalled + 1)", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50);
    const memory = {
      id: 1,
      text: "test",
      kind: "episodic" as const,
      strength: 0.8,
      recalled: 3,
      created_day: 10,
      created_at: nowIso(),
      last_recalled_at: null,
    };
    const expected = 0.8 * Math.exp(-14 / 14) + Math.log(3 + 1);
    expect(manager.score(memory, 24)).toBeCloseTo(expected, 10);
    expect(manager.score({ ...memory, created_day: 24 }, 24)).toBeCloseTo(0.8 + Math.log(4), 10);
  });

  it("houdt maximaal 50 actieve herinneringen en archiveert de zwakste", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    const weak = manager.add({ text: "Zwakke oude herinnering bij de poort.", kind: "episodic", strength: 0.05, created_day: 1 });
    for (let i = 0; i < 49; i += 1) {
      manager.add({ text: `Sterke herinnering nummer ${i} over de vijver.`, kind: "discovery", strength: 0.9, created_day: 50 });
    }
    expect(store.countActiveMemories()).toBe(50);

    const strong = manager.add({ text: "Nieuwe sterke herinnering over de maan.", kind: "creation", strength: 0.8, created_day: 50 });
    expect(store.countActiveMemories()).toBe(50);
    expect(store.countArchivedMemories()).toBe(1);

    const all = store.getMemories({ includeArchived: true });
    const weakRow = all.find((m) => m.id === weak.id);
    expect(weakRow?.archived).toBe(1);
    expect(weakRow?.archived_at).toBeTruthy();
    expect(store.getMemories().some((m) => m.id === strong.id)).toBe(true);
    expect(all).toHaveLength(51);
  });

  it("archiveert de nieuwe herinnering zelf als die zwakker is dan alle bestaande", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    const ids: number[] = [];
    for (let i = 0; i < 50; i += 1) {
      const m = manager.add({ text: `Bestaande sterke herinnering ${i}.`, kind: "discovery", strength: 1, created_day: 50 });
      ids.push(m.id);
      store.updateMemory(m.id, { recalled: 5 });
    }
    const fresh = manager.add({ text: "Bijna vergeten droom.", kind: "episodic", strength: 0.01, created_day: 50 });
    expect(store.countActiveMemories()).toBe(50);
    expect(store.getMemories({ includeArchived: true }).find((m) => m.id === fresh.id)?.archived).toBe(1);
    const activeIds = new Set(store.getMemories().map((m) => m.id));
    for (const id of ids) expect(activeIds.has(id)).toBe(true);
  });

  it("verhoogt recalled en last_recalled_at bij recall, één keer per unieke id", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    const a = manager.add({ text: "Herinnering A.", kind: "episodic", strength: 0.5, created_day: 1 });
    const b = manager.add({ text: "Herinnering B.", kind: "social", strength: 0.5, created_day: 1 });
    const stamp = nowIso(FIXED_NOW + 5000);
    manager.recall([a.id, a.id, b.id, 99999], stamp);
    const rows = store.getMemories();
    expect(rows.find((m) => m.id === a.id)?.recalled).toBe(1);
    expect(rows.find((m) => m.id === a.id)?.last_recalled_at).toBe(stamp);
    expect(rows.find((m) => m.id === b.id)?.recalled).toBe(1);
  });

  it("selecteert top-relevante herinneringen voor de prompt en markeert ze als recalled", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    manager.add({ text: "De vijver was rustig vanavond.", kind: "discovery", strength: 0.6, created_day: 9 });
    manager.add({ text: "De piano maakte een zachte toon.", kind: "creation", strength: 0.7, created_day: 9 });
    manager.add({ text: "Een bezoeker vroeg naar de maan.", kind: "social", strength: 0.6, created_day: 9 });
    const best = manager.add({ text: "De vijver weerspiegelde de maan.", kind: "discovery", strength: 0.5, created_day: 10 });
    const stamp = nowIso(FIXED_NOW + 9000);

    const picked = manager.selectRelevant("vijver maan", 10, 3, stamp);
    expect(picked).toHaveLength(3);
    expect(picked[0]?.id).toBe(best.id);
    expect(picked[0]?.text).toContain("vijver");
    expect(picked[0]?.text).toContain("maan");
    expect(picked[0]?.recalled).toBe(1);
    expect(picked[0]?.last_recalled_at).toBe(stamp);
    const storedBest = store.getMemories().find((m) => m.id === best.id);
    expect(storedBest?.recalled).toBe(1);
    expect(storedBest?.last_recalled_at).toBe(stamp);
  });

  it("geeft nooit meer dan het gevraagde aantal en sorteert op relevantie", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    for (let i = 0; i < 12; i += 1) {
      manager.add({ text: `Algemene herinnering ${i} over de nacht.`, kind: "episodic", strength: 0.4, created_day: 5 });
    }
    const picked = manager.selectRelevant("nacht", 5, 5);
    expect(picked).toHaveLength(5);
  });
});
