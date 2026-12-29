import {
  NEED_KEYS,
  findActionDef,
  locationOfAction,
  type ActionDef,
  type NeedKey,
  type Needs,
  type ResidentSummary,
  type ResidentWantRecord,
  type ResidentWantStep,
  type TownLocation,
} from "@alders-hollow/shared";
import type { AppConfig, ResidentDef, ResidentWantDef } from "../config";
import type { WorldStore } from "../contracts";
import { clamp } from "./NeedsSystem";
import { V21Repository } from "./v21/V21Repository";

interface NpcResidentState {
  needs: Record<string, Partial<Record<NeedKey, number>>>;
  cooldowns: Record<string, number>;
  alder_last_plan_minute?: number;
}

const NEED_LABELS: Record<NeedKey, string> = {
  rest: "Rest",
  curiosity: "Curiosity",
  social: "Company",
  expression: "Expression",
  quiet: "Quiet",
  food: "Food",
  stimulation: "Stimulation",
};

const NPC_NEED_THRESHOLD = 0.56;
const DEFAULT_MAX_STEPS = 2;

function asNeedKey(value: unknown): NeedKey | null {
  return typeof value === "string" && (NEED_KEYS as string[]).includes(value) ? (value as NeedKey) : null;
}

function safeParseState(raw: string | null): NpcResidentState {
  if (!raw) return { needs: {}, cooldowns: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<NpcResidentState>;
    return {
      needs: parsed && typeof parsed.needs === "object" && parsed.needs ? parsed.needs : {},
      cooldowns: parsed && typeof parsed.cooldowns === "object" && parsed.cooldowns ? parsed.cooldowns : {},
      ...(typeof parsed?.alder_last_plan_minute === "number"
        ? { alder_last_plan_minute: parsed.alder_last_plan_minute }
        : {}),
    };
  } catch {
    return { needs: {}, cooldowns: {} };
  }
}

export interface ResidentWantUpdate {
  want: ResidentWantRecord;
  event: "created" | "progress" | "fulfilled" | "blocked" | "expired";
}

/**
 * Deterministic resident wants and plans for Alder, Tik and Echo.
 * Alder plans from his live needs + real town actions; WorldEngine executes the plan moves
 * through the normal action queue with decision_source "want_plan" (zero LLM calls).
 * Tik and Echo tick their own plans inside their configured zones and react to blocked zones.
 */
export class ResidentWants {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  readonly repo: V21Repository;
  private readonly stateKey: string;

  constructor(config: AppConfig, store: WorldStore, repo?: V21Repository) {
    this.config = config;
    this.store = store;
    this.repo = repo ?? new V21Repository(store);
    this.stateKey = config.residents.state_key || "resident_wants_v1";
  }

  get available(): boolean {
    return this.repo.available;
  }

  private state(): NpcResidentState {
    return safeParseState(this.store.getKv(this.stateKey));
  }

  private saveState(state: NpcResidentState): void {
    try {
      this.store.setKv(this.stateKey, JSON.stringify(state));
    } catch {
      // state is a convenience; the wants table remains the source of truth
    }
  }

  zoneOfLocation(locationId: string): string | null {
    const location = this.config.town.locations.find((entry) => entry.id === locationId);
    return location?.zone ?? null;
  }

  isZoneOpen(zoneId: string | null | undefined): boolean {
    if (!zoneId) return true;
    const zone = (this.config.town.zones ?? []).find((entry) => entry.id === zoneId);
    if (zone) {
      if (zone.unlocked === true) return true;
      // A runtime unlock may be recorded in SQLite even when the static layout still says false.
      return this.repo.hasZoneUnlock(zoneId);
    }
    return false;
  }

  zoneName(zoneId: string | null | undefined): string {
    if (!zoneId) return "the Hollow";
    const zone = (this.config.town.zones ?? []).find((entry) => entry.id === zoneId);
    return zone?.name_nl ?? zoneId.replace(/[_-]+/g, " ");
  }

