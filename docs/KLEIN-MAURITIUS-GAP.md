# Klein Mauritius vs Alder's Hollow — gap analysis and phased plan

Source: `KLEIN-MAURITIUS-samenvatting.md` (summary of the 29-page "Klein Mauritius" build spec, 28 December 2026),
checked against the Alder's Hollow repo at commit `a8581c2` (live site `alder.tovie.it.com`, 28 December 2026).

Scope rule: the PDF is an inspiration and mechanics source, not a replacement bible. Scout (the dodo),
De Kokosnoot, Klein Mauritius, their names, Dutch lines and art are **not** taken over. Alder stays the
alchemy owl, Tik stays Tik, and every mechanic is mapped onto existing Alder systems and files.

Status legend: **have** = works and is covered by tests or live proof; **partial** = a related mechanism exists
but differs or misses the PDF detail; **missing** = no equivalent; **own choice** = deliberately different.

## 1. World and layout

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 1 | Autonomous 24/7 3D simulation | Always-on 3D world with a 1 Hz simulation loop | `apps/server/src/sim/WorldEngine.ts`, `apps/web/src/scene/TownScene.tsx`, live server | have | high | done |
| 2 | Life stages (egg, chick, juvenile, adult) | Character grows over 3 weeks with per-stage behaviour, size, limits | Alder is an adult owl; no growth state | own choice (not adopted) | low | none |
| 3 | Companion as physical being | Separate companion roams, rolls, flips, has its own state | Tik: `apps/server/src/sim/CompanionNpc.ts`, `companion_state`, `TikMesh.tsx`, companion gifts, flip/self-recover | have | high | done |
| 4 | Greenhouse and garden props | nest hut, feed bowl, letter board, pond, propagation table, pot row, hose, irrigation, mister, leaky pane + bucket, soil bin, hanging pots, terrarium, hygrometer | Locations and interiors exist (`kitchen_garden`, `pond`, `roost`, `atelier`, `config/interiors/*`), but props are static colliders without runtime state | partial | mid | 3 |
| 5 | Zones and unlocking | Multiple zones; some locked behind progress | 5 zones, 4 unlockable via interests/Tik care (`zone-unlocks.json`, `ZoneUnlockManager.ts`, `Pathfinder.ts`), plus 9 interiors | have | high | done |
| 6 | Waypoint graph and core actions | Locations with 4+ actions, durations, need deltas, reactions, artifacts, memories | `town-layout.json`: 17 locations, 80+ location actions, 24 waypoints; tests in `world-graph.test.ts`, `sim.engine.test.ts` | have | high | done |
| 7 | Data-driven activities per location | Actions defined in data, not code branches | `town-layout.json`, `config/interiors/*.json`, `WorldEngine.getAvailableActions`, interior prop interactions | have | high | done |

## 2. Simulation and cognition split

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 8 | Deterministic 1 Hz simulation without LLM calls | World state, needs, movement run every second; no model in the tick | `WorldEngine.runTick`, `NeedsSystem.ts`, `Autopilot.ts`; LLM only in `DecisionWorker.ts` | have | high | done |
| 9 | Six needs (rest, thirst, curiosity, social, expression, quiet) with decay | Needs drive behaviour and fallback | 7 needs in `config/needs.json` (rest, curiosity, social, expression, quiet, food, stimulation); no separate thirst (food/drink items and potions cover it) | partial / own choice | low | none |
| 10 | LLM only event-driven on real changes | Calls only for changes: visitor point, bowl filled, pot break, pickup, visitor text, status change | Triggers: `startup`, `action_complete`, `offering`, `companion_flipped`, `weather_shift`, `new_art`, `visitor_point`, `idle` (`contracts.ts`); help queue picks up tasks. No trigger yet for bowl filled, pot break, pickup, item moved or status change | partial | high | 1–2 |
| 11 | >55% actions without LLM calls | Multi-step queues, autopilot, reflex fallback | `DecisionWorker` multi-move queue, `Autopilot`, `applyFallback`; `/api/v1/facts` reports zero-LLM share | have | high | done |
| 12 | Day/night rhythm and sleep | Nocturnal or diurnal schedule, sleep window, 1:1 or scaled clock | Alder wakes 16:00, sleeps 09:00–16:00 (`character-core.json` rhythm, accelerated world day); `TimeSystem.ts`; live day/night lighting | own choice | high | done |
| 13 | Sleep consolidation once per sleep cycle | Analyse day at sleep, update beliefs/compass, write diary, grow | `SleepConsolidator.ts` runs once per day at sleep: diary, compass, beliefs, causal learnings, interests, sheet, zones; no growth | have (growth not applicable) | high | done |
| 14 | Multi-step move batching and priorities | 1–3 moves, minimum decision interval, priority for notes/bowl/care | 1–3 moves with `MIN_DECISION_INTERVAL_MS`, help and offering priority in `DecisionWorker.ts`/`WorldEngine.ts` | have | high | done |
| 15 | Prompt budget and strict Zod validation | Prompt 1500–2200 tokens; all model output validated | `V21_LLM_DISCIPLINE` budget 2200, `PromptBuilder.fitBudget`, Zod schemas in `packages/shared/src/api-schemas.ts`, `validation.ts`; learning prompt capped at 700 chars | have | high | done |
| 16 | Periodic wish reflection and validated recipes | Low-frequency self-reflection and craft recipes checked against a whitelist | Wishes/Maker Wants (`wants`, `bounty-board`, `MakerRequestStore.ts`), `config/crafting.json` whitelists, cooldowns in `character-core.json` | partial | mid | 2 |

