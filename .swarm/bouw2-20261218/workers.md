# Bouwsessie 2 — workers (wave 1)

| Worker | Slice | Started | Result | Overlap |
|---|---|---|---|---|
| roam | A: server free-roam (WorldEngine, Autopilot, Movement, DecisionWorker, PromptBuilder map) | 2026-12-18 | pending | parallel with library-core, glb |
| library-core | B foundation: interest-library.json, SQLite/FTS, InterestManager, ContextRetriever, richer character-core + sheet sync | 2026-12-18 | pending | parallel with roam, glb |
| glb | C: rigged Alder GLB via Blender headless, scene integration, tests, docs | 2026-12-18 | done | parallel with roam, library-core |

## Wave 1 results
- roam: done — shared schema/free-roam ids, DecisionWorker pass-through, PromptBuilder map+free-roam rule, WorldEngine pacing, Autopilot exploration; server 34 files/249 tests passed.
- library-core: done — interest-library.json (32 entries), SQLite/FTS interest kind + lookup, InterestManager suggest/discover, ContextRetriever i: refs, character-core sheet_version 2 (27 locked lines) + sync; 8 files/51 tests passed.
- glb: cancelled by user interrupt mid-run; partial files scripts/alder/build_alder_rig.py + apps/web/public/assets/alder/alder_rigged.glb exist, no scene integration yet → re-dispatched wave 2.

## Wave 2
| Worker | Slice | Started | Result | Overlap |
|---|---|---|---|---|
| interest-prompt | B wiring: prompt library suggestions + interest_choice schema/DecisionWorker/SleepConsolidator, budget re-check, tests | 2026-12-18 | done | parallel with glb-2 |
| glb-2 | C finish: verify/regenerate GLB, scene integration with fallback, tests, docs | 2026-12-18 | pending | parallel with interest-prompt |

## Wave 2 retry (after disconnect)
| Worker | Slice | Started | Result | Overlap |
|---|---|---|---|---|
| interest-prompt | B wiring: prompt library suggestions + interest_choice schema/DecisionWorker/SleepConsolidator, budget re-check, tests | 2026-12-18 | done | parallel with glb-2, limits-interiors |
| glb-2 | C finish: verify/regenerate GLB, scene integration with fallback, tests, docs | 2026-12-18 | done | parallel with interest-prompt, limits-interiors |
| limits-interiors | Extra: crafting/stock limits with full message, guaranteed interior visits, living character-core sheet update (v3) | 2026-12-18 | done | parallel with interest-prompt, glb-2 |

## Hoofdagent afronding
- Promptbudget met volledige rijkere sheet (27 compacte regels), compacte map (locaties/waypoints/props), 4 bibliotheekkandidaten; gemeten 2141 tokens op enginecontext (<2200).
- Autopilot: binnen prop-interacties + exit; expliciete breinbeslissing verdringt nog niet gestarte fallback/autopilot-zetten; recent_moves nieuwste-eerst (max 5).
- Interesses, maaklimieten en interieurbezoek gekoppeld in PromptBuilder, DecisionWorker, WorldEngine en InventoryEngine; karakterkaart live via sheet_version 3 + initLockedSheet-sync.
