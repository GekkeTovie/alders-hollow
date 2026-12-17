import { z } from "zod";
import {
  HELP_KINDS,
  type HelpActionsConfig,
  type HelpKind,
} from "./types.js";

const nameRegex = /^[\p{L}\p{N} ._'’-]+$/u;

/**
 * Invoer voor POST /api/v1/help/actions.
 * De payload zelf wordt per soort gevalideerd door validateHelpPayload.
 */
export const HelpActionInputSchema = z
  .object({
    kind: z.enum(HELP_KINDS as [HelpKind, ...HelpKind[]]),
    payload: z.record(z.unknown()).optional().default({}),
    idempotency_key: z
      .string()
      .trim()
      .min(8)
      .max(100)
      .regex(/^[A-Za-z0-9_.:-]+$/, "gebruik alleen letters, cijfers en . _ : -"),
    visitor_id: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .regex(nameRegex, "gebruik alleen letters, cijfers en eenvoudige leestekens")
      .optional(),
  })
  .strict();

export type HelpActionInput = z.infer<typeof HelpActionInputSchema>;

export type HelpPayloadResult =
  | { ok: true; value: Record<string, unknown>; note: string }
  | { ok: false; message: string };

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function hasOnlyKeys(payload: Record<string, unknown>, allowed: string[]): string | null {
  for (const key of Object.keys(payload)) {
    if (!allowed.includes(key)) return `Onbekend veld in payload: ${key}`;
  }
  return null;
}

/** Valideert en normaliseert de payload per hulpsoort. */
export function validateHelpPayload(
  kind: HelpKind,
  payload: Record<string, unknown>,
  config: HelpActionsConfig,
): HelpPayloadResult {
  const maxMessage = config.max_message_length ?? 300;

  switch (kind) {
    case "food": {
      const extra = hasOnlyKeys(payload, ["note"]);
      if (extra) return { ok: false, message: extra };
      const note = cleanString(payload.note);
      if (note.length > 160) return { ok: false, message: "Houd de notitie onder 160 tekens." };
      return { ok: true, value: note ? { note } : {}, note: note || "iets te eten" };
    }
    case "gift": {
      const extra = hasOnlyKeys(payload, ["item_nl", "item_slug", "note"]);
      if (extra) return { ok: false, message: extra };
      const item = cleanString(payload.item_nl);
      const itemSlug = cleanString(payload.item_slug);
      if (!item && !itemSlug) {
        return { ok: false, message: "Geef een voorwerp van 1 tot 80 tekens of een item_slug mee." };
      }
      if (item.length > 80) return { ok: false, message: "Geef een voorwerp van 1 tot 80 tekens mee." };
      if (itemSlug && !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(itemSlug)) {
        return { ok: false, message: "Gebruik een geldige item_slug (kleine letters, cijfers, _ of -)." };
      }
      const note = cleanString(payload.note);
      if (note.length > 160) return { ok: false, message: "Houd de notitie onder 160 tekens." };
      const value: Record<string, string> = {};
      if (item) value.item_nl = item;
      if (itemSlug) value.item_slug = itemSlug;
      if (note) value.note = note;
      return { ok: true, value, note: item || itemSlug };
    }
    case "message": {
      const extra = hasOnlyKeys(payload, ["message", "visitor_name"]);
      if (extra) return { ok: false, message: extra };
      const message = cleanString(payload.message);
      if (message.length < 1 || message.length > maxMessage) {
        return { ok: false, message: `De boodschap moet 1 tot ${maxMessage} tekens zijn.` };
      }
      const visitorRaw = payload.visitor_name;
      let visitorName: string | undefined;
      if (visitorRaw !== undefined && visitorRaw !== null && visitorRaw !== "") {
        const name = cleanString(visitorRaw);
        if (!name || name.length > 40 || !nameRegex.test(name)) {
          return { ok: false, message: "Gebruik een korte naam met letters en cijfers." };
        }
        visitorName = name;
      }
      return {
        ok: true,
        value: visitorName ? { message, visitor_name: visitorName } : { message },
        note: message,
      };
    }
    case "task": {
      const extra = hasOnlyKeys(payload, ["task_id", "note"]);
      if (extra) return { ok: false, message: extra };
      const taskId = cleanString(payload.task_id);
      const task = config.tasks.find((t) => t.id === taskId);
      if (!task) return { ok: false, message: "Kies een geldige taak uit de lijst." };
      const note = cleanString(payload.note);
      if (note.length > 120) return { ok: false, message: "Houd de notitie onder 120 tekens." };
      return {
        ok: true,
        value: note ? { task_id: task.id, note } : { task_id: task.id },
        note: task.note_nl,
      };
    }
    case "company": {
      const extra = hasOnlyKeys(payload, ["note"]);
      if (extra) return { ok: false, message: extra };
      const note = cleanString(payload.note);
      if (note.length > 160) return { ok: false, message: "Houd de notitie onder 160 tekens." };
      return { ok: true, value: note ? { note } : {}, note: note || "even gezelschap" };
    }
    case "project": {
      const extra = hasOnlyKeys(payload, ["project_id", "note"]);
      if (extra) return { ok: false, message: extra };
      const projectId = cleanString(payload.project_id) || config.projects[0]?.id || "atelier_project";
      const project = config.projects.find((p) => p.id === projectId);
      if (!project) return { ok: false, message: "Kies een geldig project uit de lijst." };
      const note = cleanString(payload.note);
      if (note.length > 120) return { ok: false, message: "Houd de notitie onder 120 tekens." };
      return {
        ok: true,
        value: note ? { project_id: project.id, note } : { project_id: project.id },
        note: project.label_nl,
      };
    }
  }
}
