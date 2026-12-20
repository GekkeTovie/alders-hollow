# Eindmeting Alder — nachtronde 20 december 2026 (stand 07:12 UTC)

Live: `https://alder.tovie.it.com`. Alle tijden UTC. Vergelijk met `nulmeting.md` (24 uur tot 20 december 02:03 UTC). Dit is de stand om 07:12 UTC; de harde stop is 10:00 CET (09:00 UTC). De eindstand om 09:00 UTC wordt hieronder aangevuld.

## 1. Brein en watcher (oorzaak en herstel)

- **Eerste storing (19 dec 20:00 UTC – 20 dec 04:15 UTC):** de LLM-endpoint was onbereikbaar omdat de busy-watcher het model stopte zodra ComfyUI (TRELLIS) luisterde. Om 04:15:52 UTC is de watcher aangepast naar VRAM-bewuste coexistentie; eerste geldige beslissingen weer om 04:26:44 UTC.
- **Tweede val (05:30–05:33 UTC):** ComfyUI startte opnieuw op en antwoordde niet op `/system_stats`; de watcher stopte Alder ("ComfyUI actief en VRAM niet meetbaar; Alder wijkt"). Watcher aangepast in `D:/inkling-llama/tools/llama_busy_watcher.py`: (1) ComfyUI-proces zonder open poort telt niet als druk, (2) de laatste VRAM-meting blijft 120 s geldig, (3) bij open poort maar geen antwoord krijgt Alder 300 s respijt. Alleen de watcher herstart; llama-server stond om 05:33:58 UTC weer op 8080/8081, tunnel 11435 HTTP 200. Daarna geen enkele stop meer; ComfyUI bleef bereikbaar (vrije VRAM ~19,8 GB bij controle om 06:34 UTC) en beide poorten bleven open.
- **Timeouts 06:30–06:33 UTC:** drie opeenvolgende `timeout` (60 s) tijdens een zware TRELLIS-meshjob; het brein-circuit ging 5 min open (`circuit_open` in `server.err.log`) en herstelde daarna zelf. Die periode bevat ook de enige `network_error` sinds herstel.

## 2. Wie kiest de acties

| Venster | small_model | queued | autopilot | fallback | totaal |
|---|---|---|---|---|---|
| 24 uur tot 02:03 UTC (nulmeting) | 288 (15,3%) | 663 (35,3%) | 596 (31,8%) | 330 (17,6%) | 1.877 |
| 03:13–04:26 UTC (na golf 2a, LLM nog down) | 0 | 18 (54,5%) | 11 (33,3%) | 4 (12,1%) | 33 |
| 04:26–07:12 UTC (na herstel, golf 2a–2k) | 67 (29,1%) | 79 (34,3%) | 59 (25,7%) | 25 (10,9%) | 230 |
| 06:00–07:12 UTC (na golf 2d–2h) | 29 (32,6%) | 27 (30,3%) | 25 (28,1%) | 8 (9,0%) | 89 |

Per uur sinds ontwaken:

| Uur UTC | totaal | small_model | queued | autopilot | fallback | fallback % |
|---|---|---|---|---|---|---|
| 04 | 84 | 24 | 35 | 19 | 6 | 7,1% |
| 05 | 90 | 14 | 35 | 26 | 15 | 16,7% |
| 06 | 80 | 26 | 24 | 22 | 8 | 10,0% |
| 07 (t/m 07:12) | 9 | 3 | 3 | 3 | 0 | 0,0% |

- **Effect golf 2a (autopilot alleen als vangnet):** het fallbackaandeel zakte van 17,6% in de nulmeting naar 10,9% over 04:26–07:12 UTC en 9,0% over 06:00–07:12 UTC. In het uur met de LLM-val (05 UTC) liep fallback tijdelijk op naar 16,7%.
- De eigen breinacties in 04:26–07:12 (67): `walk_to` 39, `study_interest` 18, `draw_in_atelier` 3, `rest_at_roost` 2, `inspect_inventory` 2, `draw_small_sketch` 2, `compose_small_song` 1.
- **Avondkeuzes:** in plaats van alleen rondlopen koos Alder zelf bibliotheekonderwerpen (18× `study_interest`), vijf tekeningen (artefacten 304–308, waarvan vier met `stamp` en één met `marker` als gekozen gereedschap) en één muziekstuk (artefact 303, glockenspiel, 58 bpm, G major pentatonic). Hij koos ook zelf het Atelier en Sound Corner op, en bleef daar meerdere rondes achter elkaar werken.

### LLM-uitkomsten sinds herstel (04:26–07:12 UTC)

| Uitkomst | Aantal |
|---|---|
| lookup_requested | 65 |
| accepted | 45 |
| invalid_output | 16 |
| no_valid_moves | 15 |
| repair_failed | 7 |
| timeout | 6 |
| drawing_plan_invalid | 5 |
| network_error | 1 |

