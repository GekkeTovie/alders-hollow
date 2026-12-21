import type {
  FocusConfig,
  FocusDomainConfig,
  IdleMicroBehavior,
  Needs,
  PaceCategory,
  PaceProfileConfig,
  PacingConfig,
  TempoContext,
  TempoFocusContext,
  TempoMetrics,
  TempoPlan,
  TempoRuntimeState,
  TempoTraceLog,
} from "@alders-hollow/shared";
import { stableHash } from "./NeedsSystem";

const HOUR_MS = 3_600_000;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx]!;
}

/**
 * Temporegelaar: ondergrens per actie, pauze na elke actie, rustpauze na een
 * tempobudget en deterministische idlemicrogedragingen. Alle keuzes komen uit
 * pacing.json, zodat extensieseams nieuwe acties en gedragingen kunnen toevoegen
 * zonder de engine aan te raken.
 */
export class TempoController {
  private readonly config: PacingConfig;

  constructor(config: PacingConfig) {
    this.config = config;
  }

  profileName(): string {
    const wanted = this.config.active_profile;
    return this.config.profiles[wanted] ? wanted : Object.keys(this.config.profiles)[0] ?? "steady";
  }

  profile(name: string = this.profileName()): PaceProfileConfig {
    return this.config.profiles[name] ?? this.config.profiles[this.profileName()] ?? {
      label: "Steady",
      description: "",
      duration_scale: 1,
      min_duration_scale: 1,
      pause_scale: 1,
      rest_after_actions: 5,
      rest_pause_sec: 35,
      hourly_action_budget: 7,
      walk_speed_scale: 0.85,
      idle_micro_chance: 0.65,
      attention_focus: 0.6,
    };
  }

  categoryFor(action: string): PaceCategory {
    return this.config.action_categories[action] ?? "default";
  }

  categoryConfig(category: PaceCategory) {
    return this.config.categories[category] ?? this.config.categories.default;
  }

  initialState(profileName: string = this.profileName()): TempoRuntimeState {
    return {
      profile: profileName,
      actions_since_rest: 0,
      action_timestamps_ms: [],
      budget_spent_hour: 0,
      last_action_at_ms: null,
      last_category: null,
      last_micro_id: null,
      rest_count: 0,
      pause_count: 0,
      micro_count: 0,
      total_action_ms: 0,
      total_pause_ms: 0,
    };
  }

  planAction(action: string, baseDurationSec: number, options: { profile?: string; paced?: boolean } = {}): TempoPlan {
    const profileName = options.profile ?? this.profileName();
    const profile = this.profile(profileName);
    const category = this.categoryFor(action);
    const cat = this.categoryConfig(category);
    const base = Math.max(1, Number.isFinite(baseDurationSec) ? baseDurationSec : 1);
    const minDuration = Math.max(1, cat.min_duration_sec * profile.min_duration_scale);
    const scaled = base * profile.duration_scale;
    const duration = Math.max(minDuration, options.paced ? Math.min(scaled, 90) : scaled);
    const pauseAfter = Math.max(0, cat.pause_after_sec * profile.pause_scale);
    return {
      action,
      category,
      base_duration_sec: round2(base),
      duration_sec: round2(duration),
      min_duration_sec: round2(minDuration),
      pause_after_sec: round2(pauseAfter),
      budget_cost: cat.budget_cost,
      attention_weight: cat.attention_weight,
      profile: profileName,
    };
  }

  updateRuntime(state: TempoRuntimeState, plan: TempoPlan, nowMs: number): TempoRuntimeState {
    const cutoff = nowMs - HOUR_MS;
    const timestamps = [...state.action_timestamps_ms.filter((t) => t > cutoff), nowMs];
    const actionsSinceRest = plan.category === "rest" ? 0 : state.actions_since_rest + 1;
    return {
      ...state,
      profile: plan.profile,
      actions_since_rest: actionsSinceRest,
      action_timestamps_ms: timestamps,
      budget_spent_hour: round2(timestamps.reduce((sum, _t, i) => sum + (i === timestamps.length - 1 ? plan.budget_cost : 0.8), 0)),
      last_action_at_ms: nowMs,
      last_category: plan.category,
      total_action_ms: state.total_action_ms + Math.round(plan.duration_sec * 1000),
    };
  }

  actionsLastHour(state: TempoRuntimeState, nowMs: number): number {
    const cutoff = nowMs - HOUR_MS;
    return state.action_timestamps_ms.filter((t) => t > cutoff).length;
  }

  restDue(state: TempoRuntimeState, nowMs: number, profileName: string = this.profileName()): boolean {
    const profile = this.profile(profileName);
    return (
      state.actions_since_rest >= profile.rest_after_actions ||
      this.actionsLastHour(state, nowMs) >= profile.hourly_action_budget
    );
  }