## 3. Data model

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 17 | character-core with needs, visuals, companion, rules | One character definition file | `config/character-core.json`, `config/needs.json`, `character_sheet_lines`, fixed Alder rig visual | have (no growth/micro-NPC blocks) | high | done |
| 18 | SQLite WAL, uniform timestamps | Single database file; uniform time format | `apps/server/src/db/Database.ts` (WAL, migrations); ISO-8601 UTC strings instead of epoch ms (existing convention) | own choice | mid | done |
| 19 | `agent_state` singleton with full physical state | Day/time/sleep/needs/thought/speech, held item, beak slot, hat, outfit, mud, hiccups, quest fields | `agent_state` covers day, minute, sleep, location, position, action, thought, speech, needs, mood, energy, feeling, weather modifier. Item state lives in `inventory_items`/`active_effects`; no hat/outfit/mud/quest fields | partial | mid | 2–3 |
| 20 | Character sheet with locked + self-added lines (6/30, max 15) | Self-written rules after 6 nights, pruned after 30 | `CharacterSheetManager.ts` (6/30, max 15), `/api/v1/who`, tests `sheet.test.ts` | have | high | done |
| 21 | Bounded memory with eviction score (max 50) | Long-term memory capped, weakest evicted | `MemoryManager.ts` partitions (15/10/10/10/5), `memory_evictions`, recall diary | have | high | done |
| 22 | Beliefs, causal learnings, interests | World model, causal averages, interest stages | `beliefs`, `causal_learnings`, `interests`, `InterestManager.ts`, `HobbySkillManager.ts`, live in `/api/v1/mind` | have | high | done |
| 23 | Action log with source, tokens, latency | Every move logged with decision source and model stats | `action_log`, `llm_calls`; `decision_source` (`small_model`, `big_model`, `queued`, `autopilot`, `fallback`), tokens, latency | have | high | done |
| 24 | Shrine offerings and waiting room | Visitor notes and queued requests with priorities | `shrine_offerings`, `waiting_room_tasks`, `help_actions`, `visitor_promises`, `/api/v1/shrine/offerings`, `/api/v1/help/actions` | have | high | done |
| 25 | Artifacts (drawing, diary, blueprint, compass, music_patch, code) with source title | Creations stored with kind and source | `artifacts` kinds: `drawing`, `code`, `diary`, `music_patch`, `compass`; sketches also cover blueprints; sleep now folds fresh `learning_notes` into the diary with source title/domain, and learning memories store title/URL in `meta_json` | partial | mid | 2 |
| 26 | `world_props_state` single source of truth for doors, containers, pots, water, food bowl, nests, moved-by | Every physical object state in one table; doors/containers read it | `world_props_state` table (migration 20261228) + `WorldPropsState.ts` + `GET/POST /api/v1/world/props` + `world_props_updated` event; doors (`door:<building>`, locked-zone gates), cabinets (`open` + `stored_items`), shards (`count`), pond water (`level`) and storage (`items`) seeded from config; engine toggles doors/cabinets; zone-locked props return 409 until the zone unlocks; scene reads door states. Pots/bowl/nests still future | partial | high | 3 |
| 27 | Nest storage per nest | Items stored in physical nests | Satchel/shelf/bench inventory and world-placed items exist (`inventory_items`, `storage_slot`), no nest storage | partial (own storage) | low | 3 |
| 28 | Micro-NPC state | Independent small creatures with own behaviour/friendship | **Done** (2026-12-30, basic own-state loop): two original micro-NPCs (snail Moss at the altar plaza, moth Wick at the pond lantern) in `packages/shared/src/microNpcs.ts`; round position is a pure function of absolute world minutes, `/now` shows `micro_npcs`, a visitor point within 3.5 m gives a short neutral reaction; friendship not adopted | have (own loop + reaction) | high (ambient life) | 3 |
| 29 | Crafted projects with attempts and failed prototypes | Wish → gather → attempts → fail → completed/placed, materials, notes | Crafting stations and recipes (`crafting.json`, `alchemy.json`, `runes.json`), failures (`miss` soot puff) exist; no persistent multi-attempt project with failed prototypes or modular placement | partial | high | 2–3 |