  /* ------------------------------- Alder ---------------------------------- */

  /** Pick the best real action for a need, preferring unlocked zones and shorter stays. */
  bestActionFor(need: NeedKey): { location: TownLocation; action: ActionDef; delta: number } | null {
    let best: { location: TownLocation; action: ActionDef; delta: number; score: number } | null = null;
    for (const location of this.config.town.locations) {
      const zone = location.zone ?? null;
      if (!this.isZoneOpen(zone)) continue;
      for (const action of location.actions ?? []) {
        const delta = action.need_deltas?.[need];
        if (typeof delta !== "number" || !(delta > 0)) continue;
        const duration = Math.max(5, action.duration_sec || 30);
        const score = delta / duration;
        if (
          !best ||
          score > best.score + 1e-9 ||
          (Math.abs(score - best.score) <= 1e-9 && delta > best.delta) ||
          (Math.abs(score - best.score) <= 1e-9 &&
            delta === best.delta &&
            (duration < best.action.duration_sec ||
              (duration === best.action.duration_sec &&
                location.id.localeCompare(best.location.id) < 0)))
        ) {
          best = { location, action, delta, score };
        }
      }
    }
    return best ? { location: best.location, action: best.action, delta: best.delta } : null;
  }

  /**
   * Build and store Alder's next plan from his current needs. Returns null while a want is
   * active or the cooldown has not passed.
   */
  createAlderWant(
    needs: Needs,
    worldDay: number,
    worldMinute: number,
    nowIso: string,
  ): ResidentWantRecord | null {
    if (!this.available) return null;
    if (this.repo.activeResidentWant("alder")) return null;
    const cfg = this.config.residents.alder;
    const cadence = Math.max(1, cfg?.cadence_minutes ?? 25);
    const state = this.state();
    if (
      typeof state.alder_last_plan_minute === "number" &&
      worldMinute - state.alder_last_plan_minute < cadence
    ) {
      return null;
    }
    const maxSteps = Math.max(1, Math.min(3, cfg?.max_plan_steps ?? DEFAULT_MAX_STEPS));
    const ranked = [...NEED_KEYS]
      .map((key) => {
        const weight = this.config.needs.needs[key]?.weight ?? 0.15;
        const value = clamp(needs[key] ?? 0.5, 0, 1);
        return { key, urgency: (1 - value) * weight + (1 - value) * 0.001 };
      })
      .sort((a, b) => b.urgency - a.urgency || a.key.localeCompare(b.key));

    const steps: ResidentWantStep[] = [];
    const usedActions = new Set<string>();
    let primary: { need: NeedKey; location: TownLocation; action: ActionDef } | null = null;
    for (const row of ranked) {
      if (steps.length >= maxSteps) break;
      const candidate = this.bestActionFor(row.key);
      if (!candidate) continue;
      if (usedActions.has(candidate.action.id)) continue;
      usedActions.add(candidate.action.id);
      if (!primary) primary = { need: row.key, location: candidate.location, action: candidate.action };
      steps.push({
        index: steps.length,
        action_id: candidate.action.id,
        location_id: candidate.location.id,
        label: `${candidate.action.label} at ${candidate.location.name_nl}`,
        duration_sec: Math.max(5, candidate.action.duration_sec || 30),
        need_deltas: { ...candidate.action.need_deltas },
      });
    }
    if (!primary || steps.length === 0) return null;
    const title = `${NEED_LABELS[primary.need]}: ${primary.action.label}`;
    const created = this.repo.createResidentWant({
      resident_id: "alder",
      resident_name: "Alder",
      kind: "alder",
      need_key: primary.need,
      title,
      zone_id: primary.location.zone ?? null,
      location_id: primary.location.id,
      action_id: primary.action.id,
      status: "planned",
      plan: steps,
      created_day: worldDay,
      created_at: nowIso,
      speech: `I know what I need: ${primary.action.label.toLowerCase()}.`,
    });
    if (!created) return null;
    state.alder_last_plan_minute = worldMinute;
    this.saveState(state);
    return created;
  }

