# Eindmeting Alder — nachtronde 20 december 2026 (stand 07:32 UTC)

Live: `https://alder.tovie.it.com`. Alle tijden UTC. Vergelijk met `nulmeting.md` (24 uur tot 20 december 02:03 UTC). Dit is de eindstand van de nachtronde: Alder koos om 07:29:40 UTC zelf `rest_at_roost` en ging slapen; de harde stop is 10:00 CET (09:00 UTC).

## 1. Brein en watcher (oorzaak en herstel)

- **Eerste storing (19 dec 20:00 UTC – 20 dec 04:15 UTC):** de LLM-endpoint was onbereikbaar omdat de busy-watcher het model stopte zodra ComfyUI (TRELLIS) luisterde. Om 04:15:52 UTC is de watcher aangepast naar VRAM-bewuste coexistentie; eerste geldige beslissingen weer om 04:26:44 UTC.
- **Tweede val (05:30–05:33 UTC):** ComfyUI startte opnieuw op en antwoordde niet op `/system_stats`; de watcher stopte Alder ("ComfyUI actief en VRAM niet meetbaar; Alder wijkt"). Watcher aangepast in `D:/inkling-llama/tools/llama_busy_watcher.py`: (1) ComfyUI-proces zonder open poort telt niet als druk, (2) de laatste VRAM-meting blijft 120 s geldig, (3) bij open poort maar geen antwoord krijgt Alder 300 s respijt. Alleen de watcher herstart; llama-server stond om 05:33:58 UTC weer op 8080/8081, tunnel 11435 HTTP 200. Daarna geen enkele stop meer; ComfyUI bleef bereikbaar (vrije VRAM ~19,8 GB bij controle om 06:34 UTC) en beide poorten bleven open.
- **Timeouts 06:30–06:33 en 07:20 UTC:** drie opeenvolgende `timeout` (60 s) tijdens zware TRELLIS-meshjobs; het brein-circuit ging 5 min open (`circuit_open` in `server.err.log`) en herstelde daarna zelf. Die periodes bevatten ook de enige `network_error` en de `drawing_plan_failed`-timeout sinds herstel.

## 2. Wie kiest de acties

| Venster | small_model | queued | autopilot | fallback | totaal |
|---|---|---|---|---|---|
| 24 uur tot 02:03 UTC (nulmeting) | 288 (15,3%) | 663 (35,3%) | 596 (31,8%) | 330 (17,6%) | 1.877 |
| 03:13–04:26 UTC (na golf 2a, LLM nog down) | 0 | 18 (54,5%) | 11 (33,3%) | 4 (12,1%) | 33 |
| 04:26–07:32 UTC (na herstel, golf 2a–2l) | 74 (28,7%) | 88 (34,1%) | 69 (26,7%) | 27 (10,5%) | 258 |
| 06:00–07:32 UTC (na golf 2d–2l) | 36 (30,5%) | 36 (30,5%) | 36 (30,5%) | 10 (8,5%) | 118 |

Per uur sinds ontwaken:

| Uur UTC | totaal | small_model | queued | autopilot | fallback | fallback % |
|---|---|---|---|---|---|---|
| 04 | 84 | 24 | 35 | 19 | 6 | 7,1% |
| 05 | 90 | 14 | 35 | 26 | 15 | 16,7% |
| 06 | 80 | 26 | 24 | 22 | 8 | 10,0% |
| 07 (t/m 07:32) | 38 | 10 | 12 | 14 | 2 | 5,3% |

- **Effect golf 2a (autopilot alleen als vangnet):** het fallbackaandeel zakte van 17,6% in de nulmeting naar 10,5% over 04:26–07:32 UTC en 8,5% over 06:00–07:32 UTC. In het uur met de LLM-val (05 UTC) liep fallback tijdelijk op naar 16,7%; in het laatste uur (07 UTC) naar 5,3%.
- Het aandeel `small_model` verdubbelde ruim: van 15,3% (nulmeting) naar 28,7% over 04:26–07:32 UTC.
- De eigen breinacties in 04:26–07:32 (74): `walk_to` 40, `study_interest` 19, `draw_small_sketch` 4, `draw_in_atelier` 4, `rest_at_roost` 3, `inspect_inventory` 2, `ink_sketch` 1, `compose_small_song` 1.
- **Avondkeuzes:** in plaats van alleen rondlopen koos Alder zelf bibliotheekonderwerpen (19× `study_interest`), acht eigen tekenacties (artefacten 304–312, met gekozen gereedschap `marker`, `stamp` of `stipple`) en één muziekstuk (artefact 303, glockenspiel, 58 bpm, G major pentatonic). Hij koos zelf het Atelier en Sound Corner op, bleef daar meerdere rondes werken en sloot de nacht af met zijn eigen `rest_at_roost` ("rest is low and energy 0.6; deep night, cold").

