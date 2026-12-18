import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import type { CharacterCore, HelpActionsConfig, NeedsConfig, TownLayout } from "@alders-hollow/shared";
import type { LlmTier } from "./contracts";
import type { WeatherConfig } from "./sim/WeatherSystem";

export interface LlmEndpointConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  timeoutMs: number;
  /** Alleen true als dit tier expliciet via env is ingesteld (niet alleen geerfd). */
  configured?: boolean;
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
  town: TownLayout;
  needs: NeedsConfig;
  help: HelpActionsConfig;
  /** Local deterministic weather cycle (data-driven in weather.json). */
  weather: WeatherConfig;
  /** Pad naar maker-requests.json (standaard apps/server/config/maker-requests.json). */
  makerRequestsPath: string;
  /** Bearer-token voor de TRELLIS pull-worker endpoints (v2.1). Leeg = uitgeschakeld. */
  trellisWorkerToken: string;
  /** Map waar de home-GPU worker .glb/.webp bestanden uploadt (standaard apps/web/public). */
  publicWebDir: string;
  /** Onzichtbare externe ambient pulse (Open-Meteo, v2.1). */
  ambientPulse: {
    enabled: boolean;
    url: string;
    intervalMs: number;
  };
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

/**
 * Laad de leidende JSON-configs en alle env-instellingen.
 * `env` kan in tests worden overschreven zonder het echte proces-env te wijzigen.
 */
export function loadConfig(options: { env?: NodeJS.ProcessEnv; rootDir?: string; doNotLoadEnvFile?: boolean } = {}): AppConfig {
  const rootDir = options.rootDir ?? findProjectRoot();
  const env: NodeJS.ProcessEnv = { ...process.env, ...(options.env ?? {}) };
  if (!options.doNotLoadEnvFile) loadEnv(rootDir, env);

  const configDir = path.join(rootDir, "apps", "server", "config");
  const character = readJson<CharacterCore>(path.join(configDir, "character-core.json"));
  const town = readJson<TownLayout>(path.join(configDir, "town-layout.json"));
  const needs = readJson<NeedsConfig>(path.join(configDir, "needs.json"));
  const help = readJson<HelpActionsConfig>(path.join(configDir, "help-actions.json"));
  const weather = readJson<WeatherConfig>(path.join(configDir, "weather.json"));
  const makerRequestsPath = resolveFrom(rootDir, env.MAKER_REQUESTS_PATH || path.join(configDir, "maker-requests.json"));
  const publicWebDir = resolveFrom(rootDir, env.PUBLIC_WEB_DIR || path.join("apps", "web", "public"));
  const trellisWorkerToken = (env.TRELLIS_WORKER_TOKEN || "").trim();
  const ambientPulse = {
    enabled: bool(env.AMBIENT_PULSE_ENABLED, false),
    url:
      env.AMBIENT_PULSE_URL ||
      "https://api.open-meteo.com/v1/forecast?latitude=52.37&longitude=4.9&current=weather_code,temperature_2m,cloud_cover&timezone=auto",
    intervalMs: Math.max(60_000, num(env.AMBIENT_PULSE_INTERVAL_MS, 900_000)),
  };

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
    town,
    needs,
    help,
    weather,
    makerRequestsPath,
    trellisWorkerToken,
    publicWebDir,
    ambientPulse,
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
