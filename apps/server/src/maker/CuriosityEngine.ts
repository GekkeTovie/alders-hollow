import type { CuriosityEngineConfig } from "@alders-hollow/shared";

/** Bron voor recente creaties en logregels (werkt met AppDatabase en testfakes). */
export interface CuriositySource {
  listArtifacts(opts?: { limit?: number }): Array<{ kind: string; title: string; content: string }>;
  listActionLogs(opts?: { limit?: number }): Array<{ action_type: string; payload_json: string | null; created_at: string }>;
}

export interface CuriosityItem {
  kind: string;
  title: string;
  content?: string;
}

export interface RepetitionReport {
  /** aantal items in het venster (de saturation_threshold, standaard 3). */
  window: number;
  checked: number;
  saturated: boolean;
  repeated_medium: string | null;
  repeated_pattern: string | null;
  counts: { medium: Record<string, number>; pattern: Record<string, number> };
  guidance: string | null;
  latent_sparks: string[];
  boredom_response: string | null;
}

const CREATIVE_ARTIFACT_KINDS = new Set(["drawing", "code", "music_patch"]);
const CREATIVE_ACTION_MEDIA: Record<string, string> = {
  draw_in_atelier: "tekening",
  write_mini_code: "code-brouwsel",
  patch_synth: "klankpatch",
};
const ARTIFACT_MEDIA: Record<string, string> = {
  drawing: "tekening",
  code: "code-brouwsel",
  music_patch: "klankpatch",
};

const STOPWORDS = new Set([
  "de",
  "het",
  "een",
  "en",
  "van",
  "met",
  "voor",
  "op",
  "in",
  "aan",
  "die",
  "dat",
  "dit",
  "mijn",
  "the",
  "and",
  "with",
  "of",
  "for",
  "a",
]);

export function normalizeConcept(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function significantWords(value: string, count = 3): string {
  return normalizeConcept(value)
    .split(" ")
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word))
    .slice(0, count)
    .join("-");
}

function parseJsonObject(content: string | undefined): Record<string, unknown> | null {
  if (!content) return null;
  try {
    const parsed: unknown = JSON.parse(content);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // ongeldige JSON: val terug op titel
  }
  return null;
}

export function mediumOfItem(item: CuriosityItem): string | null {
  if (ARTIFACT_MEDIA[item.kind]) return ARTIFACT_MEDIA[item.kind]!;
  if (CREATIVE_ACTION_MEDIA[item.kind]) return CREATIVE_ACTION_MEDIA[item.kind]!;
  return null;
}

/**
 * Bepaalt het patroon van één creatie: sterren-chains, herhaalde CSS-patronen,
 * hetzelfde muziekje of een terugkerend motief.
 */
export function patternOfItem(item: CuriosityItem): string | null {
  const medium = mediumOfItem(item);
  if (!medium) return null;

  if (item.kind === "drawing") {
    const json = parseJsonObject(item.content);
    const motif = typeof json?.motif === "string" && json.motif.trim() ? json.motif : item.title.replace(/^Schets:\s*/i, "");
    const norm = normalizeConcept(motif).replace(/^(de|het|een)\s+/, "");
    return norm ? `tekening:${norm.slice(0, 60)}` : null;
  }

  if (item.kind === "code") {
    const json = parseJsonObject(item.content);
    const title = typeof json?.title === "string" ? json.title : item.title.replace(/^Code:\s*/i, "");
    const description = typeof json?.description === "string" ? json.description : "";
    const html = typeof json?.html === "string" ? json.html : "";
    const haystack = normalizeConcept(`${title} ${description} ${html.slice(0, 2000)}`);
    const mentionsStars = haystack.includes("ster") || /\bstars?\b/.test(haystack);
    const usesCssGlow = /(radial[- ]gradient|linear[- ]gradient|box[- ]shadow|boxshadow)/.test(haystack);
    if (
      (mentionsStars && usesCssGlow) ||
      haystack.includes("sterren chain") ||
      haystack.includes("sterren-chain") ||
      haystack.includes("sterrenchain")
    ) {
      return "code:sterren-chain";
    }
    if (usesCssGlow) {
      return "code:css-glow";
    }
    const words = significantWords(`${title} ${description}`);
    return words ? `code:${words}` : "code:algemeen";
  }

  if (item.kind === "music_patch") {
    const json = parseJsonObject(item.content);
    if (json) {
      const root = typeof json.root === "string" ? normalizeConcept(json.root) : "";
      const scale = typeof json.scale === "string" ? normalizeConcept(json.scale) : "";
      const wave = typeof json.wave === "string" ? normalizeConcept(json.wave) : "";
      const bpm = typeof json.bpm === "number" ? Math.round(json.bpm / 20) * 20 : "";
      const signature = [root, scale, wave, bpm].filter(Boolean).join("-");
      if (signature) return `klank:${signature}`;
    }
    const words = significantWords(item.title.replace(/^Klankpatch:\s*/i, ""));
    return words ? `klank:${words}` : "klank:algemeen";
  }

  return null;
}

