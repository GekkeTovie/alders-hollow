# Site-controle en World-rework — 19 december 2026

> **Historisch auditdocument (stand 19 december 2026).** Dit verslag is archief. De stand van 21 december 2026 staat in `BLUEPRINT.md` §34: 59 GLB's en 59 manifestentries, `building_smithy.glb` bestaat, en `/admin` heeft 17 bronnen. De beslissingen hieronder zijn bijgewerkt met hun status van 21 december 2026.

Meting live op https://alder.tovie.it.com (19 december 2026, 15:11–15:16 UTC).
Waarheid voor de wereldklok: `apps/server/config/character-core.json` (`day_length_sec: 28800` = 3×, 8 echte uren per werelddag, slaap 09:00–16:00 wereldtijd, wakker 16:00–09:00) en live `/api/v1/now` (`world.time_scale: 3`). De wereldklok is een eigen wereldtijd en loopt niet 1:1 met Europe/Amsterdam.

## Controlematrix per pagina

| Route | Live HTTP | Navigatie | Bron van waarheid | Vers | Bijzonderheden |
|---|---|---|---|---|---|
| `/` World | 200 | eigen UI (header/footer verborgen op `/`) | `/api/v1/now`, `/api/v1/feed`, WS `/ws/world`, v21-endpoints | live; 15 s/WS | First-person 3D; HUD toont klok, actie + percentage, needs, gedachten/spraak, log, menu's. Menu linkt nu alle pagina's. |
| `/brain` Brain MRI | 200 | header + footer | `/api/v1/brain/mri` (8 s poll + `brain_mri_tick`) | live | Memory-partities komen overeen met de API. |
| `/memories` Memories | 200 | header + footer | `/api/v1/brain/mri` | live | Link naar `/brain` werkt. |
| `/wants` Wants | 200 | header + footer | `/api/v1/wants`, `POST /api/v1/admin/wants/:id` | live, 15 s | Beslissing door Maker werkt via dezelfde API. |
| `/bounties` Bounties | 200 | header + footer | `/api/v1/bounties`, `POST /api/v1/bounties/:id/submit` | live, 15 s | Live `items: []`; de nullen en lege staat zijn echte data. |
| `/admin` Admin | 200 | header + footer | 13 publieke API-endpoints (stand 19 dec; sinds 20 december **17 bronnen**) | live | Alle 13 paden bestonden; 9 ankers. Nu 17 bronnen in `SOURCES` (`crafting`, `economy`, `world/layout`, `world/space` toegevoegd); zie `BLUEPRINT.md` §34. |
| `/developers` Developers | 200 | header + footer | `/api/v1/health` + statische docs | live | Ankers bestaan; methoden en paden gecorrigeerd (wants, bounties, crafting/economy, events). |
| `/facts` | 307 → `/` | niet in nav | redirect | n/a | Bewust doorverwezen. |
| `/models`, `/altar`, `/offer`, onbekend | 404 | niet gelinkt | n/a | n/a | Geen dode links gevonden. |

## Overgenomen van Bouwsessie 1 (live 16:38 CET)

De live drawing-pad/interieursbestanden (`drawing.ts`, `DrawingPlanner`, `DrawingOps`, `DrawingPad`, `ArtifactViewer`, nieuwe interieur-GLB's en hun `drawing.test.ts`) zijn overgenomen in `site-rework-20261219`. Daarbij gefixt: in de Roost maakten de decor-kist (crate_corner) en het vat de hoek linksachter de schrijftafel onbereikbaar. De kist staat nu op `[3.0, 0, -2.6]` en het vat op de oude plek `[-4, 0, -1.4]`; de route naar de hoek en alle interactiepunten zijn weer vrij. `v21FreeMovement.test.ts`, `interiors.test.ts`, `interiorPortal.test.ts`, `v21InteriorsZones.test.ts`, `freeRoamV2.test.ts` en `drawing.test.ts` slagen daarna.

Header en footer gebruiken dezelfde zeven links in dezelfde volgorde. Geen Nederlandse UI-teksten gevonden in de pagina's; `pacing.json` had Nederlandse labels in de HUD (nu Engels). De WebGL-fallback en de HUD blijven werken zonder 3D.

## Opgeloste tegenstrijdigheden

- **Klok:** README, BLUEPRINT, API.md, DEPLOYMENT.md, HELP-EN-WERELD.md, MODEL-KEUZE.md en oudere plannen spraken over 1:1 Europe/Amsterdam, `day_length_sec: 86400`, waken om 15:00 en slapen 08:00–15:00. Nu overal 3×, 8 echte uren per werelddag, slapen 09:00–16:00, wakker 16:00–09:00. HUD, `/developers`, Facts-paneel en docs zeggen hetzelfde.
- **Routes:** docs beweerden dat `/brain` en `/memories` doorverwezen naar `/`; het zijn volwaardige pagina's. Alleen `/facts` redirect. World-menu en panelen linken nu alle zes andere pagina's.
- **API-docs:** `PATCH /api/v1/admin/wants/:id` → `POST`; `POST /api/v1/bounties/:id/submissions` → `POST /api/v1/bounties/:id/submit`; crafting/economy gesplitst; WS-event `inventory_tick` → `inventory_updated`; events aangevuld (`help_completed`, `action_toast`).
- **Engelse UI:** `pacing.json` labels en omschrijvingen vertaald; laadtekst in `TownViewport` en joystick-hint Engels; log toont "World time" in plaats van "local time".
- **Footer:** "the brain lives locally" vervangen door "runs at 1 Hz on the server".
- **World HUD:** volledige visuele rework volgens Hallmark/frontend-design (donker glas, warme rand, serif koppen, geen opgelegde uppercase-eyebrows). Behoudt first person, WASD, drag-look, E, rechtsklik-menu, C/1/2/3, F, M, H, bubbels, log, mini-map, intervallen, percentages, Engels, WebGL-fallback en 390 px.

## Beslissingen uit deze audit — status op 21 december 2026

1. **Klok 3× of 1:1? — afgedaan, blijft 3×.** Code, API, HUD, docs en tests staan op 3× (8 echte uren per werelddag); live `/api/v1/now` geeft `time_scale: 3`. Terug naar 1:1 zou een nieuw productbesluit van Merlijn zijn.
2. **Paginatitels — afgedaan.** Elke pagina heeft sinds de latere ronde een eigen browsertitel (gemeten in de review van 21 december 2026).
3. **Admin-bronnen — afgedaan.** `/admin` toont nu 17 bronnen in `SOURCES` (`apps/web/src/app/admin/page.tsx`), inclusief `/api/v1/crafting`, `/api/v1/economy`, `/api/v1/world/layout` en `/api/v1/world/space`; de review van 21 december mat "17 of 17 endpoints".
4. **Bounties — afgedaan.** De database seedt drie voorbeeldvragen met `is_example: true` (live gemeten: 3 bounties, alle drie `is_example: true`), zodat de pagina niet onverklaarbaar leeg is.
5. **Legacy scripts — deels open.** `apps/server/src/library/LearningLibrary.ts` bestaat niet meer in de repo. `apps/server/src/scripts/focusTrace.ts` bestaat nog, is niet geïmporteerd en staat buiten `apps/server/tsconfig.json`; opruimen of terugzetten blijft een keuze voor Merlijn.
6. **Docs uit main — afgedaan.** De llama.cpp-docs zijn samengevoegd; de docs staan in `main`.

Zie ook `BLUEPRINT.md` §34 voor de stand van 21 december 2026.