  /**
   * Seconds to wait until enough actions have left the rolling hour window for
   * the next action to fit inside the hourly budget. Zero when there is room.
   * The wait is bounded by the hour window itself.
   */
  hourlyBudgetWaitSec(state: TempoRuntimeState, nowMs: number, profileName: string = this.profileName()): number {
    const profile = this.profile(profileName);
    const cutoff = nowMs - HOUR_MS;
    const timestamps = state.action_timestamps_ms.filter((t) => t > cutoff).sort((a, b) => a - b);
    const expiring = timestamps.length - profile.hourly_action_budget + 1;
    if (expiring <= 0 || timestamps.length === 0) return 0;
    const trigger = timestamps[Math.min(expiring, timestamps.length) - 1]!;
    const waitMs = Math.min(HOUR_MS, trigger + HOUR_MS - nowMs + 1000);
    return Math.max(0, Math.ceil(waitMs / 1000));
  }

  chooseIdleMicro(state: TempoRuntimeState, category: PaceCategory | null, seed: number, rest = false): IdleMicroBehavior {
    const pool = this.config.idle_micro.filter((micro) => {
      if (Boolean(micro.rest) !== rest) return false;
      if (rest) return true;
      if (!micro.after_categories || micro.after_categories.length === 0) return true;
      return category !== null && micro.after_categories.includes(category);
    });
    const candidates = pool.length > 0 ? pool : this.config.idle_micro.filter((m) => Boolean(m.rest) === rest);
    const usable = candidates.length > 0 ? candidates : this.config.idle_micro;
    const fresh = usable.filter((micro) => micro.id !== state.last_micro_id);
    const from = fresh.length > 0 ? fresh : usable;
    return from[stableHash([seed, category ?? "none", rest ? "rest" : "pause"]) % from.length]!;
  }

  /** Bepaal de pauze na een actie: gewone pauze of een echte rustpauze als het budget op is. */
  pauseFor(
    state: TempoRuntimeState,
    plan: TempoPlan,
    nowMs: number,
    seed: number,
  ): { micro: IdleMicroBehavior; durationSec: number; isRest: boolean; profile: PaceProfileConfig } {
    const profile = this.profile(plan.profile);
    const budgetWaitSec = this.hourlyBudgetWaitSec(state, nowMs, plan.profile);
    const isRest = this.restDue(state, nowMs, plan.profile) || budgetWaitSec > 0;
    const micro = this.chooseIdleMicro(state, plan.category, seed, isRest);
    const base = isRest ? profile.rest_pause_sec : plan.pause_after_sec;
    const durationSec = Math.max(micro.duration_sec, base, budgetWaitSec);
    return { micro, durationSec: round2(durationSec), isRest, profile };
  }

  dayShapeGuidance(hour: number): string {
    const h = ((Math.floor(hour) % 24) + 24) % 24;
    const block = this.config.day_shape.find((b) =>
      b.start_hour <= b.end_hour ? h >= b.start_hour && h < b.end_hour : h >= b.start_hour || h < b.end_hour,
    );
    return block ? `${block.label}: ${block.guidance}` : "";
  }

  getContext(
    state: TempoRuntimeState,
    nowMs: number,
    hour: number,
    focusSession: TempoFocusContext | null = null,
  ): TempoContext {
    const profile = this.profile(state.profile);
    const lastHour = this.actionsLastHour(state, nowMs);
    const restDue = focusSession ? false : this.restDue(state, nowMs, state.profile);
    const guidance = focusSession
      ? `Focus session (${focusSession.label}): keep working on "${focusSession.goal}" until the block ends; only urgent needs interrupt.`
      : restDue
        ? "Your tempo budget is spent: rest properly before you start something new."
        : this.dayShapeGuidance(hour);
    return {
      profile: state.profile,
      label: profile.label,
      actions_since_rest: state.actions_since_rest,
      rest_due: restDue,
      actions_last_hour: lastHour,
      hourly_action_budget: profile.hourly_action_budget,
      attention_focus: profile.attention_focus,
      guidance,
      focus_session: focusSession,
    };
  }

  attentionRules(): { id: string; guidance: string }[] {
    return this.config.attention_rules.map((rule) => ({ id: rule.id, guidance: rule.guidance }));
  }

  /** Focus-sessies (alchemy/muziek) met duur in echte minuten. */
  focusConfig(): FocusConfig {
    return (
      this.config.focus ?? {
        version: 1,
        default_minutes: 30,
        min_minutes: 10,
        max_minutes: 60,
        interrupt_needs: { food: 0.18, rest: 0.12 },
        interrupt_on_companion_flipped: true,
        domains: {},
      }
    );
  }

  focusDomain(id: string): FocusDomainConfig | null {
    return this.focusConfig().domains[id] ?? null;
  }

  /** Domein van een actie (of interieur-interactie) als die focusbaar is. */
  focusDomainFor(action: string): string | null {
    const config = this.focusConfig();
    for (const [id, domain] of Object.entries(config.domains)) {
      if (domain.actions.includes(action)) return id;
    }
    return null;
  }

