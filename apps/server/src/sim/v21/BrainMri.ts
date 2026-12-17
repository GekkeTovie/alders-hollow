import {
  MEMORY_PARTITIONS,
  MEMORY_PARTITION_LIMITS,
  MRI_NODE_IDS,
  MRI_RING_STAGES,
  V21_SYNAPSE_ENCODING,
  type BrainMriResponse,
  type MriAdaptiveTrait,
  type MriCallout,
  type MriCharacterSheet,
  type MriEdge,
  type MriEviction,
  type MriLockedTrait,
  type MriMemoryCard,
  type MriMemoryPartition,
  type MriNodeId,
  type MriOpenThread,
  type MriPromise,
  type MemoryPartition,
  type NeedKey,
  type NowResponse,
  type SynapseMode,
} from "@alders-hollow/shared";
import type { WorldStore } from "../../contracts";
import { asRow, asRows, num, rawDb, str } from "./db";

export type BrainMriPayload = Omit<BrainMriResponse, "v" | "at">;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function clampMood(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(-1, value));
}

function makeEdge(from: MriNodeId, to: MriNodeId, mode: SynapseMode, active = true): MriEdge {
  const encoding = V21_SYNAPSE_ENCODING[mode];
  return {
    from,
    to,
    mode,
    color: encoding.color,
    icon: encoding.icon,
    line_style: encoding.line_style,
    active,
  };
}

function pct(value: number): number {
  return Math.round(clamp01(value) * 10000) / 10000;
}

/**
 * Bouwt de volledige MRI-payload uit engine-state en de v2.1 tabellen.
 * Werkt ook op een in-memory WorldStore zonder raw SQL (dan zonder recalls/evictions).
 */