function topRepeated(counts: Record<string, number>, limit = 2): string | null {
  const repeated = Object.entries(counts)
    .filter(([, count]) => count >= limit)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return repeated[0]?.[0] ?? null;
}

/**
 * Analyseert de laatste items op herhaling.
 * Meer dan één keer hetzelfde medium of patroon in het venster betekent verzadiging.
 */
export function analyzeRepetition(
  items: CuriosityItem[],
  config?: CuriosityEngineConfig,
): RepetitionReport {
  const threshold = Math.max(2, Math.floor(config?.anti_repetition.saturation_threshold ?? 3));
  const creative = items
    .map((item) => ({ item, medium: mediumOfItem(item), pattern: patternOfItem(item) }))
    .filter((entry): entry is { item: CuriosityItem; medium: string; pattern: string | null } => entry.medium !== null)
    .slice(0, threshold);

  const mediumCounts: Record<string, number> = {};
  const patternCounts: Record<string, number> = {};
  for (const entry of creative) {
    mediumCounts[entry.medium] = (mediumCounts[entry.medium] ?? 0) + 1;
    if (entry.pattern) patternCounts[entry.pattern] = (patternCounts[entry.pattern] ?? 0) + 1;
  }

  const repeatedMedium = topRepeated(mediumCounts, 2);
  const repeatedPattern = topRepeated(patternCounts, 2);
  const saturated = repeatedMedium !== null || repeatedPattern !== null;
  const latentSparks = config?.interest_evolution.latent_sparks ?? [];

  return {
    window: threshold,
    checked: creative.length,
    saturated,
    repeated_medium: repeatedMedium,
    repeated_pattern: repeatedPattern,
    counts: { medium: mediumCounts, pattern: patternCounts },
    guidance: saturated
      ? (config?.anti_repetition.boredom_response ??
        "Benoem je verveling droog en kies een nieuwe richting.")
      : null,
    latent_sparks: latentSparks,
    boredom_response: config?.anti_repetition.boredom_response ?? null,
  };
}

/** Verzamelt de laatste creaties/logregels uit de store en analyseert ze. */
export class CuriosityEngine {
  private readonly config?: CuriosityEngineConfig;

  constructor(config?: CuriosityEngineConfig) {
    this.config = config;
  }

  threshold(): number {
    return Math.max(2, Math.floor(this.config?.anti_repetition.saturation_threshold ?? 3));
  }

  recentItems(source: CuriositySource): CuriosityItem[] {
    const window = this.threshold();
    const artifacts = source
      .listArtifacts({ limit: 16 })
      .filter((artifact) => CREATIVE_ARTIFACT_KINDS.has(artifact.kind));
    const items: CuriosityItem[] = artifacts.slice(0, window).map((artifact) => ({
      kind: artifact.kind,
      title: artifact.title,
      content: artifact.content,
    }));
    if (items.length >= window) return items;

    // Vul aan met recente creatieve acties uit het log als er nog weinig artefacten zijn.
    const logs = source.listActionLogs({ limit: 12 }).filter((log) => log.action_type in CREATIVE_ACTION_MEDIA);
    for (const log of logs) {
      if (items.length >= window) break;
      const payload = parseJsonObject(log.payload_json ?? undefined);
      const title =
        typeof payload?.motif === "string"
          ? payload.motif
          : typeof payload?.idea === "string"
            ? payload.idea
            : log.action_type;
      items.push({ kind: log.action_type, title });
    }
    return items.slice(0, window);
  }

  inspect(source: CuriositySource): RepetitionReport {
    return analyzeRepetition(this.recentItems(source), this.config);
  }

  /** Korte droge zin voor in de prompt als verzadiging optreedt. */
  guidance(report: RepetitionReport): string | null {
    if (!report.saturated) return null;
    const repeated = report.repeated_pattern ?? report.repeated_medium ?? "hetzelfde patroon";
    return `Herhaling gezien (${repeated}). ${report.guidance ?? ""}`.trim();
  }
}
