import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { V21Store, WorldStore } from "../contracts";

export interface LearningStageConfig {
  id: string;
  title: string;
  goal: string;
  actions: string[];
  min_artifacts: number;
  min_xp: number;
  guidance: string;
}

export interface LearningTrackConfig {
  id: string;
  label: string;
  topic: string;
  summary: string;
  stages: LearningStageConfig[];
}

export interface LearningPathConfig {
  version: number;
  tracks: LearningTrackConfig[];
}

export interface LearningStageView extends LearningStageConfig {
  unlocked: boolean;
  current: boolean;
}

export interface LearningTrackView {
  id: string;
  label: string;
  topic: string;
  summary: string;
  artifacts: number;
  xp: number;
  tier: number;
  current_stage: string;
  current_title: string;
  next_guidance: string;
  stages: LearningStageView[];
}

export interface LearningPathView {
  version: number;
  tracks: LearningTrackView[];
  self_efficacy: string[];
}

export function loadLearningPath(rootDir: string): LearningPathConfig {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(rootDir, "apps", "server", "config", "learning-path.json"),
    path.resolve(here, "..", "..", "config", "learning-path.json"),
    path.resolve(here, "..", "..", "..", "config", "learning-path.json"),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as LearningPathConfig;
      if (Array.isArray(parsed.tracks) && parsed.tracks.length > 0) return parsed;
    } catch {
      // try next candidate
    }
  }
  return { version: 1, tracks: [] };
}

/**
 * Leest de kennisbank als leerlijn: per spoort (tekenen, muziek) telt het
 * aantal gemaakte artefacten en de hobby-xp, en bepaalt welke stap nu past.
 */
export class LearningPathManager {
  private readonly config: LearningPathConfig;
  private readonly store: WorldStore;

  constructor(store: WorldStore, config: LearningPathConfig) {
    this.store = store;
    this.config = config;
  }

  view(): LearningPathView {
    const artifacts = this.store.listArtifacts({ limit: 500 });
    const skills = (this.store as Partial<V21Store>).getHobbySkills?.() ?? [];
    const tracks = this.config.tracks.map((track) => {
      const kind = track.id === "drawing" ? "drawing" : "music_patch";
      const count = artifacts.filter((a) => a.kind === kind).length;
      const skill = skills.find((s) => s.topic === track.topic);
      const xp = skill?.xp ?? 0;
      const tier = skill?.skill_tier ?? 1;
      let currentIndex = 0;
      for (let i = 0; i < track.stages.length; i += 1) {
        const stage = track.stages[i]!;
        if (count >= stage.min_artifacts && xp >= stage.min_xp) currentIndex = Math.min(track.stages.length - 1, i + 1);
      }
      const stages: LearningStageView[] = track.stages.map((stage, i) => ({
        ...stage,
        unlocked: count >= stage.min_artifacts && xp >= stage.min_xp,
        current: i === currentIndex,
      }));
      const current = track.stages[currentIndex] ?? track.stages[track.stages.length - 1]!;
      return {
        id: track.id,
        label: track.label,
        topic: track.topic,
        summary: track.summary,
        artifacts: count,
        xp,
        tier,
        current_stage: current.id,
        current_title: current.title,
        next_guidance: current.guidance,
        stages,
      };
    });
    return {
      version: this.config.version,
      tracks,
      self_efficacy: [
        "You can make small drawings with paper, pencil, charcoal and ink; you have already done it.",
        "You can play the kalimba, glockenspiel, handpan, ocarina and frame drum and make a short song on them.",
        "You learn fastest by trying one small thing at a time and then noticing what happened.",
      ],
    };
  }

  /** Compacte promptweergave: huidige stap per spoort als één korte regel. */
  promptView(): string {
    const view = this.view();
    return view.tracks.map((track) => `${track.id} ${track.current_stage}`).join("; ");
  }
}