## 4. Deterministic rules and details

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 30 | Fridge gallery / physical wall of new creations | New drawings and diary pages appear automatically on a wall, 0 LLM calls, no duplicate storage | Server already assigns `wall_slot` 1–40 (`V21Repository.assignWallSlot`, `artifacts.wall_slot`, `wall_art_updated` event). **This round:** `GET /api/v1/world/art-wall` and the 3D art wall in The Ruins (`apps/web/src/scene/WallArtBoard.ts`, `lib/wallArt.ts`) hang every slotted drawing automatically in 40 framed spots (15 left of the bookcase, 25 right of the filing cabinet) | **have (new this round; diary pages not yet shown)** | high | 1 |
| 31 | Fireplace on/off, warm dozing, crackle | Player toggles fireplace; character warms/drowses; sound | No fireplace prop or state | missing | low–mid | 3 |
| 32 | Music notebook + radio plays music_patch | Stored music patch plays directly via a radio | `music_patch` artifacts exist and play directly in `ArtifactViewer.tsx` (Web Audio, layers, bpm, filter); no physical radio prop | partial | mid | 3 |
| 33 | Morning mist/dew, mist lifts, dew actions | Weather and visuals for mist/dew, actions to shake dew / watch mist | Weather kind `mist` (`weather.json`), web fog visuals and weather audio; `collect_dew` action at the pond; no leaf dew visuals or dew-shake action | partial | low–mid | 3 |
| 34 | Indoor rain / automatic irrigation / condensation | Timed indoor rain in a greenhouse | Not applicable to the Hollow; rain visuals and wetness exist outside (`WeatherParticles.ts`, `weatherVisual.ts`) | own choice (not adopted) | low | none |
| 35 | Greenhouse care details (seed shelf, mister, leak bucket, soil bin, terrarium, hygrometer) | Physical care props with state | Static garden/atelier props only; care actions exist in data (`tend_garden`, `water_herbs`, `gather_herbs`) | missing | low–mid | 3 |
| 36 | Self-made workbench objects | Wishes 1–2/day, gather scraps, 1–3 failed attempts, whitelisted modular build, own name/motive, collision-safe placement | Wishes/Maker Wants; crafting with ingredients and failure chance; no failed prototypes or modular whitelisted placement | partial | high | 2–3 |
| 37 | Doors, gates, cabinets and locked gate | Player operates doors/cabinets; locked gate returns 409 | Zone gating works (`Pathfinder` blocks locked zones until unlocked; `zone-unlocks.json`), interior portals work; doors are not openable/closable state and no 409 locked gate endpoint | partial | mid | 3 |
| 38 | Bookshelf with Wikipedia and offline facts | Non-blocking fact fetch with cooldown, source title to LLM, offline facts | Full loop exists: `LearningBrowserEngine.ts`, `learningWorker.ts`, Obscura on VPS, allowlist/blocklist, approval, `learning_notes`/`learning_words` in SQLite + `knowledge_fts`, 700-char prompt block, learned-word speech. No dedicated bookshelf prop/short factual snippet action outside the queue | have (mechanism) / partial (prop) | high | done |
| 39 | Wardrobe and temporary outfits | Random outfit/accessory for 15–45 min or until sleep | Alder rig has fixed hat/monocle/satchel in `alder_rigged.glb`; no wardrobe or outfit slots | missing | mid–low | 3 |
| 40 | Instruments (bagpipes, guitar + amp, cabinet) and mastery | Play instruments, amp on/off, startle, mastery, music_patch, moved objects | `sound_corner` with 14 actions (piano, synth, kalimba, glockenspiel, handpan, ocarina, frame drum, compose, record…), `HobbySkillManager`, interests, music_patch playback; no physical instrument props or amp state | partial | mid | 3 |
| 41 | Treehouse and climbing rope | Rope swing, jackdaw drops acorn, character cannot climb | Not built; Alder flies and has no treehouse | own choice (not adopted) | low | none |
| 42 | Visitor garden care | Watering can fill/pour, mister, toggle rain/sprinkler/lamps, berries, weeds with physical props | Help actions (food, gift, message, task, company, project) and visitor place actions at locations; data-driven garden actions; no physical watering props | partial | mid–high | 2–3 |
| 43 | Shards, breakable pots, nest gifts | Knock pots into persistent shards; inspect/kick/carry; approve or eject gifts in nest | No breakable props/shards/nest storage; visitor gifts use help gift + inventory/vending | missing | mid | 3 |
| 44 | Two physical player hands, no inventory UI | Pick up, carry, drop, place hat, feed from pocket, lift character (age-dependent) | Deliberate different UX: visitor panels, help actions, vending gift, bounty uploads; Alder has satchel inventory. No physical hands | own choice | mid | 3 (placement optional) |
| 45 | Idle micro-behaviours and pauses | Small behaviours between actions | `WorldEngine` pause/micro (`idle_micro`), `pacing.json`, `TempoController.ts` | have | mid | done |