  markAlderWantActive(wantId: number, nowIso: string): ResidentWantRecord | null {
    return this.repo.updateResidentWant(wantId, { status: "active", updated_at: nowIso });
  }

  blockAlderWant(wantId: number, reason: string, nowIso: string): ResidentWantRecord | null {
    return this.repo.updateResidentWant(wantId, {
      status: "blocked",
      updated_at: nowIso,
      resolved_at: nowIso,
      reason,
      reaction: `I could not start that plan (${reason.replace(/_/g, " ")}); I will think of something else.`,
    });
  }

  completeAlderStep(wantId: number, stepIndex: number, nowIso: string): { want: ResidentWantRecord | null; fulfilled: boolean } {
    const current = this.repo.getResidentWant(wantId);
    if (!current) return { want: null, fulfilled: false };
    if (current.status === "fulfilled" || current.status === "blocked" || current.status === "expired") {
      return { want: current, fulfilled: current.status === "fulfilled" };
    }
    const nextStep = Math.max(current.current_step, stepIndex + 1);
    if (nextStep >= current.plan.length) {
      const label = NEED_LABELS[current.need_key] ?? current.need_key;
      const want = this.repo.updateResidentWant(wantId, {
        status: "fulfilled",
        current_step: current.plan.length,
        updated_at: nowIso,
        resolved_at: nowIso,
        reason: "need_met",
        reaction: `That did me good: ${label.toLowerCase()} is steadier now.`,
      });
      return { want, fulfilled: true };
    }
    const want = this.repo.updateResidentWant(wantId, {
      status: "active",
      current_step: nextStep,
      updated_at: nowIso,
    });
    return { want, fulfilled: false };
  }

  /* ---------------------------- Tik and Echo ------------------------------ */

  private npcNeeds(def: ResidentDef, state: NpcResidentState): Partial<Record<NeedKey, number>> {
    const existing = state.needs[def.id];
    if (existing && typeof existing === "object") return existing;
    const initial: Partial<Record<NeedKey, number>> = {};
    for (const key of NEED_KEYS) {
      if (typeof def.needs?.[key] === "number") initial[key] = clamp(def.needs[key]!, 0, 1);
    }
    state.needs[def.id] = initial;
    return initial;
  }

  private applyNpcDeltas(needs: Partial<Record<NeedKey, number>>, deltas: Partial<Record<NeedKey, number>>): void {
    for (const key of NEED_KEYS) {
      const delta = deltas?.[key];
      if (typeof delta !== "number" || !Number.isFinite(delta)) continue;
      needs[key] = clamp((needs[key] ?? 0.5) + delta, 0, 1);
    }
  }

