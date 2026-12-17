import { randomUUID } from "node:crypto";
import {
  HELP_KINDS,
  validateHelpPayload,
  type HelpActionRecord,
  type HelpActionsResponse,
  type HelpEffectRecord,
  type HelpKind,
  type MissingNeed,
  type VisitorTaskRecord,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { WorldStore } from "../contracts";

export type HelpCreateResult =
  | { ok: true; action: HelpActionRecord; created: boolean }
  | {
      ok: false;
      status: 400 | 409;
      code: string;
      message: string;
      retryAfterSeconds?: number;
    };

export type HelpAvailableResult = Omit<HelpActionsResponse, "v" | "at">;

export interface HelpStatusResult {
  help_action: HelpActionRecord;
  effects: HelpEffectRecord[];
  visitor_task: VisitorTaskRecord | null;
}

function parseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function parseIsoMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Hulpacties van bezoekers voor Alder: validatie, idempotentie, cooldowns,
 * wachtrij en het klaarzetten van offertes/taken/projecten. De motor voert de
 * wereldactie uit; deze service bewaakt alleen de afspraken eromheen.
 */
export class HelpService {
  private readonly config: AppConfig;
  private readonly store: WorldStore;
  private readonly nowMs: () => number;

  constructor(config: AppConfig, store: WorldStore, nowMs: () => number = () => Date.now()) {
    this.config = config;
    this.store = store;
    this.nowMs = nowMs;
  }

  createAction(
    input: {
      kind: HelpKind;
      payload: Record<string, unknown>;
      idempotency_key: string;
      visitor_id?: string;
    },
    ctx: { alderLocation: string; sleeping: boolean; tick: number },
  ): HelpCreateResult {
    // Idempotente replay: dezelfde sleutel geeft altijd dezelfde actie terug.
    const existing = this.store.getHelpActionByIdempotencyKey(input.idempotency_key);
    if (existing) return { ok: true, action: existing, created: false };

    const validation = validateHelpPayload(input.kind, input.payload ?? {}, this.config.help);
    if (!validation.ok) {
      return { ok: false, status: 400, code: "VALIDATION_ERROR", message: validation.message };
    }

    const now = this.nowMs();
    const cfg = this.config.help.actions[input.kind];
    if (!cfg) {
      return { ok: false, status: 400, code: "VALIDATION_ERROR", message: "Onbekende hulpsoort." };
    }

    // Cooldown per hulpsoort (globaal, niet per bezoeker).
    const recent = this.store.listHelpActions({ kind: input.kind, limit: 20 });
    let latestCreated = -Infinity;
    for (const action of recent) {
      if (action.status === "cancelled" || action.status === "expired") continue;
      const ms = parseIsoMs(action.created_at);
      if (ms !== null && ms > latestCreated) latestCreated = ms;
    }
    if (Number.isFinite(latestCreated)) {
      const remainingMs = latestCreated + Math.max(0, cfg.cooldown_sec) * 1000 - now;
      if (remainingMs > 0) {
        const retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
        return {
          ok: false,
          status: 409,
          code: "HELP_COOLDOWN",
          message: `Nog ${retryAfterSeconds} s voor je weer iets voor Alder kunt doen.`,
          retryAfterSeconds,
        };
      }
    }

    // Wachtrijlimiet: actieve + wachtende hulpacties.
    const activeAndQueued = this.store.countHelpActions(["queued", "active"]);
    if (activeAndQueued >= this.config.help.queue_limit) {
      return {
        ok: false,
        status: 409,
        code: "HELP_QUEUE_FULL",
        message: "De hulpwachtrij is vol. Wacht tot Alder een hulpactie heeft afgerond.",
      };
    }

    const visitorId = input.visitor_id?.trim() || "merlijn";
    const payload: Record<string, unknown> = { ...validation.value };
    let targetLocation = cfg.target_location;

    if (cfg.target_location === "$alder") {
      targetLocation = ctx.alderLocation;
    } else if (cfg.target_location === "$task") {
      const taskId = typeof payload.task_id === "string" ? payload.task_id : "";
      const task = this.config.help.tasks.find((t) => t.id === taskId);
      targetLocation = task?.location ?? ctx.alderLocation;
    }

    const createdAt = new Date(now).toISOString();

    if (input.kind === "message") {
      const message = typeof payload.message === "string" ? payload.message : "";
      const visitorName =
        typeof payload.visitor_name === "string" && payload.visitor_name.trim()
          ? payload.visitor_name.trim()
          : "Merlijn";
      const offering = this.store.createOffering({
        visitor_name: visitorName,
        message,
        attachment_url: null,
      });
      payload.offering_id = offering.id;
    } else if (input.kind === "task") {
      const taskId = typeof payload.task_id === "string" ? payload.task_id : "";
      const task = this.config.help.tasks.find((t) => t.id === taskId);
      if (!task) {
        return { ok: false, status: 400, code: "VALIDATION_ERROR", message: "Kies een geldige taak uit de lijst." };
      }
      targetLocation = task.location;
      const visitorTask = this.store.createVisitorTask({
        visitor_id: visitorId,
        kind: "task",
        title: task.label_nl,
        status: "queued",
        progress: 0,
        payload_json: JSON.stringify({ task_id: task.id, location: task.location }),
        created_at: createdAt,
      });
      payload.task_id = task.id;
      payload.visitor_task_id = visitorTask.id;
    } else if (input.kind === "project") {
      const projectId =
        typeof payload.project_id === "string" && payload.project_id.trim()
          ? payload.project_id.trim()
          : (this.config.help.projects[0]?.id ?? "atelier_project");
      const project = this.config.help.projects.find((p) => p.id === projectId);
      if (!project) {
        return { ok: false, status: 400, code: "VALIDATION_ERROR", message: "Kies een geldig project uit de lijst." };
      }
      targetLocation = project.location;
      const candidates = this.store.listVisitorTasks({ kind: "project", limit: 50 });
      const existingProject = candidates.find((task) => {
        if (task.status !== "queued" && task.status !== "active") return false;
        const meta = parseJsonObject(task.payload_json);
        return meta.project_id === project.id;
      });
      const visitorTask =
        existingProject ??
        this.store.createVisitorTask({
          visitor_id: visitorId,
          kind: "project",
          title: project.label_nl,
          status: "queued",
          progress: 0,
          payload_json: JSON.stringify({ project_id: project.id }),
          created_at: createdAt,
        });
      payload.project_id = project.id;
      payload.visitor_task_id = visitorTask.id;
    }

    const id = `help_${randomUUID()}`;
    try {
      const action = this.store.insertHelpAction({
        id,
        visitor_id: visitorId,
        kind: input.kind,
        status: "queued",
        created_tick: ctx.tick,
        target_location: targetLocation,
        payload,
        idempotency_key: input.idempotency_key,
        created_at: createdAt,
      });
      return { ok: true, action, created: true };
    } catch (error) {
      // Race op de unieke idempotency_key: geef de bestaande actie terug.
      const raced = this.store.getHelpActionByIdempotencyKey(input.idempotency_key);
      if (raced) return { ok: true, action: raced, created: false };
      throw error;
    }
  }

  listAvailable(ctx: { sleeping: boolean; missing: MissingNeed[] }): HelpAvailableResult {
    const now = this.nowMs();
    const queueLimit = this.config.help.queue_limit;
    const active = this.store.countHelpActions(["active"]);
    const queued = this.store.countHelpActions(["queued"]);
    const queueFull = active + queued >= queueLimit;

    const actions = HELP_KINDS.map((kind) => {
      const cfg = this.config.help.actions[kind];
      const recent = this.store.listHelpActions({ kind, limit: 20 });
      let latestCreated = -Infinity;
      for (const action of recent) {
        if (action.status === "cancelled" || action.status === "expired") continue;
        const ms = parseIsoMs(action.created_at);
        if (ms !== null && ms > latestCreated) latestCreated = ms;
      }
      let cooldownRemaining = 0;
      if (Number.isFinite(latestCreated)) {
        cooldownRemaining = Math.max(
          0,
          Math.ceil((latestCreated + Math.max(0, cfg.cooldown_sec) * 1000 - now) / 1000),
        );
      }
      const available = cooldownRemaining === 0 && !queueFull;
      let reason: string | null = null;
      if (cooldownRemaining > 0) {
        reason = `Nog ${cooldownRemaining} s voor je weer ${cfg.label_nl.toLowerCase()} kunt.`;
      } else if (queueFull) {
        reason = "De hulpwachtrij is vol. Wacht tot Alder een hulpactie heeft afgerond.";
      }
      return {
        kind,
        action_id: cfg.action_id,
        label: cfg.label_nl,
        description: cfg.description_nl,
        effect_summary: cfg.effect_summary_nl,
        need_deltas: cfg.need_deltas,
        target_location: cfg.target_location,
        duration_sec: cfg.duration_sec,
        cooldown_sec: cfg.cooldown_sec,
        cooldown_remaining_sec: cooldownRemaining,
        available,
        reason,
        action_label: cfg.action_label_nl,
      };
    });

    const visitorTasks = this.store.listVisitorTasks({ kind: "project", limit: 50 });
    const projects = this.config.help.projects.map((project) => {
      let progress = 0;
      for (const task of visitorTasks) {
        const meta = parseJsonObject(task.payload_json);
        if (meta.project_id === project.id || task.title === project.label_nl) {
          progress = Math.max(progress, Math.min(1, Math.max(0, task.progress)));
        }
      }
      return {
        id: project.id,
        label: project.label_nl,
        location: project.location,
        progress,
        steps: project.steps,
      };
    });

    return {
      actions,
      tasks: this.config.help.tasks.map((task) => ({
        id: task.id,
        label: task.label_nl,
        location: task.location,
        note: task.note_nl,
      })),
      projects,
      recent: this.store.listHelpActions({ limit: 20 }),
      queue: { active, queued, limit: queueLimit },
      sleeping: ctx.sleeping,
      missing: ctx.missing,
    };
  }

  getStatus(id: string): HelpStatusResult | null {
    const action = this.store.getHelpAction(id);
    if (!action) return null;
    const effects = this.store.listHelpEffects(id);
    const taskId = action.payload.visitor_task_id;
    const visitorTask = typeof taskId === "number" ? this.store.getVisitorTask(taskId) : null;
    return { help_action: action, effects, visitor_task: visitorTask };
  }
}