## 5. Events and triggers into the brain

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 46 | Rich world triggers | Visitor note, bowl filled, garden chores, rain starts, mist lifts, door opens, wiki read, point, pick up, item moved, hat placed, gnome moved, insect shadow, night quest, reflection, craft help, action ends, companion rolls, pot breaks, idle | Triggers exist for offerings/help/task, action complete, companion flipped, idle, startup, visitor point, weather shift and new wall art; neutral events cover help completed, zone unlocked, the rare nightly side quest (`night_side_quest`) and the golf 5–8 prop actions (workbench, nest, notebook, care) through `recordPropEvent` (event + feed/action log line + memory, 2026-12-30). Still missing: Alder's own pot break, hat placed, status change and reflection | partial | high | 1–2 |
| 47 | Neutral factual events to the LLM | Events are plain facts; model picks from `available_actions`; no emotion labels or canned jokes | Prompt passes factual `recent_moves`, `active_requests`, `tik_status`, `weather_feel`, map, needs and a compact neutral `recent_events` list (max 5, trimmed under budget); character voice comes from the character sheet | have | mid–high | done |
| 48 | `recent_events` in the prompt payload | Compact list of what just changed in the world | `getDecisionContext` returns newest-first neutral events (weather shift, new art, help completed, zone unlocked, visitor point); `PromptBuilder` sends them as English strings and trims to 2, then 1, then drops them under budget pressure | have | mid–high | done |

## 6. Self-evolving brain

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 49 | Empty start for beliefs/memories; no few-shot | Neutral temperament, no fixed jokes or examples | Beliefs/memories start empty; prompt has no few-shot examples; fixed character sheet lines give voice | have | high | done |
| 50 | Character sheet evolution (6/30, max 15) | Self-added traits after evidence, pruned when stale | `CharacterSheetManager.ts`, `sleep.test.ts`, `sheet.test.ts` | have | high | done |
| 51 | Causal world model | Action → mood/energy effect with borne-out count | `causal_learnings`, `SleepConsolidator.ts`, `/api/v1/mind` | have | high | done |
| 52 | Interests → hobby → mastery → faded drive unlocks, craft, music, obsession | Interest momentum unlocks zones, projects and instruments | `InterestManager.ts`, `HobbySkillManager.ts`, `ZoneUnlockManager.ts`, learning paths, professions; no favourite-item obsession | have / partial (obsession) | high | done / 3 |
| 53 | Learning from online facts into beliefs, memories, diary with source | Learnt facts get a source title next to Alder's own words | `learning_notes`/`learning_words` with URL + fetch date and FTS; prompt block + speech line; sleep consolidation folds fresh notes into the diary, a discovery memory (source title/URL in `meta_json`) and a belief, each naming the source title and domain | have | high | done |
| 54 | Dreams, thoughts and wishes at rest/sleep | Thoughts in rest; sleep consolidation with dreams, growth, compass, diary | `SleepConsolidator` updates diary, compass, beliefs, causal, interests, sheet, zones and `cross_pollination`; `thought` field exists; no dream log or wish reflection | partial | mid–high | 2 |
| 55 | Rare nightly side quests | Snack raid, stargazing, favourite check, gnome catch, sneaking out and back sleepy | No side-quest system | missing | high (flavour) | 2 |
| 56 | Character details and quirks | Hiccups, hose feud, ostrich hide, boots pebbles, sleep talking, insect hunt, mirror, favourite item, movable gnome, sparkles | Quirks live in the character sheet and prompt; idle micro-behaviours and companion exist; no hiccup/mirror/gnome/favourite-item mechanics | partial | low–mid | 3 |
| 57 | Language scales with life stage | Longer speech as character grows | Adult Alder has a stable voice; no life stages or growth scaling | own choice | low | none |