  /**
   * Tick the non-Alder residents. Their plans advance on world seconds and settle their own
   * needs; a locked zone blocks the want with an explicit reason instead of faking success.
   */
  tickNpcResidents(
    worldDay: number,
    worldMinute: number,
    nowIso: string,
    deltaSeconds: number,
  ): ResidentWantUpdate[] {
    if (!this.available) return [];
    const dt = Math.max(0, Number.isFinite(deltaSeconds) ? deltaSeconds : 0);
    const state = this.state();
    const updates: ResidentWantUpdate[] = [];

    for (const def of this.config.residents.residents ?? []) {
      const needs = this.npcNeeds(def, state);
      // Needs decay per world minute (kept deliberately slow; plans restore them).
      for (const key of NEED_KEYS) {
        const decay = def.decay_per_minute?.[key];
        if (typeof decay !== "number" || !(decay > 0)) continue;
        needs[key] = clamp((needs[key] ?? 0.5) - (decay * dt) / 60, 0, 1);
      }

      let active = this.repo.activeResidentWant(def.id);
      if (active) {
        const zoneOk = this.isZoneOpen(active.zone_id);
        if (!zoneOk) {
          const blocked = this.repo.updateResidentWant(active.id, {
            status: "blocked",
            updated_at: nowIso,
            resolved_at: nowIso,
            reason: "zone_locked",
            reaction: `${def.name} wants "${active.title.toLowerCase()}", but ${this.zoneName(active.zone_id)} is still locked.`,
          });
          state.cooldowns[def.id] = worldMinute + Math.max(1, def.cooldown_minutes || 10);
          if (blocked) updates.push({ want: blocked, event: "blocked" });
          continue;
        }
        const step = active.plan[active.current_step] ?? active.plan[0];
        const duration = Math.max(1, step?.duration_sec ?? 20);
        const progress = active.progress_sec + dt;
        if (progress >= duration) {
          if (step?.need_deltas) this.applyNpcDeltas(needs, step.need_deltas);
          const nextStep = active.current_step + 1;
          if (nextStep >= active.plan.length) {
            const label = NEED_LABELS[active.need_key] ?? active.need_key;
            const done = this.repo.updateResidentWant(active.id, {
              status: "fulfilled",
              progress_sec: duration,
              current_step: active.plan.length,
              updated_at: nowIso,
              resolved_at: nowIso,
              reason: "need_met",
              reaction: `${def.name} is content: ${label.toLowerCase()} is steadier after "${active.title.toLowerCase()}".`,
            });
            state.cooldowns[def.id] = worldMinute + Math.max(1, def.cooldown_minutes || 10);
            if (done) updates.push({ want: done, event: "fulfilled" });
          } else {
            const next = this.repo.updateResidentWant(active.id, {
              progress_sec: 0,
              current_step: nextStep,
              updated_at: nowIso,
            });
            if (next) updates.push({ want: next, event: "progress" });
          }
        } else {
          this.repo.updateResidentWant(active.id, { progress_sec: progress, updated_at: nowIso });
        }
        continue;
      }

      const cooldownUntil = state.cooldowns[def.id] ?? 0;
      if (worldMinute < cooldownUntil) continue;
      const lowNeeds = NEED_KEYS.filter((key) => {
        const value = needs[key];
        return typeof value === "number" && value < NPC_NEED_THRESHOLD;
      }).sort((a, b) => (needs[a] ?? 1) - (needs[b] ?? 1) || a.localeCompare(b));
      if (lowNeeds.length === 0) continue;
      const need = lowNeeds[0]!;
      const wantDef: ResidentWantDef | undefined = (def.wants ?? []).find((entry) => entry.need_key === need);
      if (!wantDef) continue;
      const zoneId = wantDef.zone_id ?? this.zoneOfLocation(wantDef.location_id);
      if (!this.isZoneOpen(zoneId)) {
        const blocked = this.repo.createResidentWant({
          resident_id: def.id,
          resident_name: def.name,
          kind: def.kind,
          need_key: need,
          title: wantDef.title,
          zone_id: zoneId,
          location_id: wantDef.location_id,
          action_id: wantDef.action_id,
          status: "blocked",
          plan: [
            {
              index: 0,
              action_id: wantDef.action_id,
              location_id: wantDef.location_id,
              label: wantDef.title,
              duration_sec: Math.max(1, wantDef.duration_sec),
              need_deltas: wantDef.need_deltas,
            },
          ],
          created_day: worldDay,
          created_at: nowIso,
          speech: wantDef.speech,
        });
        if (blocked) {
          const merged = this.repo.updateResidentWant(blocked.id, {
            status: "blocked",
            updated_at: nowIso,
            resolved_at: nowIso,
            reason: "zone_locked",
            reaction: `${def.name} wants "${wantDef.title.toLowerCase()}", but ${this.zoneName(zoneId)} is still locked.`,
          });
          state.cooldowns[def.id] = worldMinute + Math.max(1, def.cooldown_minutes || 10);
          if (merged) updates.push({ want: merged, event: "blocked" });
        }
        continue;
      }
      const created = this.repo.createResidentWant({
        resident_id: def.id,
        resident_name: def.name,
        kind: def.kind,
        need_key: need,
        title: wantDef.title,
        zone_id: zoneId,
        location_id: wantDef.location_id,
        action_id: wantDef.action_id,
        status: "active",
        plan: [
          {
            index: 0,
            action_id: wantDef.action_id,
            location_id: wantDef.location_id,
            label: wantDef.title,
            duration_sec: Math.max(1, wantDef.duration_sec),
            need_deltas: wantDef.need_deltas,
          },
        ],
        created_day: worldDay,
        created_at: nowIso,
        speech: wantDef.speech,
      });
      if (created) updates.push({ want: created, event: "created" });
    }

    this.saveState(state);
    return updates;
  }

