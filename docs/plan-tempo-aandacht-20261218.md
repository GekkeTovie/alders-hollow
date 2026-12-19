# Tempo, aandacht en leerlijn voor Alder (18 december 2026)

> **Let op (19 december 2026):** dit is een gedateerd plan-snapshot. De wereldklok loopt inmiddels 3× (8 echte uren per werelddag, `day_length_sec: 28800`, slaap 09:00–16:00 wereldtijd) en is niet gelijk aan Europe/Amsterdam; `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers` zijn weer actieve pagina's en alleen `/facts` redirect naar `/`. Zie `README.md` en `BLUEPRINT.md` voor de actuele stand.

## Doel

Alder werkt langzamer, krijgt echte pauzes en rust, en kiest één ding tegelijk.
Daarnaast leert hij kleine tekeningen maken (zoals Pino) en kleine nummers op
instrumenten in de Sound Corner. De kennisbank is een leerlijn geworden.

## Reframe

- **Subjectieve tijd:** acties hebben een duur en een tempo, niet alleen een logregel.
- **Tempobudget per actie:** elke actiecategorie heeft een ondergrens in seconden.
- **Idlemicrogedrag:** tussen acties kijkt, luistert en ademt Alder even.
- **Aandachtsselectie:** één focus per cyclus; de rest wacht.
- **Affordances (Gibson):** de wereld biedt concrete teken- en muziekplekken aan.
- **Self-efficacy (Bandura):** Alder weet dat hij kleine tekeningen en nummers kan maken.
- **Behoeftegestuurd gedrag (utility AI):** tempo en rust sturen de keuze, zonder vaste routine.
- **Open creatieve sandbox:** atelier en muziekhoek zijn uitbreidbaar met nieuwe props en acties.
- **Emergent verhaal:** kleine momenten en pauzes komen in het dagboek en de actielogs.
- **Generatieve muziek:** instrumenten hebben eigen toon, motieven en kleine nummers.
- **Leerlijn/curriculum:** tekenspoor en muziekspoor met stages, artefacten en XP.
- **Extensieseams:** twee maanden uitbreidbaar via vaste seams en aparte configs.

## Temporegelaar

- Config: `apps/server/config/pacing.json`.
- Twee profielen: `steady` en `attentive`; actief profiel is `attentive`.
- Per categorie een ondergrens (seconden): rust 45, tekenen 60, muziek 55, code 55,
  observeren 20, sociaal 15, ambacht 20, zorg 12, lopen 4, inventaris 8, overig 8.
- Na elke gewone actie volgt een pauze (`doing.mode = "pause"`), gevuld met
  deterministisch idlemicrogedrag. Hulpacties slaan de pauze over.
- Na het tempobudget volgt een rustpauze (`rest_pause_sec`).
- Implementatie: `packages/shared/src/pacing.ts`,
  `apps/server/src/sim/TempoController.ts`, integratie in
  `apps/server/src/sim/WorldEngine.ts`.

## Bewijs uit de trace

Bron: `docs/evidence/live-actions.json` (2297 live actielogs).
Replay: `pnpm --filter @alders-hollow/server exec tsx src/scripts/tempoTrace.ts ../../docs/evidence/live-actions.json ../../docs/evidence`.

| variant | acties | acties/uur | mediaan gat (s) | p10 gat (s) | pauzes | rust | rustshare | aandachtshare | tempo_score |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| live baseline | 2297 | 52.53 | 44.03 | 5 | 0 | 165 | 0.07 | 0.36 | 0.15 |
| steady | 2297 | 51.6 | 35 | 35 | 2297 | 2458 | 1 | 0.36 | 0.64 |
| attentive | 2297 | 41.12 | 50 | 50 | 2297 | 2459 | 1 | 0.36 | 0.67 |

Gekozen: **attentive**. Het verlaagt acties per uur van 52,53 naar 41,12, verhoogt
het mediane gat van 44 naar 50 seconden en voegt 2297 pauzes toe waar de live
baseline er nul had. `steady` is als alternatief bewaard in `pacing.json`.

## Tekenen en muziek

- Tekenspoor: `draw_small_sketch`, `ink_sketch`, `mix_pigment`,
  `study_small_detail`, `sign_drawing`.
- Muziekspoor: `play_kalimba`, `play_glockenspiel`, `play_handpan`,
  `play_ocarina`, `play_frame_drum`, `compose_small_song`, `record_melody`,
  `tune_instrument`.
- Props: `atelier_drawing_table`, `atelier_pigment_shelf`,
  `sound_instrument_shelf`, `sound_composition_desk`.
- `ArtifactGenerator` maakt kleine motieven per instrument en titels met
  materiaal/grootte.
- Leerlijn: `apps/server/config/learning-path.json`,
  `apps/server/src/brain/LearningPathManager.ts`,
  `GET /api/v1/learning`.
- Alder kent zijn kunnen via `character-core.json` (sheet_version 5) en de
  promptregels in `PromptBuilder.ts`.

## API

- `GET /api/v1/learning` geeft sporen, huidige stage, artefacten, XP en volgende guidance.
- `GET /api/v1/now` bevat `tempo` (profiel, budget, rust) en
  `doing.mode`, `doing.pace`, `doing.micro`.

## Open punten

- Smaakkeuzes (hoe lang een pauze voelt, hoeveel microgedrag zichtbaar is in de UI)
  liggen bij Merlijn.
- De productie-LLM-tikken zijn nog niet opnieuw gemeten na invoering van pauzes;
  de trace meet temporekening, niet de LLM-kosten per dag.
- Nieuwe instrumenten toevoegen kan via `pacing.json`, `learning-path.json`,
  `town-layout.json`, `interiors/sound_corner.json` en `ArtifactGenerator.ts`.
