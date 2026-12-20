import {
  DrawingPlanSchema,
  drawingPalette,
  drawingStyleFor,
  type DrawingPlan,
} from "@alders-hollow/shared";
import type { AppConfig } from "../config";
import type { LlmClientPort } from "../contracts";
import { extractJsonObject } from "./validation";

const PLAN_SYSTEM_PROMPT = [
  "You are Alder, a nocturnal alchemy owl who draws on a drawing pad in Alder's Hollow.",
  "Plan one recognizable drawing that literally shows the given motif.",
  "If the motif mentions a door, draw a door. If it mentions a rune, carve that rune on the subject. If it mentions a bridge, pond, moon, owl, lantern or beetle, draw that subject. Never draw an unrelated object or a generic shelf of books.",
  "Reply with ONLY one compact JSON object, no markdown and no prose:",
  '{"bg":"night|dusk|day|lantern|copper|brass|parchment|ink|wood|stone|moss|lake","style":"short composition name","ops":[...]}',
  "Rules:",
  "- 5 to 9 ops, painted back to front, compact JSON with no spaces. Keep every shape inside x,y 4..96.",
  "- Coordinates are 0..100 (x right, y down) on a square canvas.",
  "- Every op: t=tool, k=shape kind, p=points, c=colour key, s=size 1..20, o=opacity 0.1..1, f=fill true/false.",
  "- t: pencil (sketch), ink (crisp outline), brush (thick paint/fill), charcoal (soft shading), marker (flat bold line), stipple (dotted texture), eraser (cuts back to background).",
  "- k: line p=[x1,y1,x2,y2] | path p=[x,y,x,y,...] 3-12 points | rect p=[x,y,w,h] | circle p=[cx,cy,r] | poly p=[x,y,...] 3-10 points | stamp p=[x,y,size] with sym=moon|star|owl|leaf|door|rune|lantern|wave|spiral|feather|mushroom|bridge|book|note (size 4..24) | text x,y,text (max 20 chars).",
  "- Use a stamp for a clear, single symbol (one moon, owl, leaf or lantern) and draw its details with ink, pencil or brush strokes around it.",
  "- c: night, dusk, day, lantern, copper, brass, parchment, ink, wood, stone, moss, lake.",
  "- Use brush with f=true for big filled areas; ink for clear outlines; pencil or charcoal for texture; eraser only for a gap or highlight.",
  "- Make the main subject large and central enough to read at a glance. Include a short label only if it helps.",
  "- Vary the composition from the style hint and recent motifs; keep the motif's subject exact.",
  'Example door op list: {"bg":"night","style":"frontal door","ops":[{"t":"brush","k":"rect","p":[24,14,52,72],"f":true,"c":"stone"},{"t":"brush","k":"rect","p":[27,18,46,64],"f":true,"c":"wood"},{"t":"ink","k":"rect","p":[27,18,46,64],"c":"copper","s":4},{"t":"ink","k":"line","p":[50,20,50,80],"c":"ink","s":4},{"t":"ink","k":"line","p":[46,36,56,44],"c":"lantern","s":6},{"t":"ink","k":"line","p":[56,36,46,44],"c":"lantern","s":6},{"t":"ink","k":"line","p":[50,32,50,52],"c":"lantern","s":6},{"t":"ink","k":"circle","p":[66,56,2],"c":"brass","s":3,"f":true},{"t":"charcoal","k":"rect","p":[0,86,100,14],"f":true,"c":"ink"}]}',
].join("\n");

export interface DrawingPlanRequest {
  motif: string;
  seed: number;
  variant?: number;
  recentMotifs?: string[];
  recentStyles?: string[];
  interest?: string | null;
  palette?: AppConfig["town"]["palette"];
}

export interface DrawingPlanResult {
  plan: DrawingPlan | null;
  outcome: "drawing_plan" | "drawing_plan_invalid" | "drawing_plan_failed";
  attempted: boolean;
  model_name: string;
  prompt_tokens: number;
  completion_tokens: number;
  latency_ms: number;
}

export interface DrawingPlannerPort {
  plan(request: DrawingPlanRequest): Promise<DrawingPlanResult>;
}

/**
 * Small-model drawing planner. Output is a very compact list of brush/shape ops;
 * everything is validated with DrawingPlanSchema and any failure returns a null plan
 * so the engine can fall back to the motif-aware procedural drawing.
 */
export class DrawingPlanner implements DrawingPlannerPort {
  private readonly config: AppConfig;
  private readonly llm: LlmClientPort;
  private readonly nowMs: () => number;

  constructor(options: { config: AppConfig; llm: LlmClientPort; nowMs?: () => number }) {
    this.config = options.config;
    this.llm = options.llm;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  private variantFor(request: DrawingPlanRequest): number {
    const base = request.variant ?? Math.abs(Math.floor(request.seed)) % 4;
    const recent = request.recentStyles ?? [];
    let variant = ((base % 4) + 4) % 4;
    for (let i = 0; i < 4 && recent.includes(drawingStyleFor(variant)); i += 1) {
      variant = (variant + 1) % 4;
    }
    return variant;
  }

  async plan(request: DrawingPlanRequest): Promise<DrawingPlanResult> {
    const started = this.nowMs();
    const status = this.llm.getStatus();
    const modelName = status.small_model || this.config.llm.small.model;
    const variant = this.variantFor(request);
    const styleHint = drawingStyleFor(variant);
    const palette = drawingPalette(request.palette ?? this.config.town.palette);
    const userPayload = {
      motif: request.motif,
      interest: request.interest ?? "drawing",
      style_hint: styleHint,
      recent_motifs: (request.recentMotifs ?? []).slice(0, 5),
      recent_styles: (request.recentStyles ?? []).slice(0, 3),
      canvas: "square 640x640; coordinates 0-100, x right, y down",
      palette_keys: Object.keys(palette),
    };
    try {
      const result = await this.llm.chat({
        tier: "small",
        messages: [
          { role: "system", content: PLAN_SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(userPayload) },
        ],
        maxTokens: 700,
        temperature: 0.55,
      });
      let plan: DrawingPlan | null = null;
      try {
        const raw = extractJsonObject(result.content);
        const parsed = DrawingPlanSchema.safeParse(raw);
        if (parsed.success) {
          plan = { ...parsed.data, style: parsed.data.style ?? styleHint };
        } else {
          console.warn(
            "[drawing] plan invalid:",
            parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
            "raw:",
            result.content.slice(0, 220).replace(/\s+/g, " "),
          );
        }
      } catch (error) {
        console.warn("[drawing] plan parse failed:", error instanceof Error ? error.message : String(error), "raw:", result.content.slice(0, 220).replace(/\s+/g, " "));
        plan = null;
      }
      return {
        plan,
        outcome: plan ? "drawing_plan" : "drawing_plan_invalid",
        attempted: true,
        model_name: result.model || modelName,
        prompt_tokens: result.promptTokens,
        completion_tokens: result.completionTokens,
        latency_ms: result.latencyMs,
      };
    } catch (error) {
      const latency = Math.max(0, Math.round(this.nowMs() - started));
      return {
        plan: null,
        outcome: "drawing_plan_failed",
        attempted: !(error instanceof Error && /disabled|circuit/i.test(error.message)),
        model_name: modelName,
        prompt_tokens: 0,
        completion_tokens: 0,
        latency_ms: latency,
      };
    }
  }
}
