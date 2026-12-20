# Nulmeting Alder — nachtronde 20 december 2026 (Golf 1)

Alle tijden zijn UTC. Live: `https://alder.tovie.it.com`, database gelezen met `sqlite3 -readonly` op de VPS. Volledige ruwe data: `db-baseline-0203.txt` (02:03 UTC) en `trace.jsonl` (live API-trace, 45 s interval).

## Venster

- **Basislijn database:** 20 december 2026 02:03 UTC, over de 24 uur ervoor (`action_log`, `llm_calls`, `interests`, `artifacts`, `hobby_skills`).
- **Live trace:** 02:02–03:00 UTC, 21 metingen; Alder sliep de hele periode in The Roost (1 actie, 1 gedachte). Wereldklok liep van minuut 603,8 naar 779,6 (3 wereldminuten per echte minuut), dus hij wordt rond 04:00 UTC / 05:00 CET wakker.

## Behoeften (7)

| Moment | rest | curiosity | social | expression | quiet | food | stimulation |
|---|---|---|---|---|---|---|---|
| 02:03 UTC (ontwaken uit slaap) | 1,00 | 0,75 | 0,54 | 0,78 | 0,87 | 0,64 | 0,82 |
| 03:00 UTC (nog slapend) | 1,00 | 0,08 | 0,05 | 0,23 | 0,50 | 0,21 | 0,33 |

Tijdens slaap lopen nieuwsgierigheid, sociaal, expressie, eten en stimulatie sterk terug; bij ontwaken zijn die tekorten het startpunt van zijn eerste keuzes.

## Wie kiest de acties (24 uur tot 02:03 UTC)

| Bron | Acties | Aandeel |
|---|---|---|
| small_model (het brein) | 288 | 15,3% |
| queued (uitgevoerde plannen van het brein) | 663 | 35,3% |
| autopilot (idle_micro / tempo-rust) | 596 | 31,8% |
| fallback (autopiloot na mislukte breinronde) | 330 | 17,6% |
| **totaal** | **1.877** | 100% |

- **Autopilot** is bijna volledig `idle_micro` (596 van 600): de tempobudget-regel van 5 acties per uur zet na elke actie een rustpauze neer.
- **Fallback** (330) bestaat vooral uit `interact_with_prop` 105, `exit_building` 89, `walk_to` 55, `enter_building` 23, `browse_stall` 5, `collect_scrap` 5, `craft_at_station` 5, `gather_herbs` 5, `collect_leaf` 4, `eat_snack` 4.
- **Queued** is het meerstappenplan van het brein zelf (lopen → binnengaan → prop gebruiken), geen vreemde routine.

## LLM-uitkomsten (24 uur)

accepted 207, lookup_requested 269, invalid_output 135, network_error 96, repair_failed 65, no_valid_moves 43, help_reaction 2, http_error 1.

**Diagnose:** 135 + 65 + 43 = 243 breinrondes leverden geen geldige zet; met 96 netwerkfouten zijn dat 339 mislukte rondes tegenover 207 geaccepteerde. Daardoor neemt de fallback-autopiloot 330 acties per etmaal over. Daarnaast vervangt `DecisionWorker.mapMove` een onbekende actie stil door de vaste standaardactie van de huidige plek (`safeActionFor`), en zet het tempobudget na 5 acties per uur `idle_micro` neer. Het brein kiest dus wel zelf doel en plek, maar de uitvoering valt te vaak terug op vaste patronen.

## Skills en artefacten

- **Hobby-skills (xp):** crafting 50, inspect inventory 50, idle micro 40, interior work 38, alchemy 34, sound experiments 24, drawing 20, code alchemy 20, study interest 20, sell item 20, study 18, visitor notes 12, eat snack 12, market 12, phone calls 10, gather herbs 10, help tik 10, scavenging 10, astronomy 10, garden 10, boundaries 10, rest 10, quiet observation 10, pond 4, gather wood/ore 4, smith item 4, collect dew 4, collect scrap 8, collect leaf 8, gather pond materials 6, speak aloud 2, reading 2, help gift/task/company 2, draw blueprint 2, glyphs and signs 2.
- **Artefacten totaal:** drawing 107, music_patch 93, code 85, diary 7, compass 7. In de laatste 2 dagen: drawing 23, music_patch 50, code 37, diary 5, compass 5.
- **Laatste tekening:** 19 december 2026 22:25 UTC. Laatste muziekpatch: 19 december 2026 20:48 UTC.

