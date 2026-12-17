# Interieurs, deco en wereldwijde collision

Uitbreiding volgens `specificatie_gebouw_interieurs_trellis_props_interacties_wereldwijde_collision.md`.
Eén gedeeld 2D-collisionsysteem voor speler en Alder, met vijf betreedbare gebouwen en de
overige locaties als vaste buitenlocaties.

## Gebouwen

| Gebouw | Interieur | Config |
| --- | --- | --- |
| De Roost (`roost`) | ja | `apps/server/config/interiors/roost.json` |
| Alchemie-Atelier (`atelier`) | ja | `apps/server/config/interiors/atelier.json` |
| Oude Terminal (`terminal`) | ja | `apps/server/config/interiors/terminal.json` |
| Nachtarchief (`archive`) | ja | `apps/server/config/interiors/archive.json` |
| Houten Uitkijktoren (`watchtower`) | ja | `apps/server/config/interiors/watchtower.json` |
| Pond, Uitkijkpost, Offer-Altaar, Telefooncel, Klankhoek, Nachtmarkt, Oude Brug, Moestuin, Donker Bos (`has_interior: false`) | nee | buitenlocatie met colliders in `collision-world.json` |

Elke kamerdefinitie bevat `room_bounds`, `wall_height`, `entry_point`, `exit_point`,
`exit_trigger`, `outside_door`, `door`, `ambience`, `lights` en `props`. Elke prop heeft
`model` (`assets/models/interiors/<building_id>/<prop_id>.glb`), `position` (origin y=0),
`collider`, `interact_point` en `interactions` met korte Nederlandse reacties.

## Schaalafspraak derde ronde

De buitenwereld meet nu 200 × 145. Alle locatieafstanden zijn 2,5× groter; de graph heeft 44 paden die geen gebouwfootprint of ongeoorloofd water kruisen. De vijf interieurgebouwen gebruiken exact de breedte en diepte van `room_bounds` ook buiten: Roost 10 × 9, Atelier 11 × 9, Terminal 10 × 9, Archief 10 × 9 en Uitkijktoren 8 × 8. De zuidgevel staat op `locatie.z - 1,35`; de deur heeft `room.door.width` en hoogte 2,25. `outside_door` staat 0,95 voor de deur. `DoorGap.height` en de binnenlatei gebruiken dezelfde waarde. Buiten- en binnentrigger hebben dezelfde positie en straal 0,85. De placeholders gebruiken de breedte/diepte/hoogte van hun collider.

## Gedeeld collisionsysteem (`packages/shared/src/collision.ts`)

- Cirkels en boxen (ook gedraaid); `moveCircle` met substappen en wall-sliding via
  `resolveCircle`/`pushOutOfCollider`.
- Terreinregels: wereldgrenzen, water en bruggen (`isTerrainWalkable`).
- `wallBoxesWithDoor`: muren als boxen met een vrije deuropening; zonder deur één dicht blok.
- `buildExteriorColliders`: gebouwen, losse obstakels uit `collision-world.json` en
  lantaarnpalen uit `town-layout.json` (`collectLanternSpots`), plus deurtriggers.
- `NavGrid`: A* met 8 richtingen, geen hoekafsnijding, string-pulling; gebruikt voor
  Alder binnen en voor collision-bewuste buitenroutes.
- `packages/shared/src/interiors.ts`: Zod-schema's voor kamerdefinities en helpers voor
  kamercolliders, propcolliders en debugdata.

Debug: open de webapp met `?debugColliders=1` voor colliderboxen, cirkels en deurtriggers
(buiten en in de actieve kamer).

## Alder

- Acties: `enter_building`, `walk_to_prop`, `interact_with_prop`, `exit_building`
  (`packages/shared/src/actions.ts`, `apps/server/src/sim/WorldEngine.ts`,
  `Autopilot.ts`).
- Binnen gebruikt Alder per kamer een `NavGrid`; locatie blijft het gebouw, de
  interieurpositie staat lokaal in de engine en in `NowResponse.interior`.
- Buiten blijft de waypointgraph leidend; als een waypointsegment een collider kruist,
  gebruikt de engine een collision-vrije route uit `InteriorSystem.exteriorPath`.
- Binnen accepteert de engine alleen interieur-acties; een buitenactie wordt afgewezen
  met "Alder is binnen; ga eerst naar buiten met exit_building".
- `character-core.json` en `PromptBuilder.ts` kennen de kamers, de vier acties en het
  Maker-verzoektype `interior_prop`.

## TRELLIS-assets

De lopende hoofdbatch (`assets.json`) wordt niet aangeraakt. Eigen scripts op
`D:/alder-assets/tools`:

- `make_interior_catalog.py` → `D:/alder-assets/interior_assets.json` (30 props voor de
  vijf gebouwen, budget 3000 kleine props / 5000 grotere, texture 512, origin y=0).
- `interior_batch.py run-all` (of `run <id> ...`): zelfde `asset_pipeline`, maar met de
  interieurcatalogus; log naar `D:/alder-assets/logs/interior_batch.log`.
- `interior_export.py [--only id,id] [--dry-run]`: controleert budget/origin/centrering/
  texture/materialen en kopieert naar
  `apps/web/public/assets/models/interiors/<building_id>/<prop_id>.glb` plus preview.
- `wait_and_run_interiors.py`: wacht tot de hoofdbatch klaar is en start dan batch en
  export automatisch.

De webscene laadt de GLB per prop; zolang een GLB ontbreekt, toont `InteriorWorld.ts`
een passende placeholder in dezelfde schaal.

## Tests

- `apps/server/test/interiors.test.ts`: schema's, bereikbaarheid van entry/exit en alle
  prop-interactiepunten, deuropening en muren, wall-sliding, buiten-colliders, water/brug,
  debugdata, enter → interact → exit via `WorldEngine`, en `interior_prop` in het
  Maker-schema.
- Relevante bestaande tests: `sim.engine`, `autopilot`, `makerProtocol`, `brainPrompt`,
  `fallbackFlow`, `sim.pathfinder`, web `camera`, `worldControls`, `hud`,
  `trellisManifest`.

## Open punten

- Interieur-GLB's worden pas gegenereerd nadat de lopende hoofdbatch klaar is; de
  webscene gebruikt tot die tijd placeholders op de collidermaat.
- De nieuwe buitenschillen hebben een echte deursparing; latere TRELLIS-modellen voor deze
  gebouwen moeten dezelfde footprint en deuropening behouden.
- Afstemming met de andere sessies op deze worktree verloopt via session-relay; hun
  uncommitted werk blijft buiten deze commits.