## 7. API and realtime

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 58 | REST read-only except shrine/interact; `{ v, at }` envelope | Small versioned envelope, read endpoints plus a few POSTs | `{ v: 1, at }` envelope across `/api/v1/*`; POSTs: shrine offerings, help actions, wants admin, bounty submit, vending gift, economy, bank, learning requests, shop claim | have / own choice | high | done |
| 59 | Public reads: now, feed, mind, artifacts, memories, who, facts, world/state | Complete public mirror of Alder's state | `/api/v1/now`, `/state`, `/feed`, `/mind`, `/memories`, `/who`, `/artifacts`, `/brain/mri`, `/world/layout`, `/world/space`, `/world/art-wall` (new), `/learning`, `/economy`, etc. `/facts` is a 307 to `/` by earlier decision | have | high | done |
| 60 | Visitor interaction POSTs (point, bowl, drawing, recipe, item actions, pickup, admin debug) | A list of physical visitor interactions | Help actions (6 kinds), shrine offerings, vending gift, bounties, shop claim, visitor point (`POST /api/v1/interact/point` with 6 s cooldown, ripple and neutral event). No feed bowl, pickup, item move or admin debug endpoints | partial | mid–high | 1–2 |
| 61 | Realtime WS/SSE | Position, action events, speech bubbles, lighting changes, world updates | `/ws/world` + `/api/v1/stream`: state, action started/completed, speech, artifact, world_tick (incl. weather), actor positions, interior transition, `wall_art_updated` (now also drives the 3D art wall) | have | high | done |

## 8. Three.js world and visuals

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 62 | 3D zones, camera modes, game overlay UI, admin | First-person plus follow/orbit, overlay panels, raw admin page | 17 locations, 5 zones, 9 interiors with collision; first/follow/orbit camera (`CameraController.tsx`); overlay HUD/panels; `/admin` | have | high | done |
| 63 | Ordered Bayer dithering material | 4×4 ordered dither shader with colour quantization | `apps/web/src/scene/DitherMaterial.ts` (Bayer 4×4 via `alderBayer4`), `V21Palette.ts` | have | mid | done |
| 64 | Day/night and switchable lights | Lamps/lanterns on at dusk, manual switches, light shafts | Day/night lighting in `TownScene.tsx`, location lights (`LocationLights.ts`), lanterns, light shafts; no hand-switchable lamp state | partial | low–mid | 3 |
| 65 | Real moon phase, constellations, Milky Way, cloud shadows | Astronomy details in the sky | `SkyDome.ts` renders a moon disc/halo, stars and drifting clouds; no named northern constellations, real moon phase or Milky Way band | partial | low–mid | 3 |
| 66 | Mist, rain, wet ground, dew, sprinklers, particles | Rich weather and plant effects | `GroundFog.ts`, `VolumetricFog.ts`, `WeatherParticles.ts`, `Reflections.ts`, `weatherVisual.ts` (fog, rain, wetness, wind, lightning, stars, temp); no dew/sprinklers/bouncing plants | partial | low–mid | 3 |
| 67 | Procedural SoundManager for world events | Sounds for pots, hiccups, fire, watering, instruments, etc. with mute | Weather audio opt-in (`weatherAudio.ts`) and Web Audio playback of `music_patch`; no action/prop SoundManager | partial | mid | 3 |
| 68 | Procedural character with slots and a long animation set | Beak/hat/outfit slots, evolution, 25+ animations | Rigged Alder GLB (14 joints, 16 clips) mapped in `AlderMesh.tsx` (walk, hop, sit, sleep, read, write, play, stir, think…); no beak/hat/outfit slots or growth scaling | partial | mid | 3 |
| 69 | Micro-NPCs | Frogs, ducklings, jackdaw, snail, beetle, butterflies with own behaviour | Only Tik | missing | high (ambient life) | 3 |