export function buildBrainMri(store: WorldStore, now: NowResponse, nowIso: string): BrainMriPayload {
  const db = rawDb(store);
  const worldDay = Math.max(1, Math.floor(now.world.day));
  const latestLog = store.listActionLogs({ limit: 1 })[0] ?? null;
  const sleeping = Boolean(now.world.sleeping);

  const aiSource = latestLog
    ? latestLog.decision_source === "small_model" || latestLog.decision_source === "big_model"
    : false;
  const mode: SynapseMode = sleeping ? "stopped" : aiSource ? "ai" : "engine";

  let ringStage: number;
  if (sleeping) ringStage = 10;
  else if (now.doing.action && now.doing.progress !== null) ringStage = 5;
  else if (aiSource) ringStage = 8;
  else if (latestLog) ringStage = 7;
  else ringStage = 1;

  const edges: MriEdge[] = [
    makeEdge("attention", "decision", mode, true),
    makeEdge("decision", "actions", mode, true),
    makeEdge("actions", "the_town", "engine", true),
    makeEdge("the_town", "feelings", "engine", true),
    makeEdge("knowledge", "memory", "engine", true),
    makeEdge("interests", "wants", mode, mode !== "stopped"),
    makeEdge("memory", "writer", mode, mode === "ai"),
  ];
  const nodeSet = new Set<MriNodeId>(["attention", "memory", "actions", "feelings", "the_town"]);
  if (mode === "ai") {
    for (const id of ["decision", "writer", "interests", "knowledge", "wants"] as const) nodeSet.add(id);
  } else if (mode === "engine") {
    nodeSet.add("autopilot");
    nodeSet.add("decision");
  }
  const activeNodes = MRI_NODE_IDS.filter((id) => nodeSet.has(id));

  const calloutBadge =
    mode === "stopped" ? "[STOPPED · SLEEP]" : mode === "ai" ? "[AI · WRITER]" : "[NO AI · HIS ENGINE]";
  const rawCallout =
    (sleeping ? now.thought : (latestLog?.speech ?? now.speech ?? now.thought)) ||
    now.doing.label ||
    "The engine keeps the Hollow ticking.";
  const calloutText = rawCallout.replace(/\s+/g, " ").trim().slice(0, 400) || "The Hollow is quiet.";
  const callout: MriCallout = {
    badge: calloutBadge,
    text: calloutText,
    source: mode,
    station: MRI_RING_STAGES[Math.min(9, Math.max(0, ringStage - 1))]!,
  };

  /* --------------------------- Memories & recalls -------------------------- */

  const partitions: MriMemoryPartition[] = [];
  let slotsUsed = 0;

  if (db) {
    for (const partition of MEMORY_PARTITIONS) {
      const limit = MEMORY_PARTITION_LIMITS[partition];
      const rows = asRows(
        db
          .prepare(
            `SELECT * FROM memories
             WHERE COALESCE(archived, 0) = 0 AND COALESCE(partition, kind) = ?
             ORDER BY strength DESC, created_day DESC, id DESC`,
          )
          .all(partition),
      );
      slotsUsed += rows.length;
      const cards: MriMemoryCard[] = [];
      for (const row of rows.slice(0, limit)) {
        const id = Math.floor(num(row.id));
        const strip = new Array<number>(30).fill(0);
        const recallRows = asRows(
          db
            .prepare(
              "SELECT world_day, recall_count FROM memory_recalls_daily WHERE memory_id = ? AND world_day BETWEEN ? AND ?",
            )
            .all(id, worldDay - 29, worldDay),
        );
        for (const rr of recallRows) {
          const day = Math.floor(num(rr.world_day));
          const index = day - (worldDay - 29);
          if (index >= 0 && index < 30) strip[index] = Math.max(0, Math.floor(num(rr.recall_count)));
        }
        cards.push({
          id: Math.max(1, id),
          text: str(row.text),
          strength: clamp01(num(row.strength)),
          recalled: Math.max(0, Math.floor(num(row.recalled))),
          created_day: Math.max(1, Math.floor(num(row.created_day, 1))),
          last_recalled_at: typeof row.last_recalled_at === "string" ? row.last_recalled_at : null,
          recall_strip: strip,
        });
      }
      partitions.push({ partition, limit, used: rows.length, memories: cards });
    }
  } else {
    const memories = store.getMemories();
    for (const partition of MEMORY_PARTITIONS) {
      const limit = MEMORY_PARTITION_LIMITS[partition];
      const matching = memories
        .filter((memory) => (memory.kind as string) === partition)
        .sort((a, b) => b.strength - a.strength || b.created_day - a.created_day || b.id - a.id);
      slotsUsed += matching.length;
      partitions.push({
        partition,
        limit,
        used: matching.length,
        memories: matching.slice(0, limit).map((memory) => ({
          id: memory.id,
          text: memory.text,
          strength: clamp01(memory.strength),
          recalled: memory.recalled,
          created_day: Math.max(1, memory.created_day),
          last_recalled_at: memory.last_recalled_at,
          recall_strip: new Array<number>(30).fill(0),
        })),
      });
    }
  }

  const slotsTotal = 50;
  const occupancy = pct(slotsUsed / slotsTotal);
  const activeEffectCount = db
    ? Math.max(
        0,
        Math.floor(
          num(
            asRow(db.prepare("SELECT COUNT(*) AS c FROM active_effects WHERE expires_at > ?").get(nowIso))?.c,
            0,
          ),
        ),
      )
    : 0;
  const mindFullness = {
    slots_used: Math.min(slotsTotal, slotsUsed),
    slots_total: slotsTotal,
    occupancy,
    working_context_pressure: pct(occupancy * 0.75 + Math.min(0.2, activeEffectCount * 0.05)),
  };

  /* ------------------------------ Character sheet ------------------------- */

  const locked: MriLockedTrait[] = [];
  const adaptive: MriAdaptiveTrait[] = [];
  if (db) {
    const rows = asRows(db.prepare("SELECT * FROM character_sheet_lines WHERE active = 1 ORDER BY id ASC").all());
    for (const row of rows) {
      const section = str(row.section);
      if (num(row.locked) === 1 && ["core", "drives", "quirks", "fears"].includes(section)) {
        locked.push({
          id: Math.floor(num(row.id)),
          section: section as MriLockedTrait["section"],
          text: str(row.text),
        });
      } else if (section === "self_added" && num(row.locked) === 0) {
        const evidenceCycles = Math.max(0, Math.floor(num(row.evidence_cycles, num(row.evidence_nights, 0))));
        const lastConfirmed =
          row.last_confirmed_day === null || row.last_confirmed_day === undefined
            ? null
            : Math.floor(num(row.last_confirmed_day));
        const cyclesUnconfirmed = lastConfirmed === null ? 0 : Math.max(0, worldDay - lastConfirmed);
        adaptive.push({
          id: Math.floor(num(row.id)),
          text: str(row.text),
          origin_day: null,
          evidence_cycles: evidenceCycles,
          last_confirmed_day: lastConfirmed,
          cycles_unconfirmed: cyclesUnconfirmed,
          pruning_decay: pct(cyclesUnconfirmed / 30),
          active: num(row.active) === 1,
        });
      }
    }
  } else {
    for (const line of store.getSheetLines({ activeOnly: true })) {
      if (line.locked === 1 && ["core", "drives", "quirks", "fears"].includes(line.section)) {
        locked.push({ id: line.id, section: line.section as MriLockedTrait["section"], text: line.text });
      } else if (line.section === "self_added" && line.locked === 0) {
        const lastConfirmed = line.last_confirmed_day;
        const cyclesUnconfirmed = lastConfirmed === null ? 0 : Math.max(0, worldDay - lastConfirmed);
        adaptive.push({
          id: line.id,
          text: line.text,
          origin_day: null,
          evidence_cycles: Math.max(0, line.evidence_nights),
          last_confirmed_day: lastConfirmed,
          cycles_unconfirmed: cyclesUnconfirmed,
          pruning_decay: pct(cyclesUnconfirmed / 30),
          active: line.active === 1,
        });
      }
    }
  }
  const characterSheet: MriCharacterSheet = { locked, adaptive };

  /* -------------------- Evictions, threads, promises ----------------------- */

  const evictions: MriEviction[] = [];
  const openThreads: MriOpenThread[] = [];
  const promises: MriPromise[] = [];
  if (db) {
    for (const row of asRows(db.prepare("SELECT * FROM memory_evictions ORDER BY id DESC LIMIT 50").all())) {
      evictions.push({
        id: Math.floor(num(row.id)),
        evicted_memory_id: Math.floor(num(row.evicted_memory_id)),
        partition: (str(row.partition, "episodic") as MemoryPartition) || "episodic",
        evicted_text: str(row.evicted_text),
        final_score: num(row.final_score),
        replaced_by_memory_id:
          row.replaced_by_memory_id === null || row.replaced_by_memory_id === undefined
            ? null
            : Math.floor(num(row.replaced_by_memory_id)),
        world_day: Math.max(1, Math.floor(num(row.world_day, 1))),
        evicted_at: str(row.evicted_at) || nowIso,
      });
    }
    for (const row of asRows(
      db
        .prepare("SELECT * FROM brain_threads WHERE status IN ('open','active') ORDER BY priority DESC, id DESC LIMIT 30")
        .all(),
    )) {
      openThreads.push({
        id: Math.floor(num(row.id)),
        kind: str(row.kind, "intention") as MriOpenThread["kind"],
        title: str(row.title),
        summary: str(row.summary),
        status: str(row.status, "open") as MriOpenThread["status"],
        priority: Math.floor(num(row.priority)),
        created_day: Math.max(1, Math.floor(num(row.created_day, 1))),
        updated_at: str(row.updated_at) || nowIso,
      });
    }
    for (const row of asRows(db.prepare("SELECT * FROM visitor_promises ORDER BY id DESC LIMIT 50").all())) {
      promises.push({
        id: Math.floor(num(row.id)),
        offering_id:
          row.offering_id === null || row.offering_id === undefined ? null : Math.floor(num(row.offering_id)),
        visitor_name: str(row.visitor_name),
        promise_text: str(row.promise_text),
        recalled_count: Math.max(0, Math.floor(num(row.recalled_count))),
        status: str(row.status, "open") as MriPromise["status"],
        created_at: str(row.created_at) || nowIso,
      });
    }
  }

  return {
    ring_stage: Math.min(10, Math.max(1, ringStage)),
    active_nodes: activeNodes,
    edges,
    callout,
    mind_fullness: mindFullness,
    vitals: {
      energy: clampMood(now.feeling.energy),
      mood: clampMood(now.feeling.mood),
    },
    character_sheet: characterSheet,
    memory_partitions: partitions,
    evictions,
    open_threads: openThreads,
    promises,
  };
}

/** Compacte payload voor het `brain_mri_tick` WS-event. */
export function brainMriTickFromPayload(
  payload: BrainMriPayload,
  mode: SynapseMode,
): {
  ring_stage: number;
  active_nodes: MriNodeId[];
  edges: MriEdge[];
  mode: SynapseMode;
  callout_badge: string;
  callout_text: string;
  mind_fullness: BrainMriPayload["mind_fullness"];
} {
  return {
    ring_stage: payload.ring_stage,
    active_nodes: payload.active_nodes,
    edges: payload.edges,
    mode,
    callout_badge: payload.callout.badge,
    callout_text: payload.callout.text,
    mind_fullness: payload.mind_fullness,
  };
}

export type { NeedKey };