## Interesses en onderwerpen

- **Interesses:** 81 rijen: mastery 4 (inspect inventory 9,9; crafting 8,39; idle micro 8,0; interior work 7,66), hobby 6 (alchemy 6,0; sell item 4,58; visitor notes 3,9; study 3,66; gather herbs 3,08; study interest 3,0), interest 32, faded 39.
- **Faded met momentum 0:** drawing, small drawings, small instruments, sound experiments, astronomy, cartography, calligraphy, riddles, quiet practice, owl natural history, paper folds, herbarium, early computing, bookbinding, tea and infusions, potion lore, lantern making, fermentation, astronomy instruments, monument folklore, live-coded music, pond, garden, reading, boundaries, rest, quiet observation, scavenging, code alchemy, help gift/task/company, bezoekers, klank, piano, tekenen, code, rust.
- **Interessebibliotheek vóór deze ronde:** 34 entries, allemaal Hollow-onderwerpen, elk met samenvatting + detail, zonder losse basisfeiten en zonder gebruiksteller.
- **Nieuwe onderwerpen:** geen. Onderwerpen die hij nu nog niet kent, worden niet aangeboden.

## Maker en verzoeken

- `maker_requests`: 1 pending, 1 granted (contract 5/2).
- Gevraagd maar niet gedaan: 243 mislukte breinrondes en 330 fallbackacties; geen open maker-verzoeken gevonden buiten de bestaande wachtrij.

## Wat Golf 2 verandert (kleinste echte wijziging)

1. **Tekenen:** tekenschema uitgebreid met `stamp` (14 symbolen: moon, star, owl, leaf, door, rune, lantern, wave, spiral, feather, mushroom, bridge, book, note) en twee penselen `marker` en `stipple`; compacte promptregel; bestaande validatie en terugval blijven.
2. **Muziek:** `play_<instrument>` en `compose_small_song`/`record_melody` krijgen parameters (`instrument`, `with`, `bpm`, `mood`, `motif`, `idea`), 7 instrumenten, duet-lagen, variatie en anti-repetitie; de speler ziet en hoort de lagen in de artefactviewer. Autopiloot-oefening maakt geen artefact, een eigen keuze van het brein wel.
3. **Bibliotheek:** 31 nieuwe Engelse onderwerpen met elk 7 korte, ware feiten (217 feiten) in `apps/server/config/base-library.json`; geseed in `interest_library` (65 entries totaal), feiten in `knowledge_fts` (`Facts:`), alleen op te halen via `lookup i:<id>`. Gebruiksteller `reads` + `last_read_at` in de database. Observaties (retrieval-feiten, nearby props, bezoekersbriefjes) geven momentum via `InterestManager.observe`; nieuwe onderwerpen staan vooraan in de kandidatenlijst; lookup en keuze tellen als gebruik.
4. **Promptbudget:** nieuwe regels zijn gecompenseerd door de actiegids en schematekst compacter te maken; het routinebudget blijft onder 2200 tokens.

## Golf 1 resultaat (lokaal en live)

- Lokaal: shared 47/47, web 181/181, server 405/405 (60 bestanden), `pnpm -r typecheck` 0, `pnpm -r build` 0.
- Commit `fbe2fdf` (auteur GekkeTovie).
- Live deploy 20 december 2026 03:00 UTC met backup `alders-hollow-20261220-035337-pre-nacht.db` en `src-20261220-035337-pre-nacht.tar.gz`; remote builds groen; health `ok:true, ready:true, world_day:10`.
- Live database na deploy: `interest_library` 65 rijen, 31 met feiten, 217 feiten totaal; `honeybees` 7 feiten, `reads` 0; `knowledge_fts` 192 rijen, 65 interest, 31 met `Facts:`; `knowledge_fts_version` 3.