## 9. Interaction and creation

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 70 | Letter board + waiting room with rate limit and priority | Messages and requests trigger the character | Shrine offerings, help actions, waiting_room_tasks, rate limits + idempotency in `app.ts`/`HelpService.ts`; recent requests in prompt | have | high | done |
| 71 | Feed bowl with food level | Fill bowl; character eats, joy/accusation, sneaky animals | Help kind `food` sends Alder to the food corner; no bowl prop, level or ritual around it | partial | mid | 2 |
| 72 | Propagation table drawing | Trace in soil, drawing artifact, hung on wall | Drawing actions at the atelier table create drawing artifacts; wall slot + 3D art wall now hang them; no soil-tracing prop | partial | mid | 2 |
| 73 | Counter recipes as code artifact | Cooking yields recipes/code artifacts | Alchemy/smith/rune crafting + `code` artifacts; no kitchen counter recipe action | partial | low | 3 |
| 74 | Pots and hedge gap secret area | Knock pots, move crates, open hidden area, garden gate teaser | Zones unlock via interests (no physical pot/crate puzzle); 4 locked zones act as the teaser | own choice | mid | 3 |
| 75 | Chicken coop, dog flap, boots | Chickens roam when gate opens; pebbles in boots | Not applicable / not built | own choice (not adopted) | low | none |
| 76 | Diary, compass, creations gallery, admin with music play | Public UI for artifacts, diary and compass; music player | `/dagboek`, `/admin`, `ArtifactGallery.tsx`, `ArtifactViewer.tsx` (drawing, code, diary/compass text, music player); new art wall in the world | have | high | done |
| 77 | Follow held item / favourite object; inspect gifts | Character follows what the player carries; keeps or ejects nest gifts | Inventory, companion gifts, vending gift, world-placed item display (`ItemDisplay.ts`); no held-object following or nest approval | partial | low–mid | 3 |
| 78 | Two-hand garden care (watering can, mister, sprinkler, lamps, weeding) | Physical tools with state and reactions | Data-driven garden actions + help task/kind; no physical tools/state | partial | mid | 2–3 |

## 10. Quality and build phases

| # | Mechanism | Short description | Alder equivalent (file/place) | Status | Value | Phase |
|---|---|---|---|---|---|---|
| 79 | All data-driven, real tests, pnpm test/build green, timeout fallback | Working loop with real LLM and safe fallback | `pnpm -r typecheck`, `pnpm -r build`, server + web test suites; `LlmClient` timeout/circuit fallback; configs in JSON | have | high | done |
| 80 | Prompt without canned jokes/few-shot, neutral triggers | Model invents its own lines | No few-shot; character sheet gives voice and quirks; events still come via moves/requests instead of a neutral event stream | partial | mid | 2 |
| 81 | First-person game UI, 390 px, no console errors, raw `/admin` | Tested desktop and mobile, game overlay | First-person default, overlay UI, prior review rounds on 390 px; `/admin` raw data | have | high | done |
| 82 | Clock equal to local time, 1:1 day rhythm | Live clock sync | Europe/Amsterdam clock sync exists; world day is accelerated (8 real hours per world day) by earlier choice (`character-core.json`) | own choice | low | none |
| 83 | 24/7 production with backups, README, no secrets | Always-on deploy with backups and clear docs | VPS systemd services, backup scripts, README/DEPLOYMENT docs, secrets via env; live site | have | high | done |

## 11. Technical and quality-of-life improvements for existing systems

| # | Improvement | What it changes | Where | Status | Value | Phase |
|---|---|---|---|---|---|---|
| A | Deterministic sim, LLM only event-driven | Keep the tick model-free and call the model on change | `WorldEngine`, `DecisionWorker` | have | high | done |
| B | Strict Zod contracts and prompt budget | Reject invalid model output; keep prompt small | `api-schemas.ts`, `validation.ts`, `PromptBuilder.fitBudget` | have | high | done |
| C | Neutral `recent_events` instead of baked punchlines | Add factual event lines (weather shift, new drawing hung, help completed, zone unlocked) to the prompt; model chooses words | `contracts.ts` (`DecisionContext`), `PromptBuilder.ts` payload, `WorldEngine.getDecisionContext`; delivered in Phase 1.2 | have | high | done |
| D | More event triggers | Trigger a decision on real changes, not only idle: weather shift, help completed, new artwork | `WorldEngine`, `DecisionWorker` (`TriggerReason`), `index.ts` | partial | high | 1–2 |
| E | Visitor point interaction | A visitor can point at a place/object; cooldown; factual event; Alder looks or walks when free | Delivered in Phase 1.3: `POST /api/v1/interact/point` (6 s cooldown, zone gating), engine look/decision, `visitor_point` event, HUD Point buttons and ground ripple | have | mid–high | done |
| F | One source of truth for door/container/prop state | A `world_props_state` table that both server and 3D scene read (doors open/closed, lamps, pots, bowl), replacing fixed-only collider state | Delivered in Phase 3: migration, `WorldPropsState`, API + realtime event, engine door/cabinet hooks, zone gating, scene door-state read | have | high | done |
| G | Failure fallback that never blocks | Timeout/circuit fallback to queued/autopilot; no stuck loop | `LlmClient`, `DecisionWorker`, `WorldEngine.applyFallback` | have | high | done |
| H | Performance-friendly visuals | Dithering, instanced lights, limited real point lights, fog/particles by quality level | `DitherMaterial.ts`, `LocationLights.ts` (3 real lights), `quality.ts` | have | mid | done |

