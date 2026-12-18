import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DecisionSchema, type BountyBoardResponse, type RealtimeEvent, type WorldSpaceResponse } from "@alders-hollow/shared";
import { loadConfig } from "../config";
import type { DecisionMeta, DecisionWorkerPort } from "../contracts";
import { AppDatabase } from "../db/Database";
import { buildServer } from "../api/app";
import { WsHub } from "../api/wsHub";
import { InventoryEngine } from "../sim/v21/InventoryEngine";
import { WorldSpaceManager } from "../sim/v21/WorldSpaceManager";
import { WorldEngine } from "../sim/WorldEngine";

const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);

const MODEL_META: DecisionMeta = {
  source: "small_model",
  model_name: "trace-model",
  prompt_tokens: 10,
  completion_tokens: 10,
  latency_ms: 10,
  trigger: "startup",
};

class TraceWorker implements DecisionWorkerPort {
  start(): void {}
  stop(): void {}
  requestDecision(): void {}
  requestConsolidation(): void {}
}

async function main(): Promise<void> {
  const root = process.cwd();
  const outDir = process.argv[2] ?? path.join(root, "..", "..", "docs", "evidence");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-bounty-trace-"));
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "trace.db"),
      LLM_ENABLED: "false",
    },
  });
  const db = new AppDatabase(config);
  try {
    db.initLockedSheet(config.character.character_sheet_locked);
    const events: RealtimeEvent[] = [];
    const hub = new WsHub();
    hub.subscribe((event) => events.push(event));
    const engine = new WorldEngine(config, db, { nowMs: T0, tickMs: 1000, seed: 42 });
    engine.setCallbacks({ onDecisionNeeded: () => undefined, onEvent: (event) => hub.broadcast(event) });

    const decision = DecisionSchema.parse({
      feeling_words: "curious and orderly",
      thought: "I want a photograph of the owl fountain at dawn.",
      moves: [
        {
          action: "submit_maker_request",
          target: "bounty_board",
          params: {
            request_type: "photo",
            title: "Photograph the owl fountain at dawn",
            channel: "bounty_board",
            reason_boredom: "My drawing table feels narrow; I want to see the town from a new angle.",
            first_experiment: "Take a photograph of the owl fountain when the lanterns still burn.",
            world_fit: "The Bounty Board by the shrine path, then the maker can pin the photo back.",
          },
          why: "I want the Maker to photograph the owl fountain.",
          speech: null,
        },
      ],
    });
    const applied = engine.applyDecision(decision, MODEL_META);
    engine.advance(120);

    const logs = db.listActionLogs({ limit: 500 });
    const walkLog = logs.find((log) => log.action_type === "walk_to" && log.target_location === "bounty_board");
    const postLog = logs.find((log) => log.action_type === "post_bounty");
    const postPayload = postLog ? (JSON.parse(postLog.payload_json ?? "{}") as Record<string, unknown>) : null;

    // Capaciteit en expansie op dezelfde database.
    const space = new WorldSpaceManager(config.worldSpace, db, { ...config.town.bounds });
    const inventory = new InventoryEngine(db, { limits: config.craftingLimits, space });
    const iso = new Date(T0).toISOString();
    inventory.ensureSeedCatalog(1, iso);
    for (let i = 0; i < 12; i += 1) {
      inventory.addItem({ slug: "parchment_paper", quantity: 1, storage_slot: "satchel", source: "scavenged", day: 1, nowIso: iso });
      inventory.placeItem("parchment_paper", "atelier_bench", 1, iso);
    }
    const baseCapacity = config.worldSpace.world_grid.base_cols * config.worldSpace.world_grid.base_rows;
    for (let i = 0; i < baseCapacity + 1; i += 1) {
      inventory.addItem({ slug: "parchment_paper", quantity: 1, storage_slot: "satchel", source: "scavenged", day: 1, nowIso: iso });
      inventory.placeItem("parchment_paper", "world_placed", 1, iso, { x: 0, y: 0, z: 0 });
    }

    const app = await buildServer({
      config,
      store: db,
      engine,
      worker: new TraceWorker(),
      hub,
      isReady: () => true,
      rateLimit: { windowMs: 60_000, maxPerWindow: 1000, dayMs: 86_400_000, maxPerDay: 1000 },
    });
    try {
      const boardRes = await app.inject({ method: "GET", url: "/api/v1/bounty-board" });
      const spaceRes = await app.inject({ method: "GET", url: "/api/v1/world/space" });
      const boardBody = boardRes.json() as BountyBoardResponse;
      const spaceBody = spaceRes.json() as WorldSpaceResponse;
      const boardCard = boardBody.board.cards.find((card) => card.title === "Photograph the owl fountain at dawn");
      const result = {
        generated_at: new Date().toISOString(),
        board_location: "bounty_board",
        loop: {
          walk_log: walkLog
            ? { action_type: walkLog.action_type, target_location: walkLog.target_location, created_at: walkLog.created_at }
            : null,
          post_log: postLog
            ? { action_type: postLog.action_type, target_location: postLog.target_location, created_at: postLog.created_at, payload: postPayload }
            : null,
        },
        events: events.filter((event) => event.type === "bounty_board_updated" || event.type === "action_toast").map((event) => event.type),
        api_board: {
          http_status: boardRes.statusCode,
          endpoint: "/api/v1/bounty-board",
          occupied: boardBody.board.occupied,
          capacity: boardBody.board.capacity,
          card: boardCard ?? null,
        },
        station_capacity: {
          atelier_bench: spaceBody.space.stations.atelier_bench,
          roost_shelf: spaceBody.space.stations.roost_shelf,
        },
        world_expansion: {
          http_status: spaceRes.statusCode,
          endpoint: "/api/v1/world/space",
          expanded: spaceBody.space.expanded,
          expansions: spaceBody.space.world_grid.expansions,
          rows: spaceBody.space.world_grid.rows,
          capacity: spaceBody.space.world_grid.capacity,
          used: spaceBody.space.world_grid.used,
          bounds: spaceBody.space.bounds,
        },
        applied_moves: applied.accepted,
      };
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, "bounty-board-trace.json"), JSON.stringify(result, null, 2) + "\n");
      const lines = [
        "# Bounty Board-trace",
        "",
        "Bewijs dat Alder naar de Bounty Board loopt, daar zijn verzoek plaatst, het zichtbaar is in de API, een station ruim boven de vijf items aankan en de wereld uitbreidt als de grond vol is.",
        "",
        `- Loopactie: \`${walkLog?.action_type ?? "ONTBREEKT"}\` naar \`${walkLog?.target_location ?? "-"}\`.`,
        `- Plaatsactie: \`${postLog?.action_type ?? "ONTBREEKT"}\` op \`${postLog?.target_location ?? "-"}\` (verzoek #${String(postPayload?.bounty_board_request_id ?? "-")}).`,
        `- Events: ${result.events.join(", ") || "-"}.`,
        `- API \`/api/v1/bounty-board\`: HTTP ${boardRes.statusCode}, bezetting ${boardBody.board.occupied}/${boardBody.board.capacity}, kaart "${boardCard?.title ?? "ONTBREEKT"}" (${boardCard?.kind_label ?? "-"}, kanaal ${boardCard?.channel ?? "-"}).`,
        `- Capaciteit: atelier_bench ${spaceBody.space.stations.atelier_bench.used}/${spaceBody.space.stations.atelier_bench.capacity} gebruikt (12 items geplaatst), roost_shelf capaciteit ${spaceBody.space.stations.roost_shelf.capacity}.`,
        `- Expansie: uitgebreid=${spaceBody.space.expanded}, expansies=${spaceBody.space.world_grid.expansions}, rijen=${spaceBody.space.world_grid.rows}, raster ${spaceBody.space.world_grid.used}/${spaceBody.space.world_grid.capacity}, bounds ${spaceBody.space.bounds.width}x${spaceBody.space.bounds.depth}.`,
        "",
      ];
      fs.writeFileSync(path.join(outDir, "bounty-board-trace.md"), lines.join("\n"));
      console.log(JSON.stringify(result, null, 2));
      if (!walkLog || !postLog || !boardCard) process.exitCode = 1;
    } finally {
      await app.close();
    }
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

void main();
