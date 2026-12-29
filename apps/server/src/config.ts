import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import type { CharacterCore, HelpActionsConfig, NeedKey, NeedsConfig, PacingConfig, ProfessionsConfig, RunesConfig, SmithRecipeDef, TownLayout, WorldSpaceConfig } from "@alders-hollow/shared";
import type { CraftingLimits, InterestLibraryEntry, LlmTier } from "./contracts";
import type { WeatherConfig } from "./sim/WeatherSystem";

export interface BankConfig {
  version: number;
  name: string;
  tagline: string;
  default_goal: {
    id: string;
    title: string;
    why: string;
    target_embers: number;
  };
  default_deposit: number;
  max_recent_ledger: number;
  location: TownLayout["locations"][number];
  waypoint: NonNullable<TownLayout["waypoints"]>[number];
  waypoint_links: string[];
  collision_building: Record<string, unknown>;
}

export interface WinkelConfig {
  name: string;
  tagline: string;
  currency: "ember";
  offered_kinds: string[];
  price: number;
  goal: {
    id: string;
    title: string;
    why: string;
    target_embers: number;
  };
  max_items: number;
  recent_sales: number;
}

export interface LlmEndpointConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  /** Alleen true als dit tier expliciet via env is ingesteld (niet alleen geerfd). */
  configured?: boolean;
}

export interface ResidentWantDef {
  id: string;
  need_key: NeedKey;
  title: string;
  location_id: string;
  action_id: string;
  zone_id: string | null;
  duration_sec: number;
  need_deltas: Partial<Record<NeedKey, number>>;
  speech: string;
}

export interface ResidentDef {
  id: string;
  name: string;
  kind: "companion" | "merchant";
  role: string;
  needs: Partial<Record<NeedKey, number>>;
  decay_per_minute: Partial<Record<NeedKey, number>>;
  cooldown_minutes: number;
  wants: ResidentWantDef[];
}

export interface ResidentsConfig {
  version: number;
  state_key?: string;
  alder: { cadence_minutes: number; max_open_wants: number; max_plan_steps: number };
  residents: ResidentDef[];
}

export interface AppConfig {
  rootDir: string;
  port: number;
  host: string;
  logLevel: string;
  webOrigin: string;
  dataDir: string;
  dbPath: string;
  tickMs: number;
  backupDir: string;
  backupRetentionDays: number;
  llm: {
    enabled: boolean;
    small: LlmEndpointConfig;
    big: LlmEndpointConfig;
    creative: LlmEndpointConfig;
    jsonMode: boolean;
    /** Optionele OpenAI-compatibele reasoning_effort (bijv. "none" voor Strata/Inkling). Leeg = niet meesturen. */
    reasoningEffort: string;
    maxTokens: number;
    temperature: number;
    minDecisionIntervalMs: number;
    failureThreshold: number;
    circuitCooldownMs: number;
  };
  character: CharacterCore;
  /** Data-driven limits on how many items Alder may create per day and hold in stock. */
  craftingLimits: CraftingLimits;
  /** Compact discoverable interest library; summaries are prompt-cheap, details load on lookup. */
  interestLibrary: InterestLibraryEntry[];
  /** General profession/mastery model (Fase 2): one config for every activity. */
  professions: ProfessionsConfig;
  /** Fase 3 smithing recipes (crafting.json). */
  crafting: { version: number; recipes: SmithRecipeDef[] };
  /** Fase 4 rune recipes (runes.json). */
  runes: RunesConfig;
  town: TownLayout;
  /** Resident wants and deterministic plans for Alder, Tik and Echo (residents.json). */
  residents: ResidentsConfig;
  /** Display-station capacities and world grid expansion (world-space.json). */
  worldSpace: WorldSpaceConfig;
  needs: NeedsConfig;
  help: HelpActionsConfig;
  /** Local deterministic weather cycle (data-driven in weather.json). */
  weather: WeatherConfig;
  /** Tempo- en aandachtssysteem (data-driven in pacing.json). */
  pacing: PacingConfig;
  /** Alder's Winkel en spaardoel van zijn beurs (winkel.json). */
  winkel: WinkelConfig;
  /** The Ember Bank: savings goal and overlay building (bank.json). */
  bank: BankConfig;
  /** Pad naar maker-requests.json (standaard apps/server/config/maker-requests.json). */
  makerRequestsPath: string;
  /** Bearer-token voor de TRELLIS pull-worker endpoints (v2.1). Leeg = uitgeschakeld. */
  trellisWorkerToken: string;
  /** Map waar de home-GPU worker .glb/.webp bestanden uploadt (standaard apps/web/public). */
  publicWebDir: string;
}