## 12. Phased plan

### Phase 1 — Visible, deterministic, zero LLM cost (started this round)

| Step | Item | Why first | Proof |
|---|---|---|---|
| 1.1 | **Art wall in The Ruins** — hang every drawing with a `wall_slot` in the 3D archive; refresh on `wall_art_updated`; expose `GET /api/v1/world/art-wall`; shared capacity 40 | Direct "fridge gallery" mechanic, fully deterministic, no LLM, reuses existing `wall_slot` data and event. Makes Alder's drawings physically part of the world | **Delivered:** `apps/server/test/artWall.test.ts` (2 tests: 40 slots + overflow archived; route returns sorted hanging drawings only), `apps/web/test/wallArt.test.ts` (3 tests: 40 poses fit the archive and clear the bookcase/cabinet, parser validation, cap 40), `docsConsistency.test.ts` (new route documented), typecheck; local preview evidence in `docs/evidence/klein-mauritius-phase1-20261228/` |
| 1.2 | **Neutral `recent_events` + triggers** — add a small factual event list (weather shift, new art hung, help completed, zone unlocked) to the decision context and prompt, and trigger a decision on weather shift and newly hung art | Uses existing events, improves "alive" feeling and prompt neutrality without new UI | Done: commit `1f8d2db`; `test/recentEvents.test.ts`, `test/brainPrompt.test.ts`, `test/decision.test.ts`; 69 server tests green |
| 1.3 | **Visitor point event** — `POST /api/v1/interact/point` with cooldown, neutral prompt event, Alder looks or walks to the spot when idle | Small interaction PDF mechanic that fits the existing help/visitor system | Done: commit `ac9e0e3`; `test/visitorPoint.test.ts` (2 tests), `test/docsConsistency.test.ts`, web `test/worldControls.test.ts` (11 tests); HUD Point buttons + ripple; live check in deploy round |

### Phase 2 — Brain and aliveness (reuse existing data)

| Step | Item | Why | Proof when done |
|---|---|---|---|
| 2.1 | Learning notes → memories/diary/beliefs with source title | Finishes the Obscura loop: facts carry a source into Alder's own notes, no parallel store | Done: commit `99d15ac`; `SleepConsolidator` folds fresh notes into diary, discovery memory (`meta_json` title/URL) and belief; `test/learningBrowser.test.ts` new test plus `sleep.test.ts`; 31 tests green |
| 2.2 | Dreams + wishes at rest; one rare nightly side quest | Adds rest-time inner life and a small deterministic night quest (e.g., stargazing on a clear night, checking the archive) with action log + memory | **Done** (2026-12-30): `SleepConsolidator.buildDream` writes one deterministic, neutral English dream sentence into the diary from the day's last action or fresh learning note (`Dream:` section, also returned as `result.dream`). `sim/NightQuest.ts` plans one quest every twelfth world day (days 5, 17, 29, 41, ...) at 22:00: stargazing at the lookout or checking the archive, alternating. `WorldEngine` fires it once per quest day (kv `night_side_quest_done_day`) with one action log line `night_side_quest`, one episodic memory and one neutral event; `/now` shows `world.night_quest`. `test/sleep.test.ts` and `test/nightQuest.test.ts` (rule, engine, `/now`) cover it. | 2.3 | Failed prototypes and attempts | Small `craft_projects` table: wish → 1–3 failed attempts (stored) → completed; no modular 3D placement yet | DB + engine tests, action output in `/now` |
| 2.4 | Feed bowl state and food-corner ritual | Small deterministic prop state on the existing help `food` action; links visitor care to a visible state | Engine + DB test, UI/panel check |
| 2.5 | Neutral event list expansion (help completed, moved items) | Keeps the brain event-driven without baked jokes | **Done** (2026-12-30): `WorldEngine.recordPropEvent` records every successful golf 5–8 prop action (workbench combine, nest gift/pot actions, notebook moved/returned notes, care drink/eat/trough) as a neutral `recent_events` entry (kinds `workbench`, `nest`, `notebook`, `care`), one `visitor_prop_action` action-log/feed line and one memory in the matching partition (creation/social/discovery); `/api/v1/feed` shows the event text. `test/propEvents.test.ts` covers log, memory, events and rejected input. |

### Phase 3 — World state, atmosphere and physical details