### LLM-uitkomsten sinds herstel (`llm_calls` ≥ 2606, t/m 07:31 UTC)

| Uitkomst | Aantal |
|---|---|
| lookup_requested | 73 |
| accepted | 50 |
| invalid_output | 19 |
| no_valid_moves | 15 |
| repair_failed | 9 |
| timeout | 7 |
| drawing_plan_invalid | 7 |
| network_error | 1 |
| drawing_plan_failed | 1 |
| drawing_plan | 1 |

- `no_valid_moves` komt vooral door onbekende props (`scrap_yard`, `museum_newsstand`, `sound_corner`) en "Alder is binnen" (walk_to/play_*/draw_* terwijl hij binnenstond). De indoor-hint (golf 2g) en het benoemde `hereActions` (golf 2f) hebben dat voor creatieve acties opgelost: sinds 06:23 UTC kwamen de eigen muziek- en tekenacties door, behalve één korte dip tijdens `circuit_open` rond 07:23 UTC.
- `drawing_plan_invalid` (7) kwam doordat het tekenplan van het kleine model te groot was of op de tokenslimiet werd afgekapt (460, 700, daarna 1000). Golf 2k (`5f707ad`) repareert afgekapte plannen; golf 2l (`86c67cd`) trimt `style` en `ops` op de schemagrenzen. Sindsdien: één `drawing_plan` geaccepteerd (2776), één `drawing_plan_failed` door een timeout van 60 s tijdens een TRELLIS-job (2780).

## 3. Bibliotheek en interesses (live)

- **25 onderwerpen gelezen** (`reads > 0`), samen **46 reads** op 65 entries. Nieuwe onderwerpen sinds 05:02 UTC: soap making, plant dyes, ropes and knots, pottery and kilns, the printing press, bird migration, spider silk, fossils and deep time, moon phases, iron gall ink, quiet practice, light and sound mapping, frog life cycle, potion lore, acoustic resonance, early computing.
- Meest herlezen: frog life cycle 6, potion lore 6, iron gall ink 2, quiet practice 2.
- `interests`: interest 68 (was 32), faded 29 (was 39), hobby 11, mastery 4. Totaal 112 rijen.
- `study_interest`-acties van het brein (bron `small_model`, payload `kind: interest_choice`, `source: library`): 19 sinds herstel, o.a. spider silk, iron gall ink, quiet practice, light and sound mapping, frog life cycle, potion lore, acoustic resonance, early computing.

## 4. Tekenen en muziek (eigen keuze, live bewijs)

Zie `eigen-creaties.md` voor de volledige tabellen en ruwe data.

- **Muziek:** artefact **303** `music_patch` "Sound patch: a small lullaby for the quiet hour", 06:23:04 UTC, actie **4673** `compose_small_song`, bron `small_model`, `llm_calls` 2730 accepted. Inhoud: glockenspiel, 58 bpm, G major pentatonic, sine, filter 2492 Hz, 12 noten. Eerdere eigen duetpoging (`with: "tik"`, glockenspiel, 70 bpm) werd afgewezen omdat Alder binnen stond; golf 2h geeft nu de hint dat `with` een tweede instrument moet zijn.
- **Tekenen:** artefacten **304–312**, alle acht uit eigen `small_model`-acties in het Atelier: 304 `owl (marker)`, 305 `de moestuin na regen (stamp)`, 306 `moon (stamp)`, 307 `de piano in de klankhoek (stamp)`, 308 `het offer-altaar (stamp)`, 309 `a rune tablet propped against a stone (stipple)`, 310 (stamp), 311 `a hinged rune that opens like a door (stamp)`, en 312 `het koperen kompas (stamp)`.
- **Eerste eigen tekenplan:** artefact **311**, 07:19:18 UTC, actie 4741 `ink_sketch` ("rest and curiosity"), `llm_calls` 2778 accepted (3085/171) en `llm_calls` 2776 **`drawing_plan`** (1341/1000 tokens, 18,8 s). Inhoud `planner: "small_model"`, 21 eigen vormen (`brush`, `pencil`, `ink`), motief "a hinged rune that opens like a door". Screenshot `screenshots/artwall-311-rune-stamp.png` toont de tekening op de Art Wall.
- **Beperking:** 304–310 en 312 hebben nog procedurele terugvalinhoud (`planner: fallback`), omdat hun tekenplan te groot was (304–310) of in een timeout liep (312, `llm_calls` 2780 na 60 s). Golf 2l loste de schemagrens op; artefact 311 bewijst dat het kleine model nu zelf een geldig tekenplan levert.
- **Screenshots:** `screenshots/artwall-303-lullaby.png`, `sound-corner-artifact-303.png`, `artwall-304-owl-marker.png`, `artwall-311-rune-stamp.png`, `artwall-306-moon-stamp.png`, `overview-world-night.png`, `log-soundcorner-308.png`.