  /* ------------------------------- Snapshot -------------------------------- */

  summarizeResidents(alderNeeds?: Partial<Record<NeedKey, number>>): ResidentSummary[] {
    const state = this.state();
    const out: ResidentSummary[] = [];
    const alderActive = this.repo.activeResidentWant("alder");
    const alderLast = this.repo.lastResidentWant("alder");
    const dbState = alderNeeds ? null : this.store.getAgentState();
    const needs: Partial<Record<NeedKey, number>> = {};
    if (alderNeeds) {
      for (const key of NEED_KEYS) if (typeof alderNeeds[key] === "number") needs[key] = alderNeeds[key];
    } else if (dbState) {
      needs.rest = dbState.need_rest;
      needs.curiosity = dbState.need_curiosity;
      needs.social = dbState.need_social;
      needs.expression = dbState.need_expression;
      needs.quiet = dbState.need_quiet;
      needs.food = dbState.need_food;
      needs.stimulation = dbState.need_stimulation;
    }
    out.push({
      id: "alder",
      name: "Alder",
      kind: "alder",
      role: "Keeper of the Roost",
      needs,
      active_want_id: alderActive?.id ?? null,
      last_reaction: alderLast?.reaction ?? "",
    });
    for (const def of this.config.residents.residents ?? []) {
      const residentNeeds = state.needs[def.id] ?? def.needs ?? {};
      const active = this.repo.activeResidentWant(def.id);
      const last = this.repo.lastResidentWant(def.id);
      out.push({
        id: def.id,
        name: def.name,
        kind: def.kind,
        role: def.role,
        needs: residentNeeds,
        active_want_id: active?.id ?? null,
        last_reaction: last?.reaction ?? "",
      });
    }
    return out;
  }

  listWants(limit = 60): ResidentWantRecord[] {
    return this.repo.listResidentWants(limit);
  }

  /** Checks whether a plan's action still maps to a real town location (used by tests/diagnostics). */
  actionLocation(actionId: string): string | null {
    return locationOfAction(this.config.town, actionId);
  }

  /** True when the configured want uses a real action from the town layout. */
  hasRealAction(actionId: string): boolean {
    return Boolean(findActionDef(this.config.town, actionId));
  }

  /** The zone a configured want belongs to, resolved through the real town layout. */
  configuredWantZone(want: ResidentWantDef): string | null {
    return want.zone_id ?? this.zoneOfLocation(want.location_id);
  }

  /** Get one want from the repository (handy for routes/tests). */
  getWant(id: number): ResidentWantRecord | null {
    return this.repo.getResidentWant(id);
  }

  /** Mark a want expired when its plan could not run before the deadline. */
  expireWant(id: number, nowIso: string, reason = "expired"): ResidentWantRecord | null {
    return this.repo.updateResidentWant(id, {
      status: "expired",
      updated_at: nowIso,
      resolved_at: nowIso,
      reason,
      reaction: "That plan waited too long; I will let it go and choose again.",
    });
  }

  /** Map a helper need key strongly typed from an untrusted value. */
  static needKey(value: unknown): NeedKey | null {
    return asNeedKey(value);
  }
}
