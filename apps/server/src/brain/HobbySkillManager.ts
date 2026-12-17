import type { HobbySkillRecord, V21Store, WorldStore } from "../contracts";

export interface SelfCritiqueResult {
  skill: HobbySkillRecord;
  critique: string;
  xp_gained: number;
}

const XP_PER_CREATION = 10;

function v21(store: WorldStore): Partial<V21Store> {
  return store as Partial<V21Store>;
}

/**
 * Taste & skill arc: every hobby tracks skill tier 1-5, xp, taste notes and the
 * latest mandatory one-sentence self-critique. The critique is injected into the
 * next prompt for that medium.
 */
export class HobbySkillManager {
  private readonly store: WorldStore;
  private readonly nowMs: () => number;

  constructor(store: WorldStore, options: { nowMs?: () => number } = {}) {
    this.store = store;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  list(): HobbySkillRecord[] {
    return v21(this.store).getHobbySkills?.() ?? [];
  }

  get(topic: string): HobbySkillRecord | null {
    return v21(this.store).getHobbySkill?.(topic) ?? null;
  }

  latestCritique(topic?: string): HobbySkillRecord | null {
    const skills = this.list().filter((skill) => Boolean(skill.last_self_critique?.trim()));
    if (skills.length === 0) return null;
    if (topic) {
      const exact = skills.find((skill) => skill.topic === topic.trim().toLowerCase());
      if (exact) return exact;
    }
    return skills.sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;
  }

  /** Record a finished creation with its mandatory one-sentence critique. */
  recordCreation(topic: string, critique: string, xp = XP_PER_CREATION): SelfCritiqueResult | null {
    const store = v21(this.store);
    if (!store.upsertHobbySkill) return null;
    const cleanTopic = topic.trim().toLowerCase() || "drawing";
    const cleanCritique = critique.replace(/\s+/g, " ").trim().slice(0, 300);
    const existing = this.get(cleanTopic);
    const next = store.upsertHobbySkill({
      topic: cleanTopic,
      xp: (existing?.xp ?? 0) + Math.max(0, xp),
      last_self_critique: cleanCritique || existing?.last_self_critique || null,
      updated_at: new Date(this.nowMs()).toISOString(),
    });
    return { skill: next, critique: next.last_self_critique ?? cleanCritique, xp_gained: Math.max(0, xp) };
  }

  /** Add a short taste note without overwriting earlier observations. */
  addTasteNote(topic: string, note: string): HobbySkillRecord | null {
    const store = v21(this.store);
    if (!store.upsertHobbySkill) return null;
    const existing = this.get(topic);
    const clean = note.replace(/\s+/g, " ").trim().slice(0, 180);
    if (!clean) return existing;
    const taste = [existing?.taste_notes, clean].filter(Boolean).join("; ").slice(-500);
    return store.upsertHobbySkill({ topic, taste_notes: taste, updated_at: new Date(this.nowMs()).toISOString() });
  }

  /** Passive skill growth from consolidated activity; keeps the last critique. */
  addXp(topic: string, xp: number): HobbySkillRecord | null {
    const store = v21(this.store);
    if (!store.upsertHobbySkill) return null;
    const existing = this.get(topic);
    return store.upsertHobbySkill({
      topic,
      xp: (existing?.xp ?? 0) + Math.max(0, xp),
      updated_at: new Date(this.nowMs()).toISOString(),
    });
  }
}