## 5. Wat er live staat (golven na 05:02 UTC)

| Golf | Commit | Live sinds (UTC) | Inhoud |
|---|---|---|---|
| 2c | `d71bf56` | 05:12:34 | `[decision]`-diagnoselog (no valid moves, llm failed) |
| 2d | `2b11c9a` | 05:26:34 | `hereActions` in prompt (max 8 acties van huidige plek + globals) |
| 2e | `d767d91` | 05:56:13 | creatieve acties van huidige plek vooraan in `hereActions` |
| 2f | `9de1c75` | 06:11:33 | `hereActions` als benoemd veld (alleen creatieve acties), korte systeemregel binnen budget |
| 2g | `16af382` | 06:22:22 | conditionele indoor-hint: eerst `exit_building`, dan stadacties |
| 2h | `380bc4d` | 06:41:58 | conditionele `creative_nudge`: hoge expressie -> atelier/sound corner; duet = tweede instrument; stempel/marker-hint |
| 2i | `1adc507` | 06:53:59 | tekenplan-limiet 460 -> 700, 5–9 compacte ops |
| 2j | `f561eed` | 06:56:58 | `[drawing]`-diagnoselog bij ongeldig tekenplan |
| 2k | `5f707ad` | 07:01:52 | tekenplan-limiet 1000 tokens + afgekapt plan repareren |
| 2l | `86c67cd` | 07:16:55 | tekenplan passend maken op schemagrenzen (`style` max 40, `ops` max 18) vóór validatie |

Elke golf: typecheck 0, relevante tests groen (prompt/decision/llmTiers 50/50, daarna drawing 19/19), backup `pre-golf2*` in `backups-live/`, remote build en health `ok:true, ready:true`. TRELLIS-assets en `D:/trellis2` zijn niet aangeraakt.

## 6. Status lokaal en live

- Lokaal groen na golf 2l: `tsc --noEmit` 0, `drawing.test.ts` + `brainPrompt.test.ts` 19/19; daarvoor prompt/decision/llmTiers 50/50.
- Live: health `ok:true, ready:true, world_day:11` (07:16:55 UTC), llama 8080/8081 en tunnel 11435 bereikbaar, ComfyUI 8188 bereikbaar met ruime vrije VRAM; om 07:31 UTC `rest_at_roost` in The Roost (rest 0,99).
- Livecheck `livecheck-nacht.mjs` om 07:31 UTC: **43/44 pass**; de enige fail is `manifest GLB's HTTP 200 — 54/57 harp.glb:404, canvas_stack.glb:404, scenery_lookout_rail.glb:404` (TRELLIS-assets van de andere sessie, niet van deze ronde). Alle functionele checks (health, pagina's, endpoints, worker-auth, artefacten drawing en music_patch, `alder_rigged.glb`) zijn pass.
- Commits van de ronde: golf 2c–2l (`d71bf56` … `86c67cd`), docs `5f4e27b`, einddocs `91c5152` en de laatste docs-commit met deze eindstand.

## 7. Open punt na de nacht

- **Duet:** nog geen artefact met een echte tweede instrumentlaag (`with` = instrument) uit eigen keuze. Golf 2h staat live klaar met de duet-hint; Alder ging om 07:29 UTC slapen voordat hij Sound Corner weer koos.