| Step | Item | Why | Proof when done |
|---|---|---|---|
| 3.1 | `world_props_state` single source of truth | Foundation for doors, lamps, breakable pots, bowl, containers and visitor interactions; fixes the "two sources" risk for 3D and server | Done: migration `20261228_world_props_state.sql`, shared types/Zod schema, `WorldPropsState.ts` seeds doors/cabinets/gates/shards/pond/storage; `GET/POST /api/v1/world/props` + `world_props_updated`; `test/worldPropsState.test.ts` (3 tests), `docsConsistency`; engine door/cabinet hooks; scene reads door states; zone-locked props return 409 until unlock |
| 3.2 | One micro-NPC (a moth or snail with own state) | Adds ambient life and a non-LLM behaviour loop like the PDF's micro-NPCs | **Done** (2026-12-30): two micro-NPCs in `packages/shared/src/microNpcs.ts` (`MICRO_NPCS`, `microNpcPosition`), `WorldEngine.microNpcViews` / `reactMicroNpcsAt`, `NowResponse.micro_npcs`, `apps/web/src/scene/MicroNpcMesh.ts` + TownScene rig; `test/microNpc.test.ts` covers the loop rule, the engine reaction radius and expiry |
| 3.3 | Action/prop sound layer + physical instrument props | Extends the existing weather audio / music player with a small opt-in SoundManager; instrument props in `sound_corner` | **Done** (2026-12-30, ambience layer only; prop/instrument sounds not adopted): `WeatherAudio` adds night crickets and quiet day birds next to rain/wind/thunder from `ambientSoundLevels(world)`; clear volume slider (default 25%, stored) in Panels; tests `apps/web/test/ambientAudio.test.ts` |
| 3.4 | Breakable pots/shards and visitor placement | Uses the new prop state; persistent shards, kick/carry, placement | **Done** (2026-12-30): four yard pots on `world_props_state` (`pot:shrine:clay`, `pot:shrine:glaze`, `pot:garden:clay`, `pot:garden:glaze`), `GET /api/v1/pots` + `POST /api/v1/pots/break` (push or throw within 9 m, strict whitelist), shards stay as `broken` prop state with a `pot` prop event, feed line and short social memory, Alder sweeps shards when idle at that place after 10 world minutes (`pot_cleaned` event, feed line, episodic memory); `NestPanel.tsx` yard-pot buttons; `test/yardPots.test.ts` (3 tests) |
| 3.5 | Wardrobe/hat slots and sky details (constellations, moon phase) | Optional visual polish; only if it fits the existing rig and frame budget | **Done** (2026-12-30): hat put_on/take_off via the interaction panel (`HandsPanel.tsx`, `POST /api/v1/hands/:visitor_id/hat`, worn hat rendered on Alder's head by `MovableProps.ts`); `skyCycle.ts` drives `SkyDome.ts` with smooth zenith/horizon/twilight colours, a star loop that turns once per world day, brighter star layer and moon illumination by world day; `test/skyCycle.test.ts` (3 tests) |

### Not adopted

- Scout, the dodo, Klein Mauritius, De Kokosnoot: names, story, Dutch texts and art stay out.
- Egg/chick growth stages, life-stage language scaling, chicken coop/dog flap/boots/treehouse: they do not fit an adult alchemy owl in the Hollow; no plan to build them.
- Two-hand first-person inventory-less visitor controls and greenhouse indoor rain: Alder keeps its own visitor panel/help system and the Hollow's outdoor weather.

## 13. What changed in this round

- `packages/shared/src/types.ts`: `ArtifactRecord.wall_slot` (optional).
- `packages/shared/src/api-schemas.ts`: `WALL_ART_CAPACITY = 40`, `WallArtEntry`, `WallArtResponse`.
- `apps/server/src/db/Database.ts`: artifact records expose `wall_slot` when set.
- `apps/server/src/sim/v21/V21Repository.ts`: slot loop uses the shared capacity.
- `apps/server/src/api/v21Routes.ts`: `GET /api/v1/world/art-wall`.
- `apps/web/src/lib/wallArt.ts`: slot poses for The Ruins, response parser and cap.
- `apps/web/src/scene/WallArtBoard.ts`: framed canvas drawings in 3D, with safe shape rendering and disposal.
- `apps/web/src/scene/TownScene.tsx`: attaches the board in `archive`, refreshes from API and on `wall_art_updated`.
- `apps/web/src/lib/developerDocs.ts`, `docs/API.md`: route documented (consistency tests).
- Tests: `apps/server/test/artWall.test.ts`, `apps/web/test/wallArt.test.ts`.
