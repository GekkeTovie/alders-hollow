# Klein Mauritius follow-up — 2026-12-28

Round on Alder's Hollow (`main` after `605f64c`), deployed to `https://alder.tovie.it.com`.
All commits use author `GekkeTovie <merlijndvries@gmail.com>` and no AI attribution.
The three dirty files from the other session (`apps/server/config/town-layout.json`,
`docs/evidence/alder-nacht-20261220/trace.jsonl`, `docs/evidence/alder-nacht-20261220/livecheck-golf2c.txt`)
were not touched or staged.

## Phase 1.2 — neutral `recent_events` + triggers

- Commit: `1f8d2db Add neutral recent events and weather/art triggers to the decision brain`
- Built: neutral events `{ kind, text, world_day, world_minute }` in `DecisionContext`; compact English lines in the prompt, max 5 with budget trimming to 2 then 1; triggers `weather_shift`, `new_art`, `visitor_point`; events recorded for visitor help completed, zone unlock, new art and weather shift. No Scout, Kokosnoot or Klein Mauritius names, art or Dutch texts copied.
- Tests: shared build, server tsc, 7 server test files 69/69 pass (`recentEvents.test.ts` etc.). `recentEvents.test.ts` re-run in the Phase 3 batch as part of 37/37.

## Phase 1.3 — visitor point with ripple and cooldown

- Commit: `ac9e0e3 Add visitor point interaction with ripple, cooldown and neutral trigger`
- Built: `POST /api/v1/interact/point` with strict Zod validation, bounds check, 6 s cooldown per `visitor_id`/IP (`429` with `Retry-After` header and `retry_after_seconds`), `409 ZONE_LOCKED` for closed zones, `400` for invalid input; broadcasts `visitor_point`; engine turns Alder toward the point when idle; web Point buttons on desktop/mobile use the viewer forward point (`pointTarget(viewer, 4)`), ripple mesh in `TownScene`, local cooldown label.
- Tests: `visitorPoint.test.ts` 2/2 pass, `docsConsistency` pass; web tsc + `worldControls.test.ts` 11 pass, `scene.test.ts` 12 pass, `v21Ui.test.ts` 10 pass.

## Phase 2.1 — learning notes with source in memories, diary and beliefs

- Commit: `99d15ac Fold learning notes into sleep diary, memories and beliefs with source`
- Built: sleep consolidation folds fresh `learning_notes` into the diary as an appended section; discovery memory stores source note in `meta_json` (`note_id`, `title`, `url`, `domain`, `fetched_at`); belief names source title/domain; progress tracked in kv `learning_notes_consolidated_through`; sleep prompt gets `learning_notes` lines and the source rule.
- Tests: server tsc + `learningBrowser.test.ts`, `sleep.test.ts`, `brainPrompt.test.ts`, `visitorPoint.test.ts` 31/31 pass.

## Phase 3 — `world_props_state` as single source of truth

- Commit: `1276c89 Add world_props_state as single source for doors, cabinets, shards, water and storage`
- Built: migration `20261228_world_props_state.sql` and Database fallback; `WorldPropsState` seeds doors per interior building, locked-zone gate doors, cabinet props, `shards:glass` count, `water:pond` level and `storage:archive:crate` items; zone gating uses the smallest containing zone and returns `locked_zone` for locked props; `GET /api/v1/world/props` and strict `POST /api/v1/world/props/:id`; broadcasts `world_props_updated`; engine opens/closes doors on enter/exit and opens cabinets on cabinet interaction; scene refreshes props on `world_props_updated` and brightens open door markers.
- Root-cause fix found during this phase: the new `new_art` trigger fired inside `completeAction` and the no-callback fallback path cleared the pause before its idle micro ran, which broke `tempo.test.ts`. The event now records during completion, triggers after the pause starts, and `requestDecision` defers fallback while a pause is active.
- Tests: world props + docs + visitor point + tempo + recent events + learning/sleep = 37/37 pass in the focused batch; web suite 31 files / 221 tests pass; local `pnpm -r build` exit 0; full server suite 475 passed, 1 failed: pre-existing `test/autopilot.test.ts > ArtifactGenerator > maakt deterministische, geldige tekeningen` (`created_at` differs by 1 ms), plus the existing full-suite vitest `onTaskUpdate` worker timeout warning.

## Deploy and live evidence

- Deploy: `git archive` of `1276c89` without the tracked TRELLIS folder; backup `alders-hollow-20261228-232644.db` (integrity ok) and `src-20261229-002644-pre-klein.tar.gz`; remote `pnpm -r build` green; `alders-hollow-server` and `alders-hollow-web` active with no startup errors in `journalctl`.
- Live checks on `https://alder.tovie.it.com`:
  - `/api/v1/health` → 200 `ok:true ready:true`; `/` → 200.
  - `GET /api/v1/world/props` → 200, 19 seeded props including `cabinet:archive:archive_shelf`, `door:archive`, `door:gate:sunken_orchard`, `shards:glass`, `storage:archive:crate`, `water:pond`.
  - `POST /api/v1/world/props/door%3Aarchive` with `{"open":true}` → 200, state open true; restored to open false → 200.
  - `POST /api/v1/interact/point` with `{"x":0,"z":0,"visitor_id":"live-klein-point"}` → 200 `"A visitor pointed near shrine."`; immediate repeat → 429 `RATE_LIMITED`, `Retry-After: 6`, `retry_after_seconds: 6`; out-of-bounds `x=99999` → 400 validation.
  - Existing livecheck `docs/evidence/alder-nacht-20261220/livecheck-nacht.mjs` → **44/44 pass, 0 fail** (pages, endpoints, auth, validation, 59/59 manifest GLBs, artifacts).
- Live zone gating note: on the live world all four zones are already unlocked (`locked:false` on every gate door), so a live `409 ZONE_LOCKED` could not be reproduced without changing player progress. Locked-zone gating is covered by unit tests in `worldPropsState.test.ts` and `visitorPoint.test.ts`. The live gate door touched during the check was restored to `open:false`.

## Open points

- `test/autopilot.test.ts` deterministic drawing test still has the pre-existing 1 ms `created_at` flake (unrelated to this round; not modified). Full server suite therefore reports 475/476 passed.
- `world_props_state` is authoritative and live for doors, cabinets, shards, water and stored items, but the 3D scene currently only consumes door open state (door marker glow); cabinet, shard, water-level and stored-item visuals are not yet wired in the scene.
- Live `409 ZONE_LOCKED` could not be exercised because all zones are unlocked on `alder.tovie.it.com`; verify after a fresh world or by unit test.