/** Zoek de monorepo-root vanaf de huidige werkmap of een expliciete startmap. */
export function findProjectRoot(startDir: string = process.cwd()): string {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (fs.existsSync(path.join(startDir, "apps", "server", "config", "town-layout.json"))) {
    return path.resolve(startDir);
  }
  return path.resolve(startDir);
}

/** Laad .env uit de root (en apps/server/.env als die bestaat), zonder bestaande env te overschrijven. */
export function loadEnv(rootDir: string, env: NodeJS.ProcessEnv = process.env): void {
  const target = env as unknown as Record<string, string>;
  dotenv.config({ path: path.join(rootDir, ".env"), override: false, processEnv: target });
  const serverEnv = path.join(rootDir, "apps", "server", ".env");
  if (fs.existsSync(serverEnv)) {
    dotenv.config({ path: serverEnv, override: false, processEnv: target });
  }
}

function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === "") return fallback;
  return !["0", "false", "no", "off"].includes(value.trim().toLowerCase());
}

function resolveFrom(rootDir: string, value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(rootDir, value);
}

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [];
}

/** Load the interest library from config (fallback: next to this source file, for tests rooted elsewhere). */
function readInterestLibraryFile(rootDir: string, fileName: string): InterestLibraryEntry[] {
  const candidates = [
    path.join(rootDir, "apps", "server", "config", fileName),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "config", fileName),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "config", fileName),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(candidate, "utf8")) as { entries?: unknown };
      if (!Array.isArray(raw.entries)) continue;
      const seen = new Set<string>();
      const entries: InterestLibraryEntry[] = [];
      for (const item of raw.entries) {
        if (!item || typeof item !== "object") continue;
        const row = item as Record<string, unknown>;
        const id = typeof row.id === "string" ? row.id.trim().toLowerCase() : "";
        const topic = typeof row.topic === "string" ? row.topic.trim() : "";
        const summary = typeof row.summary === "string" ? row.summary.trim() : "";
        const detail = typeof row.detail === "string" ? row.detail.trim() : "";
        if (!id || !topic || !summary || !detail || seen.has(id)) continue;
        seen.add(id);
        entries.push({
          id,
          topic,
          summary,
          detail,
          locations: asStringArray(row.locations),
          actions: asStringArray(row.actions),
          tags: asStringArray(row.tags),
          spark: typeof row.spark === "string" ? row.spark.trim() : "",
          ...(row.facts !== undefined ? { facts: asStringArray(row.facts) } : {}),
        });
      }
      if (entries.length > 0) return entries;
    } catch {
      // try the next candidate; a broken library must never block startup
    }
  }
  return [];
}

/** Hollow interest library plus the small base library of real-world topics Alder does not know yet. */
export function loadInterestLibrary(rootDir: string): InterestLibraryEntry[] {
  const merged: InterestLibraryEntry[] = [];
  const seen = new Set<string>();
  for (const fileName of ["interest-library.json", "base-library.json"]) {
    for (const entry of readInterestLibraryFile(rootDir, fileName)) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      merged.push(entry);
    }
  }
  return merged;
}

/**
 * Laad de leidende JSON-configs en alle env-instellingen.
 * `env` kan in tests worden overschreven zonder het echte proces-env te wijzigen.
 */
