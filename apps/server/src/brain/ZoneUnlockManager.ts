import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config";
import type {
  V21Store,
  WorldStore,
  ZoneUnlockRecord,
  ZoneUnlockTriggerKind,
} from "../contracts";
import type { InterestRecord, InterestStage } from "@alders-hollow/shared";

export interface ZoneUnlockDefinition {
  zone_id: string;
  gate_id: string;
  zone_name: string;
  future_interest: string;
  min_stage: InterestStage;
  min_momentum: number;
  interest_topics: string[];
  tik_actions: string[];
  tik_min_actions: number;
  message: string;
}

interface ZoneUnlockConfigFile {
  version?: number;
  state_key?: string;
  zones?: ZoneUnlockDefinition[];
}

export interface ZoneUnlockManagerOptions {
  configPath?: string;
  nowMs?: () => number;
  worldMinute?: number;
}

const STAGE_RANK: Record<InterestStage, number> = {
  faded: 0,
  interest: 1,
  hobby: 2,
  mastery: 3,
};

const DEFAULT_STATE_KEY = "zone_unlocks_v1";
const DEFAULT_WORLD_MINUTE = 540;

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function cleanStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => cleanText(item).toLowerCase())
    .filter((item) => item.length > 0);
}

function parseDefinition(raw: unknown): ZoneUnlockDefinition | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const zoneId = cleanText(source.zone_id);
  const gateId = cleanText(source.gate_id);
  const zoneName = cleanText(source.zone_name);
  const message = cleanText(source.message);
  if (!zoneId || !gateId || !zoneName || !message) return null;
  const minStageRaw = cleanText(source.min_stage) as InterestStage;
  const minStage: InterestStage =
    minStageRaw === "interest" || minStageRaw === "hobby" || minStageRaw === "mastery" ? minStageRaw : "hobby";
  const minMomentum = Number(source.min_momentum);
  if (!Number.isFinite(minMomentum) || minMomentum < 0) return null;
  const tikMinRaw = Number(source.tik_min_actions ?? 0);
  const tikMinActions = Number.isFinite(tikMinRaw) && tikMinRaw > 0 ? Math.floor(tikMinRaw) : 0;
  return {
    zone_id: zoneId,
    gate_id: gateId,
    zone_name: zoneName,
    future_interest: cleanText(source.future_interest),
    min_stage: minStage,
    min_momentum: minMomentum,
    interest_topics: cleanStringList(source.interest_topics),
    tik_actions: cleanStringList(source.tik_actions),
    tik_min_actions: tikMinActions,
    message,
  };
}

/**
 * Determines whether a still-locked zone should open based on Alder's
 * consolidated interests or (where configured) progress with Tik.
 * Unlocks are idempotent and persisted in zone_unlocks plus an English action log line.
 */
export class ZoneUnlockManager {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly configPath: string;
  private readonly nowMs: () => number;
  private readonly worldMinute: number;
  private loaded: { stateKey: string; zones: ZoneUnlockDefinition[] } | null = null;

  constructor(config: AppConfig, store: WorldStore, options: ZoneUnlockManagerOptions = {}) {
    this.config = config;
    this.store = store;
    this.configPath = options.configPath ?? path.join(config.rootDir, "apps", "server", "config", "zone-unlocks.json");
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.worldMinute = options.worldMinute ?? DEFAULT_WORLD_MINUTE;
  }

  private loadFile(): { stateKey: string; zones: ZoneUnlockDefinition[] } {
    if (this.loaded) return this.loaded;
    let parsed: ZoneUnlockConfigFile = {};
    try {
      parsed = JSON.parse(fs.readFileSync(this.configPath, "utf8")) as ZoneUnlockConfigFile;
    } catch {
      parsed = {};
    }
    const zones = Array.isArray(parsed.zones)
      ? parsed.zones.map(parseDefinition).filter((zone): zone is ZoneUnlockDefinition => zone !== null)
      : [];
    const stateKey = cleanText(parsed.state_key) || DEFAULT_STATE_KEY;
    this.loaded = { stateKey, zones };
    return this.loaded;
  }

  definitions(): ZoneUnlockDefinition[] {
    return this.loadFile().zones.map((zone) => ({
      ...zone,
      interest_topics: [...zone.interest_topics],
      tik_actions: [...zone.tik_actions],
    }));
  }

  /** Zones that are still marked locked in town-layout.json. */
  private lockedTownZoneIds(): Set<string> {
    const zones = this.config.town.zones ?? [];
    return new Set(zones.filter((zone) => zone.unlocked !== true).map((zone) => zone.id));
  }

  listUnlocked(): ZoneUnlockRecord[] {
    const store = this.store as Partial<V21Store>;
    if (typeof store.listZoneUnlocks === "function") {
      return store.listZoneUnlocks();
    }
    try {
      const raw = this.store.getKv(this.loadFile().stateKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as ZoneUnlockRecord[]) : [];
    } catch {
      return [];
    }
  }

