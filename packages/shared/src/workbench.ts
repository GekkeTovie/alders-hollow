import { z } from "zod";
import { VisitorIdSchema } from "./api-schemas.js";
import type { ApiEnvelope } from "./types.js";

/** Fixed workbench location and limits. State lives on world_props_state. */
export const WORKBENCH_ID = "workbench:roost";
export const WORKBENCH_SEED_POSITION = { x: 7.2, z: -28.8 };
export const WORKBENCH_PROTOTYPE_HISTORY_MAX = 24;

export const WORKBENCH_PART_IDS = ["brass_cup", "paper_lantern", "spare_hat"] as const;

export const WorkbenchPartIdSchema = z.enum(WORKBENCH_PART_IDS);
export type WorkbenchPartId = z.infer<typeof WorkbenchPartIdSchema>;

export const WorkbenchPartSchema = z
  .object({
    id: WorkbenchPartIdSchema,
    prop_id: z.string().trim().min(3).max(80),
    label: z.string().trim().min(1).max(80),
  })
  .strict();
export type WorkbenchPart = z.infer<typeof WorkbenchPartSchema>;

/** Whitelist of parts that exist as movable props in world_props_state. Validated at load. */
export const WORKBENCH_PARTS: WorkbenchPart[] = z
  .array(WorkbenchPartSchema)
  .min(2)
  .max(8)
  .parse([
    { id: "brass_cup", prop_id: "item:brass_cup", label: "Small brass cup" },
    { id: "paper_lantern", prop_id: "item:paper_lantern", label: "Paper lantern" },
    { id: "spare_hat", prop_id: "hat:spare", label: "Spare brimmed hat" },
  ]);

export const WorkbenchRecipeSchema = z
  .object({
    id: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{2,40}$/, "use a lowercase recipe id"),
    parts: z.tuple([WorkbenchPartIdSchema, WorkbenchPartIdSchema]),
    output_id: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9_]{2,40}$/, "use a lowercase output id"),
    output_label: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(160),
  })
  .strict()
  .refine((recipe) => recipe.parts[0] !== recipe.parts[1], {
    message: "a recipe needs two different parts",
    path: ["parts"],
  });
export type WorkbenchRecipe = z.infer<typeof WorkbenchRecipeSchema>;

/** Whitelist of recipes. Validated at load, including unique ids and unique part pairs. */
export const WORKBENCH_RECIPES: WorkbenchRecipe[] = z
  .array(WorkbenchRecipeSchema)
  .min(1)
  .max(8)
  .superRefine((recipes, ctx) => {
    const ids = new Set<string>();
    const pairs = new Set<string>();
    recipes.forEach((recipe, index) => {
      if (ids.has(recipe.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "id"], message: "duplicate recipe id" });
      }
      ids.add(recipe.id);
      const key = recipePartsKey(recipe.parts);
      if (pairs.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "parts"], message: "duplicate recipe parts" });
      }
      pairs.add(key);
    });
  })
  .parse([
    {
      id: "lantern_cup",
      parts: ["brass_cup", "paper_lantern"],
      output_id: "lantern_cup",
      output_label: "Lantern cup",
      description: "A small brass cup with a warm paper lantern shade.",
    },
    {
      id: "lantern_hat",
      parts: ["paper_lantern", "spare_hat"],
      output_id: "lantern_hat",
      output_label: "Lantern hat",
      description: "A spare brimmed hat with a paper lantern on the brim.",
    },
  ]);

/** Strict combine input: two or three different parts from the whitelist. */
export const WorkbenchCombineInputSchema = z
  .object({
    visitor_id: VisitorIdSchema,
    parts: z
      .array(WorkbenchPartIdSchema)
      .min(2, "choose at least two parts")
      .max(3, "choose at most three parts")
      .superRefine((parts, ctx) => {
        if (new Set(parts).size !== parts.length) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "choose different parts" });
        }
      }),
  })
  .strict();
export type WorkbenchCombineInput = z.infer<typeof WorkbenchCombineInputSchema>;

export type WorkbenchPartState = "free" | "held" | "worn" | "missing";

export interface WorkbenchPartView extends WorkbenchPart {
  state: WorkbenchPartState;
  available: boolean;
  prop_label: string | null;
}

export type WorkbenchPrototypeOutcome = "success" | "failed";

export interface WorkbenchPrototype {
  id: string;
  outcome: WorkbenchPrototypeOutcome;
  recipe_id: string | null;
  output_id: string | null;
  output_label: string;
  parts: WorkbenchPart[];
  code: "OK" | "WORKBENCH_NO_RECIPE";
  message: string;
  created_at: string;
  created_by: string;
}

export interface WorkbenchView {
  prop_id: string;
  label: string;
  x: number;
  z: number;
  parts: WorkbenchPartView[];
  recipes: WorkbenchRecipe[];
  prototypes: WorkbenchPrototype[];
  success_count: number;
  failed_count: number;
  prototype_limit: number;
}

export interface WorkbenchResponse extends ApiEnvelope {
  workbench: WorkbenchView;
}

export interface WorkbenchCombineResponse extends ApiEnvelope {
  accepted: boolean;
  code: "OK" | "WORKBENCH_NO_RECIPE";
  prototype: WorkbenchPrototype;
  workbench: WorkbenchView;
}

export function recipePartsKey(parts: readonly WorkbenchPartId[]): string {
  return [...parts].sort().join("+");
}

export function findWorkbenchRecipe(parts: readonly WorkbenchPartId[]): WorkbenchRecipe | null {
  const key = recipePartsKey(parts);
  return WORKBENCH_RECIPES.find((recipe) => recipePartsKey(recipe.parts) === key) ?? null;
}

export function getWorkbenchPart(id: WorkbenchPartId): WorkbenchPart {
  const part = WORKBENCH_PARTS.find((entry) => entry.id === id);
  if (!part) throw new Error(`Unknown workbench part: ${id}`);
  return part;
}