export function loadConfig(options: { env?: NodeJS.ProcessEnv; rootDir?: string; doNotLoadEnvFile?: boolean } = {}): AppConfig {
  const rootDir = options.rootDir ?? findProjectRoot();
  const env: NodeJS.ProcessEnv = { ...process.env, ...(options.env ?? {}) };
  if (!options.doNotLoadEnvFile) loadEnv(rootDir, env);

  const configDir = path.join(rootDir, "apps", "server", "config");
  const rawCharacter = readJson<CharacterCore & { crafting_limits?: Partial<CraftingLimits> }>(
    path.join(configDir, "character-core.json"),
  );
  const bankAssignments: { bank?: BankConfig } = {};
  const character: CharacterCore = rawCharacter;
  // Daglengte en bestaande v2.1-schalen moeten geldig en positief zijn.
  const rhythm = character.rhythm;
  if (rhythm) {
    const dayLength = Number(rhythm.day_length_sec);
    rhythm.day_length_sec = Number.isFinite(dayLength) && dayLength > 0 ? dayLength : 86400;
    const activeScale = Number(rhythm.active_time_scale);
    rhythm.active_time_scale = Number.isFinite(activeScale) && activeScale > 0 ? activeScale : 1;
    const sleepScale = Number(rhythm.sleep_time_scale);
    rhythm.sleep_time_scale = Number.isFinite(sleepScale) && sleepScale > 0 ? sleepScale : 1;
  }
  const rawLimits = rawCharacter.crafting_limits ?? {};
  const positiveInt = (value: unknown, fallback: number): number => {
    const n = typeof value === "number" ? Math.floor(value) : Number(value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const craftingLimits: CraftingLimits = {
    max_new_items_per_day: positiveInt(rawLimits.max_new_items_per_day, 6),
    max_brewed_per_day: positiveInt(rawLimits.max_brewed_per_day, 3),
    max_crafted_per_day: positiveInt(rawLimits.max_crafted_per_day, 4),
    max_total_items: positiveInt(rawLimits.max_total_items, 120),
    messages: {
      daily_new: "I have made enough new things today; the rest can wait for tomorrow.",
      daily_brew: "I have brewed enough new potions today; the kettle can rest until tomorrow.",
      daily_craft: "I have crafted enough new things today; the workbench can rest until tomorrow.",
      stock_full: "My satchel and shelves are full; I will not make another thing for now.",
      stock_full_gather: "My satchel and shelves are full; I cannot carry another thing tonight.",
      ...(rawLimits.messages && typeof rawLimits.messages === "object" ? rawLimits.messages : {}),
    },
  };
  const interestLibrary = loadInterestLibrary(rootDir);
  const town = readJson<TownLayout>(path.join(configDir, "town-layout.json"));
  const residentsPath = path.join(configDir, "residents.json");
  const residents = fs.existsSync(residentsPath)
    ? readJson<ResidentsConfig>(residentsPath)
    : { version: 1, alder: { cadence_minutes: 25, max_open_wants: 1, max_plan_steps: 2 }, residents: [] };
  const professionsPath = path.join(configDir, "professions.json");
  const professions: ProfessionsConfig = fs.existsSync(professionsPath)
    ? readJson<ProfessionsConfig>(professionsPath)
    : { version: 1, professions: [] };
  const craftingPath = path.join(configDir, "crafting.json");
  const crafting: { version: number; recipes: SmithRecipeDef[] } = fs.existsSync(craftingPath)
    ? readJson<{ version: number; recipes: SmithRecipeDef[] }>(craftingPath)
    : { version: 1, recipes: [] };
  const runesPath = path.join(configDir, "runes.json");
  const runes: RunesConfig = fs.existsSync(runesPath) ? readJson<RunesConfig>(runesPath) : { version: 1, recipes: [] };
  const worldSpace = readJson<WorldSpaceConfig>(path.join(configDir, "world-space.json"));
  const needs = readJson<NeedsConfig>(path.join(configDir, "needs.json"));
  const help = readJson<HelpActionsConfig>(path.join(configDir, "help-actions.json"));
  const weather = readJson<WeatherConfig>(path.join(configDir, "weather.json"));
  const pacing = readJson<PacingConfig>(path.join(configDir, "pacing.json"));
  const bankPath = path.join(configDir, "bank.json");
  if (fs.existsSync(bankPath)) {
    const overlay = readJson<BankConfig>(bankPath);
    const bankConfig: BankConfig = {
      version: positiveInt(overlay.version, 1),
      name: typeof overlay.name === "string" && overlay.name.trim() ? overlay.name.trim() : "The Ember Bank",
      tagline: typeof overlay.tagline === "string" ? overlay.tagline.trim() : "",
      default_goal: {
        id: typeof overlay.default_goal?.id === "string" ? overlay.default_goal.id : "brass_spyglass",
        title: typeof overlay.default_goal?.title === "string" ? overlay.default_goal.title : "A brass spyglass for The Roost",
        why: typeof overlay.default_goal?.why === "string" ? overlay.default_goal.why : "",
        target_embers: positiveInt(overlay.default_goal?.target_embers, 500),
      },
      default_deposit: positiveInt(overlay.default_deposit, 25),
      max_recent_ledger: positiveInt(overlay.max_recent_ledger, 20),
      location: overlay.location,
      waypoint: overlay.waypoint,
      waypoint_links: asStringArray(overlay.waypoint_links),
      collision_building: overlay.collision_building ?? {},
    };
    if (bankConfig.location && !town.locations.some((loc) => loc.id === bankConfig.location.id)) {
      town.locations.push(bankConfig.location);
    }
    const waypoints = town.waypoints ?? (town.waypoints = []);
    if (
      bankConfig.waypoint &&
      bankConfig.location &&
      bankConfig.waypoint.id !== bankConfig.location.id &&
      !waypoints.some((wp) => wp.id === bankConfig.waypoint.id)
    ) {
      waypoints.push(bankConfig.waypoint);
    }
    if (bankConfig.waypoint && bankConfig.waypoint_links.length > 0) {
      const graph = town.waypoint_graph ?? (town.waypoint_graph = {});
      const bankId = bankConfig.waypoint.id;
      graph[bankId] = [...new Set([...(graph[bankId] ?? []), ...bankConfig.waypoint_links])];
      for (const link of bankConfig.waypoint_links) {
        if (!graph[link]) graph[link] = [];
        if (!graph[link]!.includes(bankId)) graph[link]!.push(bankId);
      }
    }
    Object.assign(bankAssignments, { bank: bankConfig });
  } else {
    Object.assign(bankAssignments, {
      bank: {
        version: 1,
        name: "The Ember Bank",
        tagline: "",
        default_goal: { id: "brass_spyglass", title: "A brass spyglass for The Roost", why: "", target_embers: 500 },
        default_deposit: 25,
        max_recent_ledger: 20,
        location: { id: "bank", name_nl: "The Ember Bank", description_nl: "", position: { x: 18, y: 0, z: -43 }, prop_style: "stone_bank_with_brass_vault_door", waypoints: ["bank"], lanterns: [], actions: [], zone: "hearth_ring" },
        waypoint: { id: "bank", name_nl: "The Ember Bank", position: { x: 18, y: 0, z: -37.5 }, kind: "building", lantern: true, zone: "hearth_ring" },
        waypoint_links: [],
        collision_building: {},
      },
    });
  }
  const winkelPath = path.join(configDir, "winkel.json");
  const rawWinkel = fs.existsSync(winkelPath)
    ? readJson<Partial<WinkelConfig>>(winkelPath)
    : ({} as Partial<WinkelConfig>);
  const rawGoal = rawWinkel.goal ?? ({} as Partial<WinkelConfig["goal"]>);
  const winkel: WinkelConfig = {
    name: typeof rawWinkel.name === "string" && rawWinkel.name.trim() ? rawWinkel.name.trim() : "Alder's Winkel",
    tagline: typeof rawWinkel.tagline === "string" ? rawWinkel.tagline.trim() : "",
    currency: "ember",
    offered_kinds: asStringArray(rawWinkel.offered_kinds).length > 0 ? asStringArray(rawWinkel.offered_kinds) : ["drawing"],
    price: positiveInt(rawWinkel.price, 12),
    goal: {
      id: typeof rawGoal.id === "string" && rawGoal.id.trim() ? rawGoal.id.trim() : "brass_spyglass",
      title: typeof rawGoal.title === "string" && rawGoal.title.trim() ? rawGoal.title.trim() : "A brass spyglass for The Roost",
      why: typeof rawGoal.why === "string" ? rawGoal.why.trim() : "",
      target_embers: positiveInt(rawGoal.target_embers, 500),
    },
    max_items: positiveInt(rawWinkel.max_items, 48),
    recent_sales: positiveInt(rawWinkel.recent_sales, 8),
  };
  const makerRequestsPath = resolveFrom(rootDir, env.MAKER_REQUESTS_PATH || path.join(configDir, "maker-requests.json"));
  const publicWebDir = resolveFrom(rootDir, env.PUBLIC_WEB_DIR || path.join("apps", "web", "public"));
  const trellisWorkerToken = (env.TRELLIS_WORKER_TOKEN || "").trim();

  const dataDir = resolveFrom(rootDir, env.DATA_DIR || "./data");
  const dbPath = resolveFrom(rootDir, env.DB_PATH || path.join(dataDir, "alders-hollow.db"));
  const backupDir = resolveFrom(rootDir, env.BACKUP_DIR || "./backups");

  const smallBase = (env.LLM_SMALL_BASE_URL || "http://aipi:11434/v1").replace(/\/+$/, "");
  const smallModel = env.LLM_SMALL_MODEL || "qwen2.5:7b-instruct";
  const bigBaseRaw = (env.LLM_BIG_BASE_URL || "").trim();
  const bigModelRaw = (env.LLM_BIG_MODEL || "").trim();
  const bigBase = (bigBaseRaw || smallBase).replace(/\/+$/, "");
  const bigModel = bigModelRaw || smallModel;
  const smallKey = env.LLM_SMALL_API_KEY || "";
  const bigKey = env.LLM_BIG_API_KEY || smallKey;

  // Creative tier: expliciet via LLM_CREATIVE_* of anders erven van big (en die van small).
  // Een expliciet andere creative-host erft nooit de API-sleutel van de Pi/big-host.
  const creativeBaseRaw = (env.LLM_CREATIVE_BASE_URL || "").trim();
  const creativeModelRaw = (env.LLM_CREATIVE_MODEL || "").trim();
  const creativeConfigured = Boolean(creativeBaseRaw || creativeModelRaw);
  const creativeBase = (creativeBaseRaw || bigBase).replace(/\/+$/, "");
  const creativeModel = creativeModelRaw || bigModel;
  const creativeKey = env.LLM_CREATIVE_API_KEY
    ? env.LLM_CREATIVE_API_KEY
    : creativeBaseRaw
      ? creativeBase === bigBase
        ? bigKey
        : creativeBase === smallBase
          ? smallKey
          : ""
      : bigKey;
  const bigTimeout = num(env.LLM_BIG_TIMEOUT_MS, 90000);
  const creativeTimeout = num(
    env.LLM_CREATIVE_TIMEOUT_MS,
    creativeConfigured ? 45000 : bigTimeout,
  );

  return {
    rootDir,
    port: num(env.PORT, 8787),
    host: env.HOST || "127.0.0.1",
    logLevel: env.LOG_LEVEL || "info",
    webOrigin: env.WEB_ORIGIN || "http://localhost:3000",
    dataDir,
    dbPath,
    tickMs: Math.max(100, num(env.TICK_MS, 1000)),
    backupDir,
    backupRetentionDays: num(env.BACKUP_RETENTION_DAYS, 14),
    llm: {
      enabled: bool(env.LLM_ENABLED, true),
      small: {
        baseUrl: smallBase,
        model: smallModel,
        apiKey: smallKey,
        timeoutMs: num(env.LLM_SMALL_TIMEOUT_MS, 35000),
        configured: true,
      },
      big: {
        baseUrl: bigBase,
        model: bigModel,
        apiKey: bigKey,
        timeoutMs: bigTimeout,
        configured: Boolean(bigBaseRaw || bigModelRaw),
      },
      creative: {
        baseUrl: creativeBase,
        model: creativeModel,
        apiKey: creativeKey,
        timeoutMs: creativeTimeout,
        configured: creativeConfigured,
      },
      jsonMode: bool(env.LLM_JSON_MODE, true),
      reasoningEffort: (env.LLM_REASONING_EFFORT || "").trim(),
      maxTokens: num(env.LLM_MAX_TOKENS, 300),
      temperature: num(env.LLM_TEMPERATURE, 0.7),
      minDecisionIntervalMs: num(env.MIN_DECISION_INTERVAL_MS, 35000),
      failureThreshold: Math.max(1, num(env.LLM_FAILURE_THRESHOLD, 3)),
      circuitCooldownMs: num(env.LLM_CIRCUIT_COOLDOWN_MS, 300000),
    },
    character,
    craftingLimits,
    interestLibrary,
    town,
    residents,
    professions,
    crafting,
    runes,
    worldSpace,
    needs,
    help,
    weather,
    pacing,
    winkel,
    bank: bankAssignments.bank as BankConfig,
    makerRequestsPath,
    trellisWorkerToken,
    publicWebDir,
  };
}

/** Veilige host-weergave van een endpoint (zonder sleutels of query). */
export function endpointHost(baseUrl: string): string {
  try {
    const u = new URL(baseUrl);
    return u.host;
  } catch {
    return "ongeldig-endpoint";
  }
}

function tierKey(config: AppConfig, tier: LlmTier): string {
  const endpoint = tier === "creative" ? config.llm.creative : tier === "big" ? config.llm.big : config.llm.small;
  return `${endpoint.baseUrl.replace(/\/+$/, "")}|${endpoint.model}`;
}

/**
 * Fallback-keten voor een tier, oplopend in kosten:
 * - small/big houden hun bestaande gedrag (geen stille extra poging);
 * - creative probeert na een fout eenmaal de eerstvolgende écht andere laag
 *   (big, dan small). Zo valt een dode desktop-GPU of externe API netjes terug
 *   op de Pi zonder dezelfde endpoint twee keer te proberen.
 */
export function llmFallbackTiers(config: AppConfig, tier: LlmTier): LlmTier[] {
  if (tier !== "creative") return [];
  const seen = new Set<string>([tierKey(config, "creative")]);
  const candidates: LlmTier[] = [];
  // Alleen een expliciet ingestelde big-tier als aparte stap; anders is big een alias van small.
  if (config.llm.big.configured) candidates.push("big");
  candidates.push("small");
  const chain: LlmTier[] = [];
  for (const candidate of candidates) {
    const key = tierKey(config, candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    chain.push(candidate);
  }
  return chain;
}

