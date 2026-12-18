# Extensieseams voor twee maanden (december 2026 - februari 2027)

De wereld blijft uitbreidbaar zonder Alder weer te laten haasten. Elke seam is
een klein, los configureerbaar punt met een eigen test of verificatie.

## 1. Temposeam

- `apps/server/config/pacing.json` bevat profielen, categorie-minima en
  idlemicrogedrag. Nieuwe profielen of categorieën toevoegen kan zonder
  engine-code.
- Nieuwe acties krijgen een categorie in `action_categories`; zonder categorie
  valt de engine terug op `default`.
- Bewaking: `tempo.test.ts` en de trace (`tempoTrace.ts`) moeten laten zien dat
  acties/uur en pauzes niet terugvallen naar de oude baseline.

## 2. Tekenseam (Pino-stijl)

- Nieuwe tekenacties en props in `town-layout.json`, `interiors/atelier.json`
  en de actiegids in `PromptBuilder.ts`.
- `ArtifactGenerator.ts` heeft `SMALL_MOTIF_POOL` en materiaal-/grootte-opties.
- Nieuwe oefening toevoegen: actie in `available_actions`, categorie
  `creative_drawing`, stage in `learning-path.json`.

## 3. Muziekseam

- Instrumenten staan als eigen acties in `town-layout.json` en
  `interiors/sound_corner.json`.
- `ArtifactGenerator.ts` heeft een instrument-specifieke toon en motieven.
- Nieuwe instrumenten: config + actie + `DecisionWorker`/`SleepConsolidator`
  creatieve lijsten + eventueel 3D-prop in de web-scene.

## 4. Leerlijnseam

- `apps/server/config/learning-path.json` beschrijft sporen, stages,
  artefactdoelen en XP.
- `LearningPathManager.ts` telt artefacten en geeft de volgende guidance.
- Nieuwe stage toevoegen is config-only; de prompt krijgt een compacte regel
  (`learning_path`) en `/api/v1/learning` toont de volledige leerlijn.

## 5. Wereld- en interieurseam

- `town-layout.json`, `building-interiors.json` en `interiors/*.json` zijn de
  bron voor locaties, props en interactiepunten.
- Nieuwe prop: id, model, bounds en interactiepunt; test via
  `interiors.test.ts` en `world-graph.test.ts`.

## 6. Kennis- en breinseam

- `character-core.json` (sheet) en `interest-library.json` voeden self-efficacy,
  affordances en interesses.
- `PromptBuilder.fitBudget` houdt de routine onder 2200 tokens; nieuwe velden
  moeten eerst verwijderbaar zijn of compact blijven.

## 7. Verificatieritme per golf

1. `pnpm --filter @alders-hollow/shared build`
2. `pnpm --filter @alders-hollow/server typecheck`
3. `pnpm --filter @alders-hollow/server exec vitest run test/tempo.test.ts test/brainPrompt.test.ts test/interiors.test.ts`
4. Na een golf: volledige server-suite solo, daarna shared/web.
5. Trace opnieuw draaien en `tempo_score` vergelijken met de baseline.

## 8. Twee maanden uitbreiding

- **Week 1-2:** smaakkeuze profiel en UI-presentatie van pauzes/microgedrag.
- **Week 3-4:** extra kleine tekeningen en materialen; eerste muziekstukken.
- **Week 5-6:** nieuwe instrumenten en stages in de leerlijn.
- **Week 7-8:** nieuwe locaties/props via dezelfde seams, met trace-bewaking.