  isUnlocked(zoneId: string): boolean {
    return this.listUnlocked().some((record) => record.zone_id === zoneId);
  }

  private persist(record: ZoneUnlockRecord): ZoneUnlockRecord {
    const store = this.store as Partial<V21Store>;
    if (typeof store.insertZoneUnlock === "function") {
      return store.insertZoneUnlock(record);
    }
    const existing = this.listUnlocked();
    if (!existing.some((item) => item.zone_id === record.zone_id)) {
      existing.push(record);
      try {
        this.store.setKv(this.loadFile().stateKey, JSON.stringify(existing));
      } catch {
        // persistence is best effort for lightweight test stores
      }
    }
    return record;
  }

  private matchingInterest(
    definition: ZoneUnlockDefinition,
    interests: InterestRecord[],
  ): InterestRecord | null {
    const keywords = definition.interest_topics;
    if (keywords.length === 0) return null;
    const requiredRank = STAGE_RANK[definition.min_stage];
    const matches = interests
      .filter((interest) => STAGE_RANK[interest.stage] >= requiredRank)
      .filter((interest) => interest.momentum >= definition.min_momentum)
      .filter((interest) => {
        const topic = interest.topic.trim().toLowerCase();
        if (!topic) return false;
        return keywords.some(
          (keyword) =>
            topic === keyword ||
            topic.includes(keyword) ||
            (keyword.length >= 5 && keyword.includes(topic)),
        );
      })
      .sort((a, b) => b.momentum - a.momentum || a.topic.localeCompare(b.topic));
    return matches[0] ?? null;
  }

  private tikProgressCount(definition: ZoneUnlockDefinition): number {
    if (definition.tik_actions.length === 0 || definition.tik_min_actions <= 0) return 0;
    const wanted = new Set(definition.tik_actions);
    try {
      return this.store
        .listActionLogs({ limit: 5000 })
        .filter((log) => wanted.has(log.action_type)).length;
    } catch {
      return 0;
    }
  }

  /**
   * Check all still-locked zones and persist any newly earned unlocks.
   * Returns only the unlocks created by this call.
   */
  evaluate(day: number, nowIso: string = new Date(this.nowMs()).toISOString()): ZoneUnlockRecord[] {
    const worldDay = Number.isFinite(day) && day >= 1 ? Math.floor(day) : 1;
    const { zones } = this.loadFile();
    const lockedIds = this.lockedTownZoneIds();
    const existingIds = new Set(this.listUnlocked().map((record) => record.zone_id));
    const interests = this.store.getInterests();
    const newlyUnlocked: ZoneUnlockRecord[] = [];

    for (const definition of zones) {
      if (existingIds.has(definition.zone_id)) continue;
      if (lockedIds.size > 0 && !lockedIds.has(definition.zone_id)) continue;

      let triggerKind: ZoneUnlockTriggerKind | null = null;
      let triggerDetail = "";
      let topic: string | null = null;
      let momentum = 0;

      const interest = this.matchingInterest(definition, interests);
      if (interest) {
        triggerKind = "interest";
        triggerDetail = `interest '${interest.topic}' (${interest.stage}, momentum ${interest.momentum})`;
        topic = interest.topic;
        momentum = interest.momentum;
      } else {
        const tikCount = this.tikProgressCount(definition);
        if (definition.tik_min_actions > 0 && tikCount >= definition.tik_min_actions) {
          triggerKind = "tik_progress";
          triggerDetail = `${tikCount} Tik care actions`;
          momentum = tikCount;
        }
      }
      if (!triggerKind) continue;

      const record: ZoneUnlockRecord = {
        zone_id: definition.zone_id,
        gate_id: definition.gate_id,
        zone_name: definition.zone_name,
        world_day: worldDay,
        trigger_kind: triggerKind,
        trigger_detail: triggerDetail,
        topic,
        momentum,
        message: definition.message,
        created_at: nowIso,
      };
      const stored = this.persist(record);
      newlyUnlocked.push(stored);
      existingIds.add(record.zone_id);

      try {
        this.store.insertActionLog({
          world_day: worldDay,
          world_minute: this.worldMinute,
          action_type: "zone_unlocked",
          target_location: definition.gate_id,
          payload_json: JSON.stringify({
            kind: "zone_unlock",
            zone_id: definition.zone_id,
            gate_id: definition.gate_id,
            zone_name: definition.zone_name,
            trigger_kind: triggerKind,
            trigger_detail: triggerDetail,
            topic,
            momentum,
          }),
          reason_why: definition.message,
          speech: null,
          decision_source: "fallback",
          created_at: nowIso,
        });
      } catch {
        // a failed log must not lose the unlock
      }
    }
    return newlyUnlocked;
  }
}
