import { randomUUID } from "node:crypto";
import {
  WORKBENCH_ID,
  WORKBENCH_PARTS,
  WORKBENCH_PROTOTYPE_HISTORY_MAX,
  WORKBENCH_RECIPES,
  WORKBENCH_SEED_POSITION,
  findWorkbenchRecipe,
  getWorkbenchPart,
  type WorkbenchPart,
  type WorkbenchPartId,
  type WorkbenchPartView,
  type WorkbenchPrototype,
  type WorkbenchRecipe,
  type WorkbenchView,
  type WorldPropRecord,
} from "@alders-hollow/shared";
import type { WorkbenchStoredState, WorldPropsState } from "./WorldPropsState";

export type WorkbenchError =
  | "not_found"
  | "unavailable"
  | "locked_zone"
  | "part_unavailable";

export type WorkbenchViewResult =
  | { ok: true; prop: WorldPropRecord; workbench: WorkbenchView }
  | { ok: false; error: WorkbenchError; message: string };

export type WorkbenchCombineResult =
  | {
      ok: true;
      accepted: boolean;
      code: "OK" | "WORKBENCH_NO_RECIPE";
      prototype: WorkbenchPrototype;
      prop: WorldPropRecord;
      workbench: WorkbenchView;
    }
  | { ok: false; error: WorkbenchError; message: string };

function cleanPrototypes(raw: unknown): WorkbenchPrototype[] {
  if (!Array.isArray(raw)) return [];
  const partMap = new Map(WORKBENCH_PARTS.map((part) => [part.id, part]));
  const out: WorkbenchPrototype[] = [];
  for (const entry of raw.slice(-WORKBENCH_PROTOTYPE_HISTORY_MAX)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = String(item.id ?? "").trim().slice(0, 64);
    const outcome = item.outcome === "success" || item.outcome === "failed" ? item.outcome : null;
    const code = item.code === "WORKBENCH_NO_RECIPE" ? "WORKBENCH_NO_RECIPE" : item.code === "OK" ? "OK" : null;
    const outputLabel = String(item.output_label ?? "").trim().slice(0, 80);
    const message = String(item.message ?? "").trim().slice(0, 240);
    const createdAt = String(item.created_at ?? "").trim().slice(0, 40);
    const createdBy = String(item.created_by ?? "").trim().slice(0, 40) || "visitor";
    const parts: WorkbenchPart[] = [];
    for (const rawPart of Array.isArray(item.parts) ? item.parts.slice(0, 3) : []) {
      const partId = typeof rawPart === "string" ? rawPart : String((rawPart as { id?: unknown })?.id ?? "");
      const part = partMap.get(partId as WorkbenchPartId);
      if (part && !parts.some((existing) => existing.id === part.id)) parts.push({ ...part });
    }
    if (!id || !outcome || !code || !outputLabel || !message || !createdAt || parts.length < 2) continue;
    out.push({
      id,
      outcome,
      recipe_id: item.recipe_id === null || item.recipe_id === undefined ? null : String(item.recipe_id).trim().slice(0, 48) || null,
      output_id: item.output_id === null || item.output_id === undefined ? null : String(item.output_id).trim().slice(0, 48) || null,
      output_label: outputLabel,
      parts,
      code,
      message,
      created_at: createdAt,
      created_by: createdBy,
    });
  }
  return out;
}

function normalizeState(prop: WorldPropRecord): WorkbenchStoredState {
  const raw = prop.state ?? {};
  const x = Number(raw.x);
  const z = Number(raw.z);
  return {
    x: Number.isFinite(x) ? x : WORKBENCH_SEED_POSITION.x,
    z: Number.isFinite(z) ? z : WORKBENCH_SEED_POSITION.z,
    prototypes: cleanPrototypes(raw.prototypes),
  };
}

function partViews(props: WorldPropsState): WorkbenchPartView[] {
  return WORKBENCH_PARTS.map((part) => {
    const worldProp = props.get(part.prop_id);
    if (!worldProp) {
      return { ...part, state: "missing", available: false, prop_label: null };
    }
    const state = props.movableState(worldProp);
    const propState: WorkbenchPartView["state"] = !state
      ? "missing"
      : state.held_by
        ? "held"
        : state.worn_by
          ? "worn"
          : "free";
    return {
      ...part,
      state: propState,
      available: propState === "free",
      prop_label: worldProp.label || part.label,
    };
  });
}

/**
 * Workbench backed by world_props_state. Uses only whitelisted parts and recipes; every
 * attempt (success or failed combination) leaves a prototype record with the used parts.
 */
export class WorkbenchService {
  private readonly props: WorldPropsState;
  private readonly nowMs: () => number;

