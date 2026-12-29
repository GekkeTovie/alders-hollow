#!/usr/bin/env node
// Offline static checks for Alder's Hollow (golf 2 / Klein Mauritius).
// No network, no database writes: every check reads the working tree.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const has = (rel, needle) => exists(rel) && read(rel).includes(needle);
const hasAll = (rel, needles) => exists(rel) && needles.every((needle) => read(rel).includes(needle));

const checks = [
  ["root package.json exposes verify", () => JSON.parse(read("package.json")).scripts.verify === "node scripts/verify.mjs"],
  ["root scripts keep build, test and typecheck", () => {
    const s = JSON.parse(read("package.json")).scripts;
    return Boolean(s.build && s.test && s.typecheck);
  }],
  ["shared types include want_plan and resident_wants_updated", () => hasAll("packages/shared/src/types.ts", ['"want_plan"', '"resident_wants_updated"'])],
  ["shared rest exports resident want record and response", () => hasAll("packages/shared/src/v21/rest.ts", ["export interface ResidentWantRecord", "export interface ResidentWantsResponse"])],
  ["shared rest validates bounty review and close input", () => hasAll("packages/shared/src/v21/rest.ts", ["export const BountyReviewInputSchema", "export const BountyCloseInputSchema"])],
  ["shared Bounty carries reward_embers", () => has("packages/shared/src/v21/rest.ts", "reward_embers")],
  ["residents config exists and parses", () => {
    if (!exists("apps/server/config/residents.json")) return false;
    const cfg = JSON.parse(read("apps/server/config/residents.json"));
    return Array.isArray(cfg.residents) && cfg.residents.length === 2;
  }],
  ["residents config defines Tik and Echo", () => hasAll("apps/server/config/residents.json", ['"id": "tik"', '"id": "echo"', '"wants"'])],
  ["config loads residents.json into AppConfig", () => hasAll("apps/server/src/config.ts", ["residents.json", "ResidentsConfig", "residents:"])],
  ["migration creates resident_wants and bounty_rewards", () => hasAll("apps/server/src/db/migrations/20261228_resident_wants_bounty_rewards.sql", ["CREATE TABLE IF NOT EXISTS resident_wants", "CREATE TABLE IF NOT EXISTS bounty_rewards", "bounty_id INTEGER NOT NULL UNIQUE"])],
  ["Database has resident_wants fallback schema", () => has("apps/server/src/db/Database.ts", "RESIDENT_WANTS_SQL_FALLBACK")],
  ["Database backfills starter bounty rewards", () => has("apps/server/src/db/Database.ts", "UPDATE bounties SET reward_embers = ? WHERE title = ?")],
  ["Database widens action_log CHECK for want_plan", () => has("apps/server/src/db/Database.ts", "migrateActionLogDecisionSource")],
  ["schema.sql allows want_plan", () => has("apps/server/src/db/schema.sql", "'want_plan'")],
  ["ResidentWants picks real actions with need deltas", () => hasAll("apps/server/src/sim/ResidentWants.ts", ["bestActionFor(", "need_deltas", "hasRealAction("])],
  ["ResidentWants builds Alder plans from needs", () => has("apps/server/src/sim/ResidentWants.ts", "createAlderWant(")],
  ["ResidentWants executes NPC ticks", () => has("apps/server/src/sim/ResidentWants.ts", "tickNpcResidents(")],
  ["ResidentWants blocks locked-zone wants with a reaction", () => hasAll("apps/server/src/sim/ResidentWants.ts", ["zone_locked", "blockAlderWant(", "still locked"])],
  ["ResidentWants summarizes residents and wants", () => hasAll("apps/server/src/sim/ResidentWants.ts", ["summarizeResidents(", "listWants("])],
  ["V21Repository reviews submissions and closes bounties", () => hasAll("apps/server/src/sim/v21/V21Repository.ts", ["reviewBountySubmission(", "closeBounty(", "listBountyRewards("])],
  ["V21Repository stores resident wants", () => hasAll("apps/server/src/sim/v21/V21Repository.ts", ["createResidentWant(", "activeResidentWant(", "updateResidentWant("])],
  ["WorldEngine gates auto plans behind residentWants option", () => hasAll("apps/server/src/sim/WorldEngine.ts", ["residentWants?: boolean", "residentWantsEnabled", "tryStartAlderWantPlan("])],
  ["WorldEngine logs want steps as want_plan", () => has("apps/server/src/sim/WorldEngine.ts", 'source: "want_plan"')],
  ["WorldEngine ticks resident wants each tick", () => hasAll("apps/server/src/sim/WorldEngine.ts", ["tickResidentWants(", "resident_wants_updated"])],
  ["production server enables resident wants", () => has("apps/server/src/index.ts", "residentWants: true")],
  ["API exposes GET /api/v1/wants/residents", () => has("apps/server/src/api/v21Routes.ts", 'app.get("/api/v1/wants/residents"')],
  ["API enriches GET /api/v1/wants with residents", () => hasAll("apps/server/src/api/v21Routes.ts", ["residents: residentWants.summarizeResidents()", "resident_wants: residentWants.listWants()"])],
  ["API exposes POST /api/v1/bounties/:id/review", () => has("apps/server/src/api/v21Routes.ts", 'app.post("/api/v1/bounties/:id/review"')],
  ["API exposes POST /api/v1/bounties/:id/close", () => has("apps/server/src/api/v21Routes.ts", 'app.post("/api/v1/bounties/:id/close"')],
  ["docs/API.md documents all golf 2 routes and event", () => hasAll("docs/API.md", ["/api/v1/wants/residents", "/api/v1/bounties/:id/review", "/api/v1/bounties/:id/close", "resident_wants_updated"])],
  ["developerDocs lists new endpoints and event", () => hasAll("apps/web/src/lib/developerDocs.ts", ['"/api/v1/wants/residents"', '"/api/v1/bounties/:id/review"', '"/api/v1/bounties/:id/close"', '"resident_wants_updated"'])],
  ["developerDocs shows a /world/props example", () => has("apps/web/src/lib/developerDocs.ts", "/api/v1/world/props")],
  ["public developers page exists", () => hasAll("apps/web/src/app/developers/page.tsx", ["developerDocs", "Developers"])],
  ["web API fetches resident wants", () => has("apps/web/src/lib/api.ts", "fetchResidentWants")],
  ["Wants page renders ResidentWantsBoard", () => hasAll("apps/web/src/app/wants/page.tsx", ["ResidentWantsBoard", "fetchResidentWants"])],
  ["MapAtlas renders live props and zone overlays", () => hasAll("apps/web/src/components/MapAtlas.tsx", ["fetchAtlasProps", "buildPropMarkers", "buildZoneOverlays", "map-props-section"])],
  ["map helpers read world_props_state", () => hasAll("apps/web/src/lib/mapAtlas.ts", ["WorldPropRecord", "describePropState", "buildPropMarkers", "buildZoneOverlays"])],
  ["BountyBoard shows rewards", () => hasAll("apps/web/src/components/BountyBoard.tsx", ["formatBountyReward", "bounty-reward-"])],
  ["golf 2 server tests exist", () => hasAll("apps/server/test/golf2WantsBounties.test.ts", ["want_plan", "BOUNTY_CLOSED", "/api/v1/wants/residents"])],
  ["golf 2 web tests exist", () => hasAll("apps/web/test/golf2Views.test.ts", ["buildPropMarkers", "buildResidentWantsView", "formatBountyReward"])],
  ["shared types include movable kinds and HandsView", () => hasAll("packages/shared/src/types.ts", ['"item"', '"hat"', "export type HandName", "export interface HandsView"])],
  ["shared validates hands pickup, place and hat input", () => hasAll("packages/shared/src/api-schemas.ts", ["HandsPickupInputSchema", "HandsPlaceInputSchema", "HandsHatInputSchema", "VisitorIdSchema"])],
  ["nest validates gifts, pots and favorite with Zod and stores state on world_props_state", () => hasAll("packages/shared/src/nest.ts", ["NEST_GIFT_IDS", "NestGiftIdSchema", "NestGiftActionInputSchema", "NestPotPlaceInputSchema", "NEST_GIFTS", "NEST_POTS"]) && hasAll("apps/server/src/sim/NestService.ts", ["inspectGift(visitorId", "approveGift(visitorId", "tossGift(visitorId", "pickGift(visitorId", "placePot(visitorId", "cleanPot(visitorId", "setNestState(", "setGiftState(", "setPotState("]) && hasAll("apps/server/src/sim/WorldPropsState.ts", ["NEST_ID", "setGiftState(", "setPotState(", "favorite"]) && hasAll("apps/server/src/api/v21Routes.ts", ['app.get("/api/v1/nest"', 'app.post("/api/v1/nest/gifts/inspect"', 'app.post("/api/v1/nest/gifts/approve"', 'app.post("/api/v1/nest/gifts/toss"', 'app.post("/api/v1/nest/gifts/pick"', 'app.post("/api/v1/nest/pots/place"', 'app.post("/api/v1/nest/pots/clean"', '"UNKNOWN_NEST_GIFT"', '"UNKNOWN_NEST_POT"', '"GIFT_NOT_INSPECTED"', '"GIFT_TOSSED"', '"POT_NOT_INTACT"', '"POT_CLEANED"']) && hasAll("apps/server/test/nest.test.ts", ["NestGiftActionInputSchema", "GIFT_TOSSED", "POT_NOT_BROKEN", "favorite"]) && hasAll("apps/web/src/components/NestPanel.tsx", ["fetchNest", "approveNestGift", "tossNestGift", "pickNestGift", "placeNestPot", "cleanNestPot", "favorite-label", "obsession"]) && hasAll("apps/web/src/lib/api.ts", ["fetchNest", "inspectNestGift", "approveNestGift", "tossNestGift", "pickNestGift", "placeNestPot", "cleanNestPot"]) && hasAll("apps/web/src/scene/MovableProps.ts", ["buildNest", "buildGift", "buildPot", "buildPotShards", "model-pot-shards"]) && hasAll("apps/web/src/components/HomeClient.tsx", ["NestPanel", "mobile-nest-button"]) && hasAll("docs/API.md", ["/api/v1/nest", "/api/v1/nest/gifts/approve", "/api/v1/nest/pots/place"]) && hasAll("apps/web/src/lib/developerDocs.ts", ['"/api/v1/nest"', '"/api/v1/nest/gifts/approve"', '"/api/v1/nest/pots/clean"'])],
  ["notebook tracks fixed places and moved/returned notes with Zod on world_props_state", () => hasAll("packages/shared/src/moved.ts", ["MOVED_FIXED_PLACES", "MovedFixedPlaceSchema", "MovedObserveInputSchema", "NOTEBOOK_ID", "movedNoteText", "MOVED_COOLDOWN_MS"]) && hasAll("apps/server/src/sim/NotebookService.ts", ["observe(visitorId", "setNotebookState(", "MOVED_COOLDOWN_MS", "pending_kind", "returned"]) && hasAll("apps/server/src/sim/WorldPropsState.ts", ["NOTEBOOK_ID", "setNotebookState(", "home_x", "pending_kind"]) && hasAll("apps/server/src/api/v21Routes.ts", ['app.get("/api/v1/notebook"', 'app.post("/api/v1/notebook/observe"', '"VALIDATION_ERROR"']) && hasAll("apps/server/test/notebook.test.ts", ["MOVED_FIXED_PLACES", "MovedObserveInputSchema", "MOVED_COOLDOWN_MS", "returned"]) && hasAll("apps/web/src/components/NotebookPanel.tsx", ["observeNotebook", "latest-text", "place-", "Alder noticed"]) && hasAll("apps/web/src/lib/notebook.ts", ["notebookPlaceStatusText", "notebookTone"]) && hasAll("apps/web/test/notebook.test.ts", ["notebookPlaceStatusText", "notebookTone"]) && hasAll("apps/web/src/lib/api.ts", ["fetchNotebook", "observeNotebook"]) && hasAll("apps/web/src/components/HomeClient.tsx", ["NotebookPanel", "mobile-notebook-button"]) && hasAll("docs/API.md", ["/api/v1/notebook", "/api/v1/notebook/observe"]) && hasAll("apps/web/src/lib/developerDocs.ts", ['"/api/v1/notebook"', '"/api/v1/notebook/observe"'])],
  ["world_props_state CHECK allows movable kinds and letter board", () => hasAll("apps/server/src/db/migrations/20261228_world_props_state.sql", ["'item'", "'hat'", "'letter_board'"]) && hasAll("apps/server/src/sim/WorldPropsState.ts", ["'door','cabinet','shard','water','storage','item','hat','letter_board'", "world_props_state_golf2"])],
  ["WorldPropsState seeds movable props and validates placement", () => hasAll("apps/server/src/sim/WorldPropsState.ts", ["movableSeeds", "validatePlacement(", "setMovableState(", "hat:spare"])],
  ["HandsService implements pickup, place, hat and dropAll", () => hasAll("apps/server/src/sim/HandsService.ts", ["pickup(", "place(", "hat(", "dropAll(", "findDropSpot("])],
  ["API exposes four hands routes", () => hasAll("apps/server/src/api/v21Routes.ts", ['app.get("/api/v1/hands/:visitor_id"', '"/api/v1/hands/:visitor_id/pickup"', '"/api/v1/hands/:visitor_id/place"', '"/api/v1/hands/:visitor_id/hat"'])],
  ["wsHub parses visitor_id and drops on last disconnect", () => hasAll("apps/server/src/api/wsHub.ts", ["onVisitorDisconnect", "searchParams.get(\"visitor_id\")", "stillConnected"])],
  ["server wires disconnect dropAll", () => hasAll("apps/server/src/index.ts", ["handsForDisconnect", "onVisitorDisconnect", "world_props_updated"])],
  ["docs and developerDocs list hands routes", () => hasAll("docs/API.md", ["/api/v1/hands/:visitor_id", "/pickup", "/place", "/hat"]) && hasAll("apps/web/src/lib/developerDocs.ts", ['"/api/v1/hands/:visitor_id"', '"/api/v1/hands/:visitor_id/pickup"', '"/api/v1/hands/:visitor_id/place"', '"/api/v1/hands/:visitor_id/hat"'])],
  ["web API and socket expose two hands", () => hasAll("apps/web/src/lib/api.ts", ["getVisitorId", "fetchHands", "pickupHandProp", "placeHandProp", "hatHandAction", "visitor_id="]) && hasAll("apps/web/src/lib/useWorldSocket.ts", ["worldPropsTick", "world_props_updated"])],
  ["HandsPanel renders two hands and hat actions", () => hasAll("apps/web/src/components/HandsPanel.tsx", ["Two hands", "Place here", "Put on Alder", "Take hat off", "pickupHandProp", "placeHandProp", "hatHandAction"])],
  ["golf 3 tests cover hands unit, routes and disconnect", () => hasAll("apps/server/test/hands.test.ts", ["HandsService", "pickup", "place", "hat", "dropAll", "WebSocket", "world_props_updated"]) && hasAll("apps/web/test/golf2Views.test.ts", ['propKindLabel("hat")', "carried by Rook", "worn by Alder"])],
  ["3D movable props rig renders cup, lantern and hat", () => hasAll("apps/web/src/scene/MovableProps.ts", ["resolveMovablePose(", "createMovablePropsRig(", "model-cup-bowl", "model-lantern-paper", "model-hat-brim", "alder-head", "left-hand", "right-hand"])],
  ["world scene mounts movable props rig and refreshes from world props", () => hasAll("apps/web/src/scene/TownScene.tsx", ["createMovablePropsRig", "movableRig.setProps(raw)", "movableRig.update(dt, elapsed, alder.group)", "movableRig.dispose()"]) && hasAll("apps/web/test/movableProps.test.ts", ["ground", "left-hand", "alder-head", "GLB"])],
  ["hands enforce Alder walking distance for pickup and place", () => hasAll("apps/server/src/sim/HandsService.ts", ["HANDS_REACH", "too_far", "distanceTo("]) && hasAll("packages/shared/src/types.ts", ["alder: { x: number; z: number }", "reach: number"]) && hasAll("apps/server/src/api/v21Routes.ts", ["TOO_FAR"]) && hasAll("apps/server/test/hands.test.ts", ["TOO_FAR", "too_far"]) && hasAll("apps/web/src/components/HandsPanel.tsx", ["TOO_FAR", "reach"])],
  ["letter board keeps queue and rate limit on world_props_state", () => hasAll("apps/server/src/sim/WorldPropsState.ts", ["letter_board:roost", "setLetterBoardState("]) && hasAll("apps/server/src/sim/LetterBoardService.ts", ["LETTER_BOARD_CAPACITY", "LETTER_BOARD_RATE_MAX", "board_full", "rate_limited", "setLetterBoardState("]) && hasAll("apps/server/src/api/v21Routes.ts", ['app.get("/api/v1/letter-board"', 'app.post("/api/v1/letter-board/letters"', '"BOARD_FULL"', '"RATE_LIMITED"']) && hasAll("apps/web/src/components/LetterBoardPanel.tsx", ["fetchLetterBoard", "postLetterBoardLetter", "Leave letter", "BOARD_FULL", "RATE_LIMITED"]) && hasAll("apps/web/src/lib/api.ts", ["fetchLetterBoard", "postLetterBoardLetter"]) && hasAll("apps/web/src/scene/MovableProps.ts", ["model-letter-board-plank", "buildLetterBoard("]) && hasAll("apps/web/src/components/HomeClient.tsx", ["LetterBoardPanel", "mobile-letter-button"]) && hasAll("docs/API.md", ["/api/v1/letter-board", "/api/v1/letter-board/letters"]) && hasAll("apps/web/src/lib/developerDocs.ts", ['"/api/v1/letter-board"', '"/api/v1/letter-board/letters"']) && hasAll("apps/server/test/letterBoard.test.ts", ["RATE_LIMITED", "BOARD_FULL", "letter_board:roost"])],
  ["Alder reads letters by priority and tracks read letters", () => hasAll("apps/server/src/sim/LetterBoardService.ts", ["readNext(", "read_letters", "priority", "LETTER_BOARD_READ_HISTORY_MAX"]) && hasAll("apps/server/src/sim/WorldEngine.ts", ["READ_LETTER_BOARD_ACTION", "letterBoardActionDef", "readNext({ actor: \"alder\""]) && hasAll("apps/server/src/api/v21Routes.ts", ['app.post("/api/v1/letter-board/read"', '"BOARD_EMPTY"', '"ALDER_SLEEPING"']) && hasAll("apps/web/src/components/LetterBoardPanel.tsx", ["read_letters", "Read by Alder"]) && hasAll("apps/server/test/letterBoard.test.ts", ["read_letter_board", "priority", "read_letters"])],
  ["letter board has an authenticated cleanup route for test letters", () => hasAll("apps/server/src/api/v21Routes.ts", ['app.delete("/api/v1/letter-board/letters"', "hasWorkerAuth(request, config)", '"UNAUTHORIZED"', "removed_ids"]) && hasAll("apps/server/src/sim/LetterBoardService.ts", ["remove(rawIds", "removedWaiting", "letter-board-admin"]) && hasAll("packages/shared/src/api-schemas.ts", ["LetterBoardRemoveInputSchema", "ids:"]) && hasAll("apps/server/test/letterBoard.test.ts", ["method: \"DELETE\"", "UNAUTHORIZED", "removed_ids"]) && hasAll("docs/API.md", ["DELETE | `/api/v1/letter-board/letters`", "TRELLIS_WORKER_TOKEN"]) && hasAll("apps/web/src/lib/developerDocs.ts", ['"/api/v1/letter-board/read"', 'method: "DELETE"'])],
  ["workbench validates whitelisted parts and recipes with Zod and stores prototypes", () => hasAll("packages/shared/src/workbench.ts", ["WorkbenchPartIdSchema", "WorkbenchRecipeSchema", "WorkbenchCombineInputSchema", "WORKBENCH_PARTS", "WORKBENCH_RECIPES", "findWorkbenchRecipe"]) && hasAll("apps/server/src/sim/WorkbenchService.ts", ["combine(visitorId", "WORKBENCH_NO_RECIPE", "Failed prototype", "setWorkbenchState("]) && hasAll("apps/server/src/sim/WorldPropsState.ts", ["WORKBENCH_ID", "setWorkbenchState(", "'workbench'"]) && hasAll("apps/server/src/api/v21Routes.ts", ['app.get("/api/v1/workbench"', 'app.post("/api/v1/workbench/combine"', '"UNKNOWN_WORKBENCH_PART"', '"WORKBENCH_PART_UNAVAILABLE"']) && hasAll("apps/server/test/workbench.test.ts", ["WorkbenchCombineInputSchema", "WORKBENCH_NO_RECIPE", "part_unavailable", "UNKNOWN_WORKBENCH_PART"]) && hasAll("apps/web/src/components/WorkbenchPanel.tsx", ["fetchWorkbench", "combineWorkbench", "Failed prototype", "UNKNOWN_WORKBENCH_PART"]) && hasAll("apps/web/src/lib/api.ts", ["fetchWorkbench", "combineWorkbench"]) && hasAll("apps/web/src/scene/MovableProps.ts", ["buildWorkbench", "model-workbench-top", "model-workbench-vise"]) && hasAll("apps/web/src/components/HomeClient.tsx", ["WorkbenchPanel", "mobile-workbench-button"]) && hasAll("docs/API.md", ["/api/v1/workbench", "/api/v1/workbench/combine"]) && hasAll("apps/web/src/lib/developerDocs.ts", ['"/api/v1/workbench"', '"/api/v1/workbench/combine"'])],
];

let passed = 0;
const failed = [];
for (const [name, fn] of checks) {
  let ok = false;
  try {
    ok = Boolean(fn());
  } catch (error) {
    failed.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    continue;
  }
  if (ok) passed += 1;
  else failed.push(name);
}
console.log(`verify: ${passed}/${checks.length} checks passed`);
for (const item of failed) console.log(`FAIL ${item}`);
process.exit(failed.length === 0 ? 0 : 1);
