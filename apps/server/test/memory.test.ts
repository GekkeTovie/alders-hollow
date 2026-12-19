import { describe, expect, it } from "vitest";
import { MemoryManager } from "../src/brain/MemoryManager";
import { FakeBrainStore } from "./helpers/brainFakeStore";

const FIXED_NOW = 1_700_000_000_000;
const nowIso = (ms = FIXED_NOW) => new Date(ms).toISOString();

describe("MemoryManager", () => {
  it("berekent de v2.1 retentiescore als 0.45*strength + 0.35*ln(recalled+1) + 0.20*exp(-0.08*days)", () => {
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
    const expected = 0.45 * 0.8 + 0.35 * Math.log(4) + 0.2 * Math.exp(-0.08 * 14);
    expect(manager.score(memory, 24)).toBeCloseTo(expected, 10);
    expect(manager.score({ ...memory, created_day: 24 }, 24)).toBeCloseTo(0.45 * 0.8 + 0.35 * Math.log(4) + 0.2, 10);
  });

  it("houdt per partitie het v2.1-slot en archiveert de zwakste in die partitie", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    const weak = manager.add({ text: "Weak old memory at the gate.", kind: "episodic", strength: 0.05, created_day: 1 });
    for (let i = 0; i < 14; i += 1) {
      manager.add({ text: `Strong memory number ${i} about the pond.`, kind: "episodic", strength: 0.9, created_day: 50 });
    }
    expect(store.countActiveMemories()).toBe(15);
    const strong = manager.add({ text: "New strong memory about the moon.", partition: "episodic", kind: "episodic", strength: 0.8, created_day: 50 });
    expect(store.countActiveMemories()).toBe(15);
    expect(store.countArchivedMemories()).toBe(1);
    const all = store.getMemories({ includeArchived: true });
    expect(all.find((m) => m.id === weak.id)?.archived).toBe(1);
    expect(all.find((m) => m.id === weak.id)?.archived_at).toBeTruthy();
    expect(store.getMemories().some((m) => m.id === strong.id)).toBe(true);
    expect(manager.partitionCounts().episodic).toBe(15);
  });

  it("laat een nieuwe herinnering niet toe als die zwakker is dan alle in de volle partitie", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    const ids: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      const m = manager.add({ text: `Existing strong memory ${i}.`, kind: "episodic", strength: 1, created_day: 50 });
      ids.push(m.id);
      store.updateMemory(m.id, { recalled: 5 });
    }
    const fresh = manager.add({ text: "A nearly forgotten dream.", partition: "episodic", kind: "episodic", strength: 0.01, created_day: 50 });
    expect(fresh.id).toBe(0);
    expect(store.countActiveMemories()).toBe(15);
    expect(store.getMemories({ includeArchived: true }).find((m) => m.id === fresh.id)).toBeUndefined();
    const activeIds = new Set(store.getMemories().map((m) => m.id));
    for (const id of ids) expect(activeIds.has(id)).toBe(true);
  });

  it("herstelt een overvolle partitie ook als een directe schrijfactie de limiet omzeilde", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    for (let i = 0; i < 13; i += 1) {
      store.insertMemory({ text: `Legacy social memory ${i}.`, kind: "social", strength: 0.9, created_day: 5 });
    }
    expect(manager.partitionCounts().social).toBe(13);
    const fresh = manager.add({ text: "A nearly forgotten dream.", partition: "social", kind: "social", strength: 0.01, created_day: 5 });
    expect(fresh.id).toBe(0);
    expect(manager.partitionCounts().social).toBe(10);
    expect(store.countActiveMemories()).toBe(10);
    expect(store.countArchivedMemories()).toBe(3);
    expect(store.getMemories({ includeArchived: true }).filter((m) => m.archived === 1)).toHaveLength(3);
  });

  it("trimt bestaande overloop naar de partitielimiet met de zwakste als slachtoffer", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    const weak = store.insertMemory({ text: "Weak legacy social memory.", kind: "social", strength: 0.05, created_day: 1 });
    for (let i = 0; i < 11; i += 1) {
      store.insertMemory({ text: `Strong legacy social memory ${i}.`, kind: "social", strength: 0.9, created_day: 5 });
    }
    expect(manager.reconcileLimits(5)).toBe(2);
    expect(manager.partitionCounts().social).toBe(10);
    const all = store.getMemories({ includeArchived: true });
    expect(all.find((m) => m.id === weak.id)?.archived).toBe(1);
    expect(all.filter((m) => m.archived === 0)).toHaveLength(10);
  });

  it("verhoogt recalled en last_recalled_at bij recall, één keer per unieke id", () => {
    const store = new FakeBrainStore();
    const manager = new MemoryManager(store, 50, { nowMs: () => FIXED_NOW });
    const a = manager.add({ text: "Memory A.", kind: "episodic", strength: 0.5, created_day: 1 });
    const b = manager.add({ text: "Memory B.", kind: "social", strength: 0.5, created_day: 1 });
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
    manager.add({ text: "The pond was quiet tonight.", kind: "discovery", strength: 0.6, created_day: 9 });
    manager.add({ text: "The piano made a soft tone.", kind: "creation", strength: 0.7, created_day: 9 });
    manager.add({ text: "A visitor asked about the moon.", kind: "social", strength: 0.6, created_day: 9 });
    const best = manager.add({ text: "The pond reflected the moon.", kind: "discovery", strength: 0.5, created_day: 10 });
    const stamp = nowIso(FIXED_NOW + 9000);

    const picked = manager.selectRelevant("pond moon", 10, 3, stamp);
    expect(picked).toHaveLength(3);
    expect(picked[0]?.id).toBe(best.id);
    expect(picked[0]?.text).toContain("pond");
    expect(picked[0]?.text).toContain("moon");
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
      manager.add({ text: `A general memory ${i} about the night.`, kind: "episodic", strength: 0.4, created_day: 5 });
    }
    const picked = manager.selectRelevant("night", 5, 5);
    expect(picked).toHaveLength(5);
  });
});