- `no_valid_moves` komt vooral door onbekende props (`scrap_yard`, `museum_newsstand`, `sound_corner`) en "Alder is binnen" (walk_to/play_*/draw_* terwijl hij binnenstond). De indoor-hint (golf 2g) en het benoemde `hereActions` (golf 2f) hebben dat voor creatieve acties opgelost: sinds 06:23 UTC kwamen alle eigen muziek- en tekenacties door.
- `drawing_plan_invalid` (5) komt doordat het tekenplan van het kleine model op de tokenslimiet werd afgekapt (460, later 700); zie `eigen-creaties.md`. Golf 2k (07:01:52 UTC) verhoogt naar 1000 tokens en repareert afgekapte plannen; live nog niet door een nieuwe tekenpoging getest.

## 3. Bibliotheek en interesses (live)

- **24 onderwerpen gelezen** (`reads > 0`), samen **41 reads** op 65 entries. Nieuwe onderwerpen sinds 05:02 UTC: soap making, plant dyes, ropes and knots, pottery and kilns, the printing press, bird migration, spider silk, fossils and deep time, moon phases, iron gall ink, quiet practice, light and sound mapping, frog life cycle, potion lore, acoustic resonance.
- Meest herlezen: frog life cycle 6, potion lore 6, iron gall ink 2, quiet practice 2.
- `interests`: interest 68 (was 32), faded 29 (was 39), hobby 11, mastery 4. Totaal 112 rijen.
- `study_interest`-acties van het brein (bron `small_model`, payload `kind: interest_choice`, `source: library`): 18 sinds herstel, o.a. spider silk, iron gall ink, quiet practice, light and sound mapping, frog life cycle, potion lore, acoustic resonance.

## 4. Tekenen en muziek (eigen keuze, live bewijs)

Zie `eigen-creaties.md` voor de volledige tabellen en ruwe data.

- **Muziek:** artefact **303** `music_patch` "Sound patch: a small lullaby for the quiet hour", 06:23:04 UTC, actie **4673** `compose_small_song`, bron `small_model`, `llm_calls` 2730 accepted. Inhoud: glockenspiel, 58 bpm, G major pentatonic, sine, filter 2492 Hz, 12 noten. Eerdere eigen duetpoging (`with: "tik"`, glockenspiel, 70 bpm) werd afgewezen omdat Alder binnen stond; golf 2h geeft nu de hint dat `with` een tweede instrument moet zijn.
- **Tekenen:** artefacten **304–308**, alle vijf uit eigen `small_model`-acties (4708, 4710, 4712, 4714, 4717) in het Atelier: `Schets: owl (marker)`, `Schets: de moestuin na regen (stamp)`, `Schets: moon (stamp)`, `Schets: de piano in de klankhoek (stamp)`, `Schets: het offer-altaar (stamp)`. Daarna nog 309 (stipple), 310 (stamp) en **311** (stamp, 07:19:18 UTC, actie 4741 `ink_sketch`): 311 is het eerste artefact met een tekenplan van het model zelf (`planner: small_model`, 21 vormen).
- **Beperking (deels opgeheven):** de artefactinhoud van 304–308 is procedurele terugval (`planner: fallback`), omdat het tekenplan van het kleine model te groot was voor het schema. Golf 2k (`5f707ad`) herstelde afgekapte plannen; golf 2l (`86c67cd`, live 07:16:55 UTC) trimt `style` en `ops` op de schemagrenzen. Daarna leverde `llm_calls` 2776 voor het eerst een geaccepteerd `drawing_plan` (1341/1000 tokens). Artefact **311**, "Schets: a hinged rune that opens like a door (stamp)", 07:19:18 UTC, actie 4741 `ink_sketch`, bron `small_model`, heeft `planner: "small_model"` met 21 eigen vormen (`brush`, `pencil`, `ink`). Zie `eigen-creaties.md` en `screenshots/artwall-311-rune-stamp.png`.
- **Screenshots:** `screenshots/artwall-303-lullaby.png`, `sound-corner-artifact-303.png`, `artwall-304-owl-marker.png`, `artwall-306-moon-stamp.png`, `overview-world-night.png`, `log-soundcorner-308.png`.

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

Elke golf: typecheck 0, relevante tests groen (prompt/decision 50/50, daarna drawing 19/19), backup `pre-golf2*` in `backups-live/`, remote build en health `ok:true, ready:true`. TRELLIS-assets en `D:/trellis2` zijn niet aangeraakt.

## 6. Status lokaal en live

- Lokaal groen na golf 2k: `tsc --noEmit` 0, `drawing.test.ts` + `brainPrompt.test.ts` 19/19; daarvoor prompt/decision/llmTiers 50/50.
- Live: health `ok:true, ready:true, world_day:11` (07:01:52 UTC), llama 8080/8081 en tunnel 11435 bereikbaar, ComfyUI 8188 bereikbaar met ruime vrije VRAM.
- Livecheck `livecheck-nacht.mjs`: golf 2a 44/44; na golf 2c 43/44 met alleen de TRELLIS-404 op drie GLB's (niet onze fout).
