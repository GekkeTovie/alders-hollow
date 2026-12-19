import {
  professionBonusValue,
  professionProgress,
  type ProfessionBonusConfig,
  type ProfessionConfigEntry,
  type ProfessionRecord,
  type ProfessionsConfig,
} from "@alders-hollow/shared";
import type { WorldStore } from "../contracts";
import { asRow, num, rawDb } from "./v21/db";

export interface ProfessionXpResult {
  profession: string;
  gained: number;
  xp: number;
  level: number;
  leveled_up: boolean;
  capped: boolean;
}

interface DailyProfessionState {
  xp: Record<string, number>;
  keys: string[];
}

/**
 * General experience/mastery model (answer 1d). One table (`professions`) and one config
 * (`professions.json`); any activity can be added with a config block.
 */
export class ProfessionManager {
  private readonly store: WorldStore;
  private readonly config: ProfessionsConfig;
  private readonly entries: Map<string, ProfessionConfigEntry>;
  private readonly byAction: Map<string, ProfessionConfigEntry>;

  constructor(store: WorldStore, config?: ProfessionsConfig) {
    this.store = store;
    this.config = config ?? { version: 1, professions: [] };
    this.entries = new Map();
    this.byAction = new Map();
    for (const entry of this.config.professions ?? []) {
      this.entries.set(entry.id, entry);
      for (const action of entry.actions ?? []) {
        if (!this.byAction.has(action)) this.byAction.set(action, entry);
      }
    }
    this.ensureRows();
  }

  private db() {
    return rawDb(this.store);
  }

  private ensureRows(): void {
    const db = this.db();
    if (!db) return;
    const insert = db.prepare("INSERT OR IGNORE INTO professions (profession, level, xp, updated_day) VALUES (?, 1, 0, 0)");
    for (const id of this.entries.keys()) insert.run(id);
  }

  configFor(profession: string): ProfessionConfigEntry | null {
    return this.entries.get(profession) ?? null;
  }

  professionForAction(actionId: string): string | null {
    return this.byAction.get(actionId)?.id ?? null;
  }

  private dailyKey(day: number): string {
    return `profession_daily:${Math.max(1, Math.floor(day))}`;
  }

  private readDaily(day: number): DailyProfessionState {
    try {
      const raw = this.store.getKv(this.dailyKey(day));
      if (!raw) return { xp: {}, keys: [] };
      const parsed = JSON.parse(raw) as { xp?: Record<string, unknown>; keys?: unknown };
      const xp: Record<string, number> = {};
      if (parsed.xp && typeof parsed.xp === "object") {
        for (const [key, value] of Object.entries(parsed.xp)) {
          const n = Number(value);
          if (Number.isFinite(n) && n > 0) xp[key] = Math.floor(n);
        }
      }
      const keys = Array.isArray(parsed.keys) ? parsed.keys.filter((k): k is string => typeof k === "string") : [];
      return { xp, keys };
    } catch {
      return { xp: {}, keys: [] };
    }
  }

  private writeDaily(day: number, state: DailyProfessionState): void {
    try {
      this.store.setKv(this.dailyKey(day), JSON.stringify(state));
    } catch {
      // Accelerated tests zonder kv mogen nooit stukgaan op xp.
    }
  }

  private row(profession: string): { xp: number; level: number } {
    const db = this.db();
    if (!db) return { xp: 0, level: 1 };
    const row = asRow(db.prepare("SELECT * FROM professions WHERE profession = ?").get(profession));
    const xp = Math.max(0, Math.floor(num(row?.xp, 0)));
    return { xp, level: professionProgress(xp).level };
  }

  level(profession: string): number {
    return this.row(profession).level;
  }

  xp(profession: string): number {
    return this.row(profession).xp;
  }

  bonus(profession: string, key: keyof ProfessionBonusConfig): number {
    const entry = this.configFor(profession);
    if (!entry) return 0;
    return professionBonusValue(entry.bonuses, key, this.level(profession));
  }

  list(): ProfessionRecord[] {
    const records: ProfessionRecord[] = [];
    for (const entry of this.entries.values()) {
      const row = this.row(entry.id);
      const progress = professionProgress(row.xp);
      const unlocks = entry.unlocks ?? {};
      const nextUnlock = unlocks[String(progress.level + 1)] ?? null;
      records.push({
        profession: entry.id,
        label: entry.label,
        level: progress.level,
        xp: progress.xp,
        xp_into_level: progress.xp_into_level,
        xp_for_next: progress.xp_for_next,
        next_threshold: progress.next_threshold,
        max_level: progress.max_level,
        unlocks,
        next_unlock: nextUnlock,
      });
    }
    // Hoogste niveau eerst, daarna configvolgorde.
    return records.sort((a, b) => b.level - a.level || b.xp - a.xp);
  }

  /** Voeg xp toe met dagcap en anti-herhaling; geeft de niveaustatus terug. */
  addXp(
    profession: string,
    amount: number,
    opts: { day: number; actionKey?: string; newDiscovery?: boolean } = { day: 1 },
  ): ProfessionXpResult {
    const entry = this.configFor(profession);
    const day = Math.max(1, Math.floor(opts.day));
    if (!entry) {
      return { profession, gained: 0, xp: 0, level: 1, leveled_up: false, capped: false };
    }
    const before = this.row(profession);
    const daily = this.readDaily(day);
    if (opts.actionKey && daily.keys.includes(opts.actionKey)) {
      return { profession, gained: 0, xp: before.xp, level: before.level, leveled_up: false, capped: true };
    }
    const xpMultiplier = 1 + professionBonusValue(entry.bonuses, "xp_multiplier_per_level", before.level);
    let wanted = Math.max(0, Math.floor(amount * xpMultiplier));
    if (opts.newDiscovery) wanted += Math.max(0, Math.floor(entry.xp_per_new_discovery ?? 0));
    const usedToday = daily.xp[profession] ?? 0;
    const cap = Math.max(1, Math.floor(entry.daily_xp_cap ?? 100));
    const room = Math.max(0, cap - usedToday);
    const gained = Math.min(wanted, room);
    if (opts.actionKey) daily.keys.push(opts.actionKey);
    if (gained > 0) daily.xp[profession] = usedToday + gained;
    this.writeDaily(day, daily);

    const xpAfter = before.xp + gained;
    const levelAfter = professionProgress(xpAfter).level;
    const db = this.db();
    if (db && (gained > 0 || levelAfter !== before.level)) {
      db.prepare("UPDATE professions SET xp = ?, level = ?, updated_day = ? WHERE profession = ?").run(
        xpAfter,
        levelAfter,
        day,
        profession,
      );
    }
    return {
      profession,
      gained,
      xp: xpAfter,
      level: levelAfter,
      leveled_up: levelAfter > before.level,
      capped: gained < wanted,
    };
  }

  /**
   * Ken xp toe voor een uitgevoerde actie (engine-actie, locatieactie of interior-interactie).
   * Geeft null terug als de actie bij geen enkele professie hoort.
   */
  recordAction(
    actionId: string,
    opts: { day: number; success?: boolean; actionKey?: string; newDiscovery?: boolean },
  ): ProfessionXpResult | null {
    const entry = this.byAction.get(actionId);
    if (!entry) return null;
    const base = opts.success === false ? entry.xp_per_failure : entry.xp_per_success;
    return this.addXp(entry.id, base, {
      day: opts.day,
      actionKey: opts.actionKey ?? actionId,
      newDiscovery: opts.newDiscovery,
    });
  }

  snapshot(): ProfessionRecord[] {
    return this.list();
  }
}