  constructor(props: WorldPropsState, opts: { nowMs?: () => number } = {}) {
    this.props = props;
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  private currentNow(): number {
    const now = this.nowMs();
    return Number.isFinite(now) ? now : Date.now();
  }

  private buildView(prop: WorldPropRecord): WorkbenchView {
    const state = normalizeState(prop);
    const prototypes = state.prototypes;
    return {
      prop_id: prop.id,
      label: prop.label || "Workbench",
      x: state.x,
      z: state.z,
      parts: partViews(this.props),
      recipes: WORKBENCH_RECIPES.map((recipe) => ({ ...recipe, parts: [...recipe.parts] as WorkbenchRecipe["parts"] })),
      prototypes,
      success_count: prototypes.filter((prototype) => prototype.outcome === "success").length,
      failed_count: prototypes.filter((prototype) => prototype.outcome === "failed").length,
      prototype_limit: WORKBENCH_PROTOTYPE_HISTORY_MAX,
    };
  }

  view(): WorkbenchViewResult {
    const prop = this.props.get(WORKBENCH_ID);
    if (!prop || prop.kind !== "workbench") {
      return { ok: false, error: "not_found", message: "The workbench is not available." };
    }
    return { ok: true, prop, workbench: this.buildView(prop) };
  }

  combine(visitorId: string, rawParts: WorkbenchPartId[]): WorkbenchCombineResult {
    const prop = this.props.get(WORKBENCH_ID);
    if (!prop || prop.kind !== "workbench") {
      return { ok: false, error: "not_found", message: "The workbench is not available." };
    }
    if (prop.locked) {
      return { ok: false, error: "locked_zone", message: "That place is still closed." };
    }
    const visitor = String(visitorId ?? "").trim().slice(0, 40);
    if (!visitor) return { ok: false, error: "part_unavailable", message: "A visitor name is required." };
    const parts = [...new Set(rawParts)].map((id) => getWorkbenchPart(id));
    if (parts.length < 2) {
      return { ok: false, error: "part_unavailable", message: "Choose two different parts from the workbench." };
    }
    const views = partViews(this.props);
    for (const part of parts) {
      const availability = views.find((entry) => entry.id === part.id);
      if (!availability?.available) {
        const reason =
          availability?.state === "held"
            ? "is being carried right now"
            : availability?.state === "worn"
              ? "is resting on Alder"
              : "is missing from the Hollow";
        return {
          ok: false,
          error: "part_unavailable",
          message: `${part.label} ${reason}. The workbench needs all parts free in the world.`,
        };
      }
    }
    const recipe = findWorkbenchRecipe(parts.map((part) => part.id));
    const createdAt = new Date(this.currentNow()).toISOString();
    const usedParts: WorkbenchPart[] = parts.map((part) => ({ ...part }));
    const partLabels = usedParts.map((part) => part.label).join(" + ");
    const prototype: WorkbenchPrototype = recipe
      ? {
          id: `prototype-${randomUUID().slice(0, 8)}`,
          outcome: "success",
          recipe_id: recipe.id,
          output_id: recipe.output_id,
          output_label: recipe.output_label,
          parts: usedParts,
          code: "OK",
          message: `Alder combined ${partLabels} into ${recipe.output_label}.`,
          created_at: createdAt,
          created_by: visitor,
        }
      : {
          id: `prototype-${randomUUID().slice(0, 8)}`,
          outcome: "failed",
          recipe_id: null,
          output_id: null,
          output_label: "Failed prototype",
          parts: usedParts,
          code: "WORKBENCH_NO_RECIPE",
          message: `No recipe matches ${partLabels}. The failed prototype stays on the workbench as evidence.`,
          created_at: createdAt,
          created_by: visitor,
        };
    const state = normalizeState(prop);
    const nextState: WorkbenchStoredState = {
      x: state.x,
      z: state.z,
      prototypes: [...state.prototypes, prototype].slice(-WORKBENCH_PROTOTYPE_HISTORY_MAX),
    };
    const saved = this.props.setWorkbenchState(prop.id, nextState, { actor: visitor, now: createdAt });
    if (!saved.ok) {
      if (saved.error === "locked_zone") return { ok: false, error: "locked_zone", message: saved.message };
      if (saved.error === "not_found") return { ok: false, error: "not_found", message: saved.message };
      return { ok: false, error: "unavailable", message: saved.message };
    }
    return {
      ok: true,
      accepted: prototype.outcome === "success",
      code: prototype.code,
      prototype,
      prop: saved.prop,
      workbench: this.buildView(saved.prop),
    };
  }
}