  /** Klem de gevraagde duur in echte minuten binnen de configuratie. */
  resolveFocusMinutes(value: unknown): number {
    const config = this.focusConfig();
    const requested = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    const minutes = Number.isFinite(requested) ? requested : config.default_minutes;
    return Math.min(config.max_minutes, Math.max(config.min_minutes, Math.round(minutes)));
  }

  /**
   * Urgente behoefte die een focus-sessie mag onderbreken (honger/dorst, slaap,
   * gevaar). Geeft de reden-key en leesbare tekst terug, of null.
   */
  urgentFocusInterrupt(
    needs: Needs,
    options: { companionFlipped?: boolean } = {},
  ): { key: string; label: string } | null {
    const config = this.focusConfig();
    for (const [key, threshold] of Object.entries(config.interrupt_needs)) {
      if (typeof threshold !== "number" || !Number.isFinite(threshold)) continue;
      const value = needs[key as keyof Needs];
      if (typeof value === "number" && value < threshold) {
        return { key, label: config.interrupt_labels?.[key] ?? key };
      }
    }
    if (config.interrupt_on_companion_flipped && options.companionFlipped) {
      const key = "companion_flipped";
      return { key, label: config.interrupt_labels?.[key] ?? "danger" };
    }
    return null;
  }

  focusContext(
    session: { domain: string; goal: string; plannedMinutes: number; startedAtMs: number; endsAtMs: number; actionsCompleted: number } | null,
    nowMs: number,
  ): TempoFocusContext | null {
    if (!session) return null;
    const domain = this.focusDomain(session.domain);
    return {
      domain: session.domain,
      label: domain?.label ?? session.domain,
      goal: session.goal,
      planned_minutes: session.plannedMinutes,
      remaining_sec: Math.max(0, Math.round((session.endsAtMs - nowMs) / 1000)),
      actions_completed: session.actionsCompleted,
    };
  }

  /**
   * Meet tempo op echte tijdstempels. `logs` zijn actielogs uit de database;
   * `idle_micro`-regels tellen als pauze, `rest_at_roost` en rustmicro's als rust.
   */
  summarizeTempoTrace(logs: TempoTraceLog[]): TempoMetrics {
    const sorted = [...logs]
      .filter((log) => Number.isFinite(Date.parse(log.created_at)))
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    const gaps: number[] = [];
    let pauseCount = 0;
    let restCount = 0;
    let microCount = 0;
    let attentionActions = 0;
    let totalActionSec = 0;
    let totalPauseSec = 0;
    let workActions = 0;
    let firstMs: number | null = null;
    let lastMs: number | null = null;

    for (let i = 0; i < sorted.length; i += 1) {
      const log = sorted[i]!;
      const ms = Date.parse(log.created_at);
      if (firstMs === null) firstMs = ms;
      lastMs = ms;
      let payload: Record<string, unknown> = {};
      try {
        payload = log.payload_json ? (JSON.parse(log.payload_json) as Record<string, unknown>) : {};
      } catch {
        payload = {};
      }
      if (log.action_type === "idle_micro") {
        pauseCount += 1;
        microCount += 1;
        const dur = Number(payload.duration_sec ?? 0);
        if (Number.isFinite(dur)) totalPauseSec += dur;
        if (payload.rest === true) restCount += 1;
        continue;
      }
      workActions += 1;
      const category = this.categoryFor(log.action_type);
      const weight = this.categoryConfig(category).attention_weight;
      if (weight >= 0.7) attentionActions += 1;
      if (category === "rest") restCount += 1;
      const dur = Number(payload.duration_sec ?? 0);
      if (Number.isFinite(dur) && dur > 0) totalActionSec += dur;
      if (i > 0) {
        const prev = Date.parse(sorted[i - 1]!.created_at);
        if (Number.isFinite(prev) && ms >= prev) gaps.push((ms - prev) / 1000);
      }
    }
    const spanHours = firstMs !== null && lastMs !== null && lastMs > firstMs ? (lastMs - firstMs) / HOUR_MS : 0;
    const actionsPerHour = spanHours > 0 ? workActions / spanHours : 0;
    const restShare = workActions > 0 ? Math.min(1, restCount / workActions) : 0;
    const attentionShare = workActions > 0 ? attentionActions / workActions : 0;
    const pauseRatio = workActions > 0 ? Math.min(1, pauseCount / workActions) : 0;
    const paceScore = 1 - Math.min(1, actionsPerHour / 60);
    const tempoScore = round2(restShare * 0.3 + attentionShare * 0.3 + pauseRatio * 0.2 + paceScore * 0.2);
    return {
      actions: workActions,
      actions_per_hour: round2(actionsPerHour),
      median_gap_sec: round2(median(gaps)),
      p10_gap_sec: round2(percentile(gaps, 0.1)),
      pause_count: pauseCount,
      rest_count: restCount,
      micro_count: microCount,
      rest_share: round2(restShare),
      attention_share: round2(attentionShare),
      total_action_sec: Math.round(totalActionSec),
      total_pause_sec: Math.round(totalPauseSec),
      tempo_score: tempoScore,
    };
  }
}
