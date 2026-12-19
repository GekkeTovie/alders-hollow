# Alder's Hollow — onderzoeks- en ontwerpdossier: hoogtecollisie, zelfvoorzienende ambachten en economie

Datum: 18 december 2026
Auteur: GekkeTovie
Status: plan- en onderzoeksdossier. In deze ronde is niets gebouwd en niets aan de live site veranderd.

> **Let op (19 december 2026):** dit is een gedateerd plan-snapshot. De wereldklok loopt inmiddels 3× (8 echte uren per werelddag, `day_length_sec: 28800`, slaap 09:00–16:00 wereldtijd) en is niet gelijk aan Europe/Amsterdam; `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers` zijn weer actieve pagina's en alleen `/facts` redirect naar `/`. Zie `README.md` en `BLUEPRINT.md` voor de actuele stand.

## 0. Werkwijze en samenvatting

Dit dossier is geschreven met vier skills:

- **figure-it-out**: eerst de uitgangsstand en het echte gedrag meten, dan ontwerpen, dan per fase een toetsbare voorspelling en bewijs vastleggen. De faserings- en beslissingslog in dit document is de audit trail.
- **architect**: elk systeem heeft twee vormen gekregen (een kleine en een brede) en per vorm is gekozen waar de staat één eigenaar krijgt (hoogte in `terrain.ts`, alchemyregels in `InventoryEngine` plus een pure rules-module, economie in één wallet en één ledger).
- **interrogate**: aannames zijn actief tegengesproken op de echte code. Dat leverde vier bevestigde zwakke punten op: (1) Alder en Tik hebben nu geen hoogtecollisie, (2) de interieurbodem staat op lokaal y=0 terwijl de buitenterreinen bij de deuren 0,55–3,86 m hoog zijn, (3) er bestaan twee alchemy-paden (`AlchemyEngine` en `InventoryEngine`), en (4) de SQLite-CHECK-constraints op `item_catalog.category` en `crafting station` blokkeren simpele uitbreiding.
- **ponytail**: het kleinste complete plan. Eén munteenheid, geen bank, geen leningen, geen nieuwe pagina-route, de runentafel als hoek in het bestaande Atelier, de verkoop bij de bestaande Nachtmarkt (koopman Echo), en smeden enkel als nieuw gebouw.

**Kernconclusies**

- **Deel A**: de bezoeker heeft sinds `d37a900` echte hoogtecollisie via `surfaceHeightAt` en `moveCircle` met `heightAt`, `maxStepUp` 0,34 en `maxStepDown` 0,72. Alder en Tik gebruiken die niet: hun `MovementSystem.world` mist `heightAt`, `NavGrid` kent geen hoogte, `WorldEngine` zet Alder na elke wandeling terug op `targetNode.position.y ?? 0`, en Tik staat altijd op y=0. De reparatie is één gedeelde hoogtewaarheid plus eigen loopprofielen voor Alder en Tik.
- **Deel B**: inventory, catalogus, vrije brouwpogingen, grimoire, actieve effecten, crafting-limieten en de TRELLIS-item-forge met hot-swap staan er echt. Wat mist is een gesloten grondstofketen, deterministische faal-, kwaliteits- en bijproductregels, de smederij, de runentafel, de economie en een gedeeld vaardigheidsmodel. De LLM mag alleen namen, beschrijvingen en lore leveren binnen een strikt schema; alle effecten, kansen en prijzen blijven deterministisch.
- **Fasering**: Fase 0 (basis integreren) → Fase 1 (Deel A, hoogtecollisie) → Fase 2 (grondstofketen en alchemyregels) → Fase 3 (smederij) → Fase 4 (runentafel) → Fase 5 (economie) → Fase 6 (LLM-gedrag, balans en eindbewijs).

## 1. Bronnen en uitgangsstand

### 1.1 Gelezen bronnen

| Bron | Aanwezig | Gebruikt voor |
| --- | --- | --- |
| `BLUEPRINT.md` (hoofdstuk 1–19) | ja, repo | bijbel, wereld, needs, hulpacties, interieurs, v2.1-contracten |
| `docs/V2.1-CONTRACTS.md` | ja | canonieke Engelse IDs, LLM-discipline, DB-tabellen, REST/WS-contracten |
| `docs/INTERIEURS-EN-COLLISION.md` | ja | gedeeld collisionsysteem, kamers, deuren, debug |
| `docs/MAKER-PROTOCOL.md` | ja | Curiosity Engine en Maker Protocol |
| `docs/UITBREIDING-PLAN.md` | ja | wereldgrafiek, needs, hulpacties, zones, klok |
| `docs/BEZOEKERS-INTERACTIES.md` | ja | bezoekersflow per locatie |
| `docs/trellis-style-guide.md` en `apps/server/config/trellis-style.json` | ja | vaste TRELLIS-stijl, prompttemplate, materialen, maten |
| `Research & Technical Blueprint_ Pino's World Replicatie (FreeBuff Spec).md` | **niet gevonden** op schijf of in de repo | vervangen door `BLUEPRINT.md` en `docs/V2.1-CONTRACTS.md` |
| `specificatie_gebouw_interieurs_trellis_props_interacties_wereldwijde_collision.md` | **niet gevonden** | vervangen door `docs/INTERIEURS-EN-COLLISION.md` en de code |
| `specificatie_curiosity_engine_maker_protocol.md` | **niet gevonden** | vervangen door `docs/MAKER-PROTOCOL.md` en `character-core.json` |

De drie losse briefbestanden zijn op deze pc niet aanwezig. De regels eruit staan aantoonbaar in de repo-documenten en configs hierboven. Bij een volgende ronde moeten ze nog een keer naast dit dossier worden gelegd.

### 1.2 Actuele werkbomen

De repo heeft meerdere worktrees. `main` staat op `d02f3de` (bijbelronde). De nieuwste wereld- en tijdwijzigingen staan op aparte branches:

| Branch / worktree | Laatste commit | Inhoud die dit plan raakt |
| --- | --- | --- |
| `main` (`alders-hollow`) | `d02f3de` | v2.1-contracten, inventory/alchemy, TRELLIS-item-forge, pagina's |
| `world-relief-20261218` (`alders-hollow-world`) | `68e4456` | `packages/shared/src/terrain.ts`, `moveCircle` met hoogte, bezoekerscamera op hoogte, `terrainTraversal.test.ts`, reliëf/mist/kaart |
| `time-20261218` (`alders-hollow-gfx`) | `e17c437` | 3× klok (`day_length_sec: 28800`), tijdgerelateerde tests |
| `library-20261218` (`alders-hollow-library`) | `2c27c1e` | offline leerbibliotheek, `character_voice` (calm/spicy/unhinged, standaard spicy) |
| `bouw1-20261218`, `bouw2-20261218`, `gfx-20261218`, `ui-audit-20261218` | diverse | vrije beweging, weer, HUD, UI-audit |

Dit dossier gaat uit van de geïntegreerde live stand: `terrain.ts` en hoogtelopen van `world-relief`, de 3×-klok van `time`, de karakterstem van `library` en de v2.1-systemen van `main`. **Fase 0 van het bouwplan is daarom eerst samenvoegen en de bestaande tests op die basis groen krijgen.** Zonder die basis zou Fase 1 tegen een boom zonder `terrain.ts` bouwen.

### 1.3 Vaste kaders die in elke fase terugkomen

1. Low-poly alchemy-esthetiek en kleurenpalet (`#0E131F`, `#0E0B08`, `#FFB84C`, `#C1762F`, `#38BDF8`, `#A78BFA`, `#7C8FA6`), kleurenblind-veilig (kleur nooit als enige signaal), Engelse UI en Engelse LLM-cognitie, droge wijze alchemie-uilen-toon.
2. Deterministische engine, verhalende LLM. Regels, kosten, kansen, statussen en prijzen staan in code en config. De LLM vult alleen naam, beschrijving, lore en een toegestane visuele hint in, binnen een strikt Zod-schema.
3. Elk nieuw item is tastbaar: `item_catalog` + `inventory_items` + werkende placeholder + TRELLIS-job via de bestaande home-GPU worker, met `item_asset_ready` hot-swap en zonder herstart.
4. Alder is zelfvoorzienend: eigen inventory is de grondstof van zijn vooruitgang; giften zijn aanvulling, geen voorwaarde.
5. Wereldwet: 3× dag (8 echte uren per werelddag, `day_length_sec: 28800`), slaap 09:00–16:00, `character_voice.mode` met standaard `spicy`, Tik en Roost als vaste waarden.
6. Prestatie en stabiliteit: 60 FPS, bestaande tests groen (basis: 292 servertests in 40 bestanden en 129 webtests in 17 bestanden), geen regressies in bezoeker, mist, kaart, TRELLIS-assets of bestaande pagina's. Maximaal 4 subagents per sessie in golven.
7. Geen verspilde inspanning: geen tweede systeem naast een bestaand, geen dubbele UI, geen overlappende POI's. De wereld-scene, het reliëf, de mist en `apps/web/public/assets/trellis/` en `D:/alder-assets` blijven buiten deze ronde; dit plan raakt ze alleen waar hoogte of een nieuw gebouw dat echt vraagt.

---

## 2. Deel A — Hoogtecollisie voor Alder en Tik

### 2.1 Wat er nu staat

| Onderdeel | Bestand | Huidig gedrag |
| --- | --- | --- |
| Terreinhoogte | `packages/shared/src/terrain.ts` (world-branch) | `groundHeightAt` = basis 0,55 + 11 smoothstep-heuvels + randverloop (6 m) + vijverbed, afgevlakt door 22 flats. `surfaceHeightAt` = grond, brugdek 1,3 op de brug, en altaartrappen (1 step, 3 ringen: r 3,10 → 3,03 m; r 2,58 → 3,31 m; r 2,12 → 3,47 m). `mistGroundAt` voor mist. |
| Stapregels bezoeker | `terrain.ts` en `collision.ts` | `TERRAIN_MAX_STEP_UP = 0.34`, `TERRAIN_MAX_STEP_DOWN = 0.72`. `moveCircle` kiest substappen van maximaal 0,18 m (bij radius 0,34: 0,17 m) en weigert een stap als `h1 - h0 > maxStepUp` of `h0 - h1 > maxStepDown`. `segmentIsFree` controleert nog geen hoogte. |
| Bezoeker | `apps/web/src/scene/CameraController.tsx` | Geeft `heightAt: surfaceHeightAt`, `maxStepUp: TERRAIN_MAX_STEP_UP`, `maxStepDown: TERRAIN_MAX_STEP_DOWN` mee aan `moveCircleV21`. De eerste-persoonscamera staat op `surfaceHeightAt + ooghoogte`. Werkt op brug en altaartop (bewezen in `terrainTraversal.test.ts`). |
| Alder (server) | `apps/server/src/sim/v21/Movement.ts` | `MovementSystem.world = { bounds, water, bridges, useTerrain: true }`. **Geen `heightAt`, geen stapregels.** `planRoute` en `move` gebruiken dit world. Interieurs gebruiken `moveCircleV21` zonder world en zonder hoogte. |
| Alder (engine) | `apps/server/src/sim/WorldEngine.ts` | `advanceWalk` neemt `this.position.y` ongewijzigd over; `finishWalk` zet `y = targetNode.position.y ?? 0` (alle waypoints in `town-layout.json` hebben y=0). Binnenkomst interieur: `entry_point.y ?? 0` (0). Verlaten: `outside_door.y ?? 0` (alle `interiors/*.json` hebben y=0), terwijl de grond daar 0,55–3,86 m hoog is. |
| Alder (scene) | `apps/web/src/scene/AlderMesh.tsx` | `root.position.set(currentPos.x, currentPos.y + lift, currentPos.z)`: de mesh vertrouwt blind op de y uit `/api/v1/now`. |
| Tik (server) | `apps/server/src/sim/CompanionNpc.ts` | Gebruikt dezelfde `MovementSystem` en zet `state.position.y` consequent op 0. Zelfde collision, geen hoogte. |
| Tik (scene) | `apps/web/src/scene/TikMesh.tsx` | `root.position.set(currentPos.x, 0, currentPos.z)`: y altijd 0. |
| Nav/pathfinding | `collision.ts` `NavGrid`, `Movement.ts`, `InteriorSystem.ts` | Blocked-cellen kijken naar grenzen, water/brug en colliders. Geen hoogte in de A*-overgangen; string-pulling (`segmentIsFree`) kijkt niet naar hoogte. `InteriorSystem.exteriorNav` gebruikt ook een world zonder `heightAt`. |
| Trap/lift | `WorldEngine.ts:158`, `interiors/watchtower.json` | Er is **geen** tower lift of verdieping in de repo. De alias `ride_lift` verwijst naar de bestaande actie `descend_slowly` ("Descend the stairs slowly") van de begane-grond-uitkijktoren. Interieurs zijn één vlakke kamer op lokaal y=0. |
| Trapringen en colliders | les in `.agents` bij `68e4456` | De altaartrap is verbreed omdat de speler stopt op `collider.radius + playerRadius`; de bovenste ring lag daar eerst net voorbij. Deze les geldt ook voor Alder en Tik. |
| Debug | `?debugColliders=1`, `ColliderDebug.ts` | Toont colliders, cirkels en deurtriggers. Geen hoogtekaart en geen walkable stappen. |

### 2.2 Waar het misgaat

1. **Zweven en wegzakken**: de y van Alder en Tik is altijd 0. Op de meeste locaties ligt de grond tussen 0,55 en 3,86 m; op heuvels tot ruim 5 m. De mesh zweeft dus of zakt weg.
2. **Door steile randen en kliffen**: zonder hoogtecheck in `move` en `NavGrid` kan een route of wall-slide over elke rand, ook waar de bezoeker geblokkeerd wordt.
3. **Tik en Alder verschillen niet**: een kever heeft geen eigen stapmaat, maar beweegt nu letterlijk met dezelfde 2D-regels als Alder.
4. **Brug en altaartrap**: de brug is 2D al wandelbaar, maar de hoogte op het dek (1,3 m) en de opeenvolgende traptreden zijn voor Alder/Tik niet afgedwongen en niet in y zichtbaar.
5. **Na een wandeling klapt y terug naar 0** (`finishWalk`), ook al stond het personage onderweg op hoogte.
6. **Binnen/buiten**: bij het verlaten van De Roost staat Alder op y=0 terwijl de buitenflat daar 2,78 m hoog is; bij het binnengaan wordt de kamerbodem niet als vloerniveau vastgelegd. De deur is functioneel wel een drempel, maar de hoogte springt.
7. **Slaap en animaties**: tijdens de slaapstand en in rusthoudingen gebruikt de scene dezelfde y; zonder vloerhoogte kan de uil in de lucht of in de grond liggen.
8. **Stuck-herstel**: bij vastlopen tilt `nearestFreePoint` het personage naar een vrij punt, maar kijkt niet of dat punt bereikbaar is qua hoogte (het kan dus over een klif teleporteren).

### 2.3 Gekozen vorm: één hoogtewaarheid, twee loopprofielen

`packages/shared/src/terrain.ts` blijft de enige bron van hoogte. Daar komt bij:

```ts
export interface ActorTerrainProfile {
  id: "alder" | "tik";
  radius: number;
  maxStepUp: number;
  maxStepDown: number;
  canClimbSteps: boolean;
}
export const ALDER_TERRAIN_PROFILE = { id: "alder", radius: 0.34, maxStepUp: 0.34, maxStepDown: 0.72, canClimbSteps: true } as const;
export const TIK_TERRAIN_PROFILE  = { id: "tik",   radius: 0.34, maxStepUp: 0.22, maxStepDown: 0.55, canClimbSteps: false } as const;
export function terrainWorldFor(town: TownLayout, profile: ActorTerrainProfile): MovementWorld;
export function canStepHeight(profile: ActorTerrainProfile, fromY: number, toY: number): boolean;
export function reachableFreePoint(profile, town, world, x, z, fromY, radius?): { x: number; z: number };
```

- **Eén functie** `surfaceHeightAt` voor grond, brugdek en treden. De 3D-mesh, de bezoeker, Alder, Tik, de mist, de kaart en de debug gebruiken haar allemaal. Geen tweede hoogtefunctie.
- **Loopprofielen**: Alder houdt de bezoekerswaarden (0,34 omhoog, 0,72 omlaag) zodat trappen en de brug vanzelf kloppen. Tik is kleiner: 0,22 omhoog en 0,55 omlaag. Tik kan **geen** traptreden gebruiken boven zijn stapmaat; de altaartreden zijn elk 0,28 m en dus te hoog voor hem, dus hij blijft onderaan. Zijn botsingsstraal blijft 0,34 zodat bestaande colliderroutes en tests niet veranderen; alleen het hoogteprofiel verschilt. (Alternatief: straal 0,18 voor Tik. Dat is een grotere gedragsverandering en wordt apart getest; nu niet.)
- **Verworpen alternatief**: hoogte in `WorldEngine` zelf berekenen. Dat geeft een tweede waarheid naast `terrain.ts` en `moveCircle`, en botst met de bezoeker. Verworpen.

### 2.4 Beweging, NavGrid en pathfinding met hoogte

1. **`MovementSystem`**: `this.world` wordt `terrainWorldFor(config.town, ALDER_TERRAIN_PROFILE)` en er komt `worldFor(profile)`. `move(scope, ...)` geeft buiten het profiel mee. Binnen (`scope` niet null) blijft de kamer vlak; de vloerhoogte is 0 en er is geen trap. `canClimbSteps` wordt later gebruikt als een kamer een verdieping krijgt.
2. **`NavGrid`**: de world krijgt `heightAt`, `maxStepUp`, `maxStepDown`. Per cel wordt een hoogte bewaard (`Float32Array`). Een buurcel is alleen bereikbaar als de hoogte toe- of afname binnen de stapregels valt. Daardoor blokkeren steile kliffen en randwanden, terwijl de brug en de altaartrap geldige routes zijn. `segmentIsFree` krijgt dezelfde hoogtecheck per sample, zodat string-pulling geen klif overslaat.
3. **Routes**: `planRoute` gebruikt de hoogtebewuste navgraaf-hint en het hoogtebewuste navgrid. Als er geen route is, geeft het `[]` terug; de bestaande engine valt dan terug op een andere actie of een dichtbij gelegen **bereikbaar** punt via `reachableFreePoint` (spiraalzoektocht die `canStepHeight` ten opzichte van de huidige y eist). Zo verdwijnt de teleport over een klif.
4. **Vastlopen**: de bestaande stuck-replan (900 ms, 2 pogingen) blijft. De herstelstap gebruikt `reachableFreePoint` in plaats van `nearestFreePoint`.
5. **Buitenwereld**: `InteriorSystem` en `MovementSystem` krijgen hetzelfde hoogtebewuste world-object. De bestaande waypointgraaf blijft de bovenlaag; `NavGrid` en `MovementSystem.planRoute` doen het echte werk.

### 2.5 Y-contract tussen engine en scene

- **Buiten**: na elke beweging, elke aankomst en elke herstelstap geldt `position.y = round3(surfaceHeightAt(town, position.x, position.z))`. Op de brug is dat 1,3; op de altaartop 3,47; op de heuvel de smoothstepwaarde. Voor Tik geldt hetzelfde met zijn eigen positie.
- **Binnen**: het interieur is een aparte vlakke wereld met vloer y=0. Bij `enter_building` wordt `y = room.entry_point.y ?? 0`. Bij `exit_building` wordt `y = surfaceHeightAt(town, outside_door.x, outside_door.z)` (bijvoorbeeld De Roost 2,78 m, Atelier 0,55 m, Archief 2,041 m). De deurtrigger blijft zoals hij is; de hoogte wordt bij de overgang gezet.
- **Slaap en rust**: `sleeping` en elke rustactie gebruiken dezelfde `position.y` (buiten) of 0 (binnen). Er is geen aparte vaste Y.
- **Scene**: `AlderMesh` en `TikMesh` plaatsen de voeten op `snap.position.y`; de `lift` in `AlderMesh` blijft alleen voor de hop-animatie. `TikMesh` gebruikt `snap.companion.position.y` in plaats van 0. De actorinterpolatie (`ActorInterpolation.ts`) interpoleert y mee. De camera, mist en kaart veranderen niet.
- **`/api/v1/now`**: `position.y` en `companion.position.y` zijn voortaan de echte vloerhoogte. Het contract (`Vec3`) blijft gelijk.

### 2.6 Interieurs, drempels en de tower lift

- De repo heeft geen lift en geen verdieping; `ride_lift` is een alias voor `descend_slowly`. Dat wordt in dit plan niet verzonnen. Wel krijgt het kamerschema een optionele, additieve uitbreiding `levels?: [{ id, floor_y, bounds? }]` en een `level_links?: [{ from, to, x, z, kind: "stairs" | "lift" }]` in `packages/shared/src/interiors.ts`, zodat een latere lift of bovenverdieping geen nieuw systeem nodig heeft. Nu blijft `levels` leeg en is de vloer 0.
- De deur van elk interieur ligt op de bestaande buitenflats. De drempel is dus geen hoogtesprong meer: binnen 0, buiten de flatwaarde. De camera/interieurstage verandert niet.
- Prop-interactiepunten binnen gebruiken de vloerhoogte 0, niet de y uit `interact_point` (die is voor de prop zelf).

### 2.7 Debugweergave

- Bestaande `?debugColliders=1` blijft. Nieuw: `?debugWalk=1` (of een schakelaar in het bestaande debugpaneel). Die toont:
  - een hoogteheatmap/contourlijnen over de open wereld (hergebruikt de schaal van de kaart-berekening);
  - per cel de status voor Alder (groen = stapbaar, amber = trap/step, rood = te hoog/geblokkeerd) en een tweede omschakeling voor Tik;
  - de waypoints met hun y en de brug/altaartrap gemarkeerd.
- De berekening komt uit een pure shared-functie `buildWalkabilityDebug(town, profile, cell)` zodat server en web dezelfde uitkomst hebben en de debugweergave geen tweede regelbron is. De debuglaag staat standaard uit, kost niets in de normale render en heeft een web-test voor aan/uit.

### 2.8 Prestatie en caching

- `surfaceHeightAt` loopt over 11 heuvels, 22 flats, 1 trap en de brugtest. Dat is een kleine vaste lus. De 1 Hz-tick beweegt per acteur ongeveer 1,35–1,95 m, in substappen van maximaal 0,17 m: ongeveer 8–12 stappen per seconde per acteur, elk met hoogstens 3 hoogte-aanroepen. Dat is minder dan 100 aanroepen per tick, samen ruim onder 0,2 ms.
- De dure stap is het bouwen van de `NavGrid` voor 200 × 145 bij cel 0,5 m: ongeveer 401 × 291 = 116.691 cellen. Die wordt nu al één keer lui gebouwd. De hoogte per cel wordt in één `Float32Array` (466 kB) opgeslagen en niet per A*-stap opnieuw berekend.
- **Meting in Fase 1**: (a) bouwtijd van de navgrid (doel < 150 ms, eenmalig); (b) gemiddelde en p99 tickduur van de 1 Hz-simulatie met en zonder hoogtecheck, 1000 ticks, gemeten met `performance.now()` en weggeschreven per run; (c) `requestAnimationFrame`-frequentie in de browser met debug uit (doel 60 FPS, geen extra scene-objecten); (d) geheugen van de hoogtearrays (< 1 MB). Als de navgrid te traag bouwt, wordt hij gecachet per profiel en pas gebouwd bij de eerste route; geen wijziging aan de samplefrequentie van de tick.

### 2.9 Tests en acceptatiecriteria Deel A

Nieuwe of uitgebreide tests:

- `apps/web/test/terrainTraversal.test.ts` (uitbreiden): Alder wandelt met `moveCircleV21` en het Alder-profiel over de brug van zuid naar noord; hoogte blijft 1,3 op het dek; geen water. Alder klimt de altaartreden op tot 3,47 en stopt op de altaarcollider. Alder loopt van de deur van elk interieur naar de dichtstbijzijnde waypoint zonder hoogtesprong groter dan 0,34 m.
- Nieuw `apps/server/test/sim.height.test.ts`: via `WorldEngine` een wandeling over de brug en naar het altaar; na aankomst is `position.y` gelijk aan `surfaceHeightAt`; een kunstmatige klif van 1 m in een testtown wordt geweigerd en de route gaat eromheen of geeft `[]`; Tik gebruikt zijn eigen stappen en klimt niet op de altaartrap; een spiraal-herstel kiest geen punt over de klif.
- Nieuw `apps/server/test/interiors.height.test.ts` (of uitbreiding `interiors.test.ts`): enter/exit van alle vijf gebouwen zet de juiste y (0 binnen, flatwaarde buiten); slaapstand in De Roost staat op de vloer.
- Nieuw `packages/shared/test/terrainProfiles.test.ts`: `canStepHeight` en `terrainWorldFor` voor beide profielen, plus de walkability-debugfunctie.
- Web: `v21Scene.test.ts` of nieuw `alderFeet.test.ts`: de Alder- en Tik-mesh gebruiken `position.y` uit de snap; debuglaag aan/uit.

**Acceptatiecriteria Deel A**

1. Voor Alder en Tik geldt op elk punt buiten: `|position.y - surfaceHeightAt(town, x, z)| < 0,01`.
2. Een wandeling van `bridge_south` naar `bridge_north` lukt; de y op het dek is 1,3 en het water wordt niet betreden.
3. De altaartrap is voor Alder begaanbaar tot 3,47 m; Tik komt niet voorbij de eerste trede. Geen enkel pad overschrijdt per substap de stapregels van het profiel.
4. Een rand of klif die te hoog is, blokkeert; de route zoekt een andere weg of geeft netjes `[]` terug; geen teleport over een klif.
5. Binnen/buiten-overgangen zetten de juiste vloerhoogte; slaap- en rusthoudingen staan op de vloer.
6. `?debugWalk=1` toont de hoogtekaart en de stapstatus per profiel en staat standaard uit.
7. De bestaande 292+129 tests blijven groen; tickduur blijft binnen de meetdoelen; 60 FPS in de browser.
8. Alle wijzigingen zitten in `packages/shared`, `apps/server/src/sim` en de actor-rendering; wereld-scene, mist, kaart en TRELLIS-assets blijven ongewijzigd.

### 2.10 Verworpen alternatieven Deel A

- **Alleen de scene-y aanpassen** (cosmetisch): lost kliffen, vastlopen en de brug niet op. Verworpen.
- **Alder dezelfde `maxStepUp` als de bezoeker geven en Tik ook**: Tik zou dan trappen op kunnen; dat past niet bij een kever en is niet nodig. Verworpen.
- **Een derde bewegingssysteem voor hoogte naast `moveCircle`**: dubbel werk. Verworpen.
- **Een echte tower lift nu bouwen**: de lift bestaat niet en hangt aan een latere uitbreiding; wel het schema voorbereiden. Verworpen als nu-werk.

---

## 3. Deel B — Zelfvoorzienende ambachten en economie

### 3.1 Wat er nu staat

| Onderdeel | Bewijs in de code | Wat het doet |
| --- | --- | --- |
| Catalogus | `item_catalog` (migratie `20261217_v21_contracts.sql`), `seedCatalog.ts` | 19 Engelse seed-items. `category` heeft een CHECK op 5 waarden (`reagent`, `potion`, `artifact`, `food`, `curio`). |
| Inventory | `inventory_items`, `InventoryEngine.ts` (1199 regels) | Slots `satchel`, `shelf`, `display`, `world`; bronnen o.a. `scavenged`, `brewed`, `crafted`, `gifted`, `admin`. |
| Brouwen | `InventoryEngine.brewPotion`, `craftAtStation`, `config/alchemy.json` | Vrije menging van 2–3 items (brouwen) of 1–3 (station), deterministische hash-naam `potion_<ingredients>_<hash>`, 31 items en 12 vaste recepten in `alchemy.json`, backfire-kans 0,25 uit de emergent-config, 1/7 bij vaste recepten, gecombineerde effecten, `soot_puff` en `hiccup_mist` bestaan al als misser-items. |
| Tweede alchemy-pad | `apps/server/src/brain/AlchemyEngine.ts` (852 regels) | Oudere implementatie met LLM-pad en `EmergentPotionSchema`; wordt gebruikt door `PromptBuilder` en `v21Brain.test.ts`, niet door de runtime-inventory. |
| Limieten | `character-core.json` `crafting_limits`, `checkCraftLimit` | 6 nieuwe items per dag, 3 brouwsels, 4 ambachtsitems, 24 items totaal in voorraad. |
| Effecten | `active_effects` | Actieve drank- en itemeffecten met vervaltijd; `effect_started`-event. |
| Grimoire | `InventoryEngine.listRecipes`, `known_recipes_count`, `InventoryDrawer.tsx` | Toont bekende recepten; `times_crafted` en `discovered_day` bestaan nog niet als kolommen. |
| TRELLIS | `trellis_asset_jobs`, `trellisStyle.ts`, `scripts/trellis/item-forge-worker.py`, `trellis-style.json` | Unieke job per `target_type` + `target_slug`, `brief_json`, `attempts`/`max_attempts`; worker pollt `/api/v1/trellis/jobs/next`, wacht tot ComfyUI idle is, uploadt base64; itemdoel 0,24 m, 2200 tris, 512 px; hot-swap via `item_asset_ready`. |
| Vaardigheden | `hobby_skills` + `HobbySkillManager.ts` | `topic`, `skill_tier` 1–5, `xp`, `taste_notes`, `last_self_critique`; tiers bij 20/50/100/200 xp. Wordt gebruikt in `PromptBuilder`, `DecisionWorker` en `SleepConsolidator`. |
| Engine-acties | `WorldEngine.ts`, `locations.ts` | 31 `V21_ACTION_IDS`, 83 `V21_ENGINE_ACTION_IDS`; inventory-acties `scavenge_yard` (1 willekeurig item uit `SCAVENGE_SLUGS`), `use_vending`, `brew_potion`, `craft_at_station`, `place_item_display`, `give_item_tik`. |
| Stem | `character-core.json` `character_voice` (library-branch) | `mode`: `calm` / `spicy` / `unhinged`, standaard `spicy`, met aparte guidance per modus. |
| Tests | 40 serverbestanden (292 tests), 17 webbestanden (129 tests) | `world-graph.test.ts:282` verwacht 84 locatieacties; `freeRoam.test.ts:55` verwacht 83; `extraLimitsInteriors.test.ts:125-136` controleert `sheet_version` 4. |

### 3.2 Gaten en dubbele systemen

1. **Geen gesloten keten**: `scavenge_yard` geeft willekeurige items en is gelimiteerd; er zijn geen gerichte oogstacties voor erts, hout, kruiden en schroot. Zonder aanvulling is Alder afhankelijk van giften.
2. **Geen smederij en geen runentafel**: geen gebouw, geen recepten, geen stats, geen enchant-slots.
3. **Geen economie**: geen munteenheid, geen prijzen, geen koper, geen ledger.
4. **Geen gedeeld vaardigheidsmodel**: `hobby_skills` is een losse hobbytabel zonder koppeling aan ambachten, ontgrendelingen of kwaliteit.
5. **Twee alchemy-paden**: `AlchemyEngine` en `InventoryEngine` kunnen uit elkaar lopen. `AlchemyEngine` blijft alleen voor de bestaande prompt- en testpaden; nieuwe regels komen in één pure module die `InventoryEngine` gebruikt, en `AlchemyEngine` delegeert daarnaar waar het dezelfde berekening doet.
6. **CHECK-constraints**: nieuwe categorieën zoals `weapon`, `armor`, `tool`, `rune`, `material` passen niet in de bestaande CHECK. SQLite kan een CHECK niet los aanpassen; de migratie moet de tabel herbouwen of een additieve kolom `item_kind` toevoegen. Gekozen: **additieve kolom `item_kind`** (zie 4.1), zodat bestaande rijen en constraints intact blijven.

### 3.3 Ontwerpprincipes

- **Engine beslist, LLM vertelt.** Elke uitkomst (slug, categorie, kwaliteit, duurzaamheid, effect, prijs) komt uit deterministische code en config. De LLM levert alleen `display_name`, `description`, `lore` en een `visual_hint` uit een vaste lijst.
- **Determinisme**: alle kansen komen uit een hash van `(seed, day, actie, invoer)` met een vaste seed uit de wereldstaat, niet uit `Math.random()`. Zo is een brouwsel of smeedpoging reproduceerbaar en testbaar.
- **Bestaande data blijft**: nieuwe kolommen zijn nullable of hebben een default; bestaande items krijgen `item_kind = 'misc'` en `quality = 'common'`, `durability = null`.
- **Klein beginnen**: één munteenheid, één verkoopkanaal, één smederij, één runentafel, vijf niveaus per ambacht.

### 3.4 Alchemy — zelf nieuwe items maken

**Regels (deterministisch, in `packages/shared/src/crafting/alchemyRules.ts`)**

Een brouwsel is een lijst van 2–3 items uit de inventory. Per poging:

1. **Categorie** = dominante categorie van de inputs (reagent > food > potion-rest > curio), met een vaste prioriteitstabel.
2. **Sterkte** = som van `potency` van de inputs, gecapt op 3.
3. **Stabiliteit** = 1 − (aantal verschillende reagentia − 1) × 0,12 − (aantal items met `volatile`-tag) × 0,15, begrensd op 0,25–1,0.
4. **Duur** = 6 + 3 × sterkte wereldminuten (in echte seconden omgerekend via de bestaande klok; de actieduur zelf blijft 14 s zoals nu).
5. **Succes- en faalkans**: `p_success = clamp(0,35 + 0,4 × stabiliteit + 0,05 × alchemy_niveau, 0,2, 0,95)`. Bij mislukking: 60% een leuke misser (`soot_puff` of `hiccup_mist`, bestaand), 40% een bijproduct (`soot` of `sludge`).
6. **Kwaliteit**: bij succes `poor` (10%), `common` (60%), `fine` (25%), `masterwork` (5%), verschoven door niveau en stabiliteit.
7. **Bijproduct**: bij elk succes 30% kans op 1 `soot` of `rune_dust` (afhankelijk van de inputs); bijproducten zijn echte catalogusitems en voeding voor smeden en runen.
8. **Grondstoffen**: alle inputs worden verbruikt, ook bij falen. Een ontdekt recept kost daarna dezelfde inputs.
9. **Nieuwe items**: een combinatie die nog niet in de catalogus staat, krijgt een deterministische slug `brew_<hash8>` en een engine-bepaald effectprofiel. De LLM krijgt daarna één keer de opdracht voor naam, beschrijving, lore en `visual_hint` binnen het schema; bij ongeldige uitvoer valt de naam terug op een Engelse sjabloonnaam (`Unnamed <Category> <n>`).
10. **Grimoire**: ontdekte recepten komen in `alchemy_recipes` met `discovered_day`, `times_crafted`, `last_crafted_day` en `is_favorite`.

**Voorbeeld**

`night_dew` + `glow_powder` + `herbal_leaf`: sterkte 2, stabiliteit 0,76, succes 65% op niveau 1, duur 12 wereldminuten, kwaliteit `common`; bij succes een nieuw `brew_<hash8>`-item met effect `night_vision` (bestaand effecttype) en 30% kans op `soot`.

**Gesloten grondstofketen**

| Grondstof | Bron (actie of ambacht) | Frequentie |
| --- | --- | --- |
| `herbal_leaf`, `dried_leaf` | bestaande `pick_beans` en `collect_leaf` krijgen een additief `yields`-veld; nieuwe `gather_herbs` bij de keukentuin | max 2 per werelddag per bron |
| `pond_water`, `river_moss`, `glass_shard` | bestaande vijveracties + nieuwe `gather_pond_materials` | max 2 per werelddag |
| `night_dew` | nieuwe `collect_dew` bij de donkere gaarde, alleen tussen 20:00 en 06:00 | 1 per werelddag |
| `iron_ore`, `copper_scrap`, `strange_stone` | nieuwe `gather_ore` bij de donkere gaarde (rotsachtige wortels) | 2 per werelddag, 15% `strange_stone` |
| `wood` | nieuwe `gather_wood` bij de donkere gaarde | 2 per werelddag |
| `charcoal` | smederijrecept 2 `wood` → 1 `charcoal` (30 s) | zoveel als nodig |
| `leather_scrap` | nieuwe `collect_scrap` bij de nachtmarkt (oude riemen en banden) | 2 per werelddag |
| `soot`, `slag`, `rune_dust` | bijproducten van alchemy, smeden en runen | per poging |
| `ink`, `parchment` | bestaande archief-/terminalacties krijgen `yields` | 1 per werelddag |

Alle nieuwe oogstacties zijn **locatieacties** in `town-layout.json` met een `yields`-blok en een dagteller per bron in de wereldstaat. `scavenge_yard` blijft als vangnet met de bestaande limiet.

**Dagelijkse behoefte (doel: 2 brouwsels, 1–2 smeedstukken, 1–2 runen per werelddag)**

| Item | Per dag nodig | Broncapaciteit per dag |
| --- | --- | --- |
| kruiden/bladeren | 3–4 | 4 (2 bronnen) |
| water/mos/glas | 2–3 | 3 |
| nachtdauw | 1–2 | 1 + 1 uit bijproduct |
| erts/schroot | 3–4 | 4 |
| hout | 2–3 | 2 + 1 uit sloop |
| leer/schroot | 1–2 | 2 |
| steenkool | 2–3 | onbeperkt uit hout (2 hout = 1 kool) |

De keten sluit: oogsten levert de basis, ambachten leveren bijproducten, en de daglimieten van de oogstbronnen voorkomen oneindige voorraad. De 3×-klok verkort de echte dag naar 8 uur; de actieduren blijven in echte seconden zoals nu, dus de oogstcapaciteit is per werelddag begrensd en niet per echte seconde.

### 3.5 Smederij — wapens, armour en uitrusting

**Plek en gebouw**

- Nieuwe POI `smithy` op een vrije plek in de open hearth-ring, rond (53, −12), buiten de bestaande flats en colliders. De dichtstbijzijnde POI's zijn de nachtmarkt (−52, −8) en het atelier (0, 0); de afstand is ruim 50 m. De plek ligt op een nieuwe flat van 0,55 m (gelijk aan het atelier) met een eigen waypoint `forge_yard` en twee paden naar de bestaande graaf. `v21Pois.test.ts` en `world-graph.test.ts` bewaken de afstand en de graaf.
- `collision-world.json` krijgt één gebouw `smithy` (ongeveer 9 × 8 m) en de deur op de zuidkant. `interiors/smithy.json` is een kamer van 10 × 9 m met props: `anvil`, `forge_oven`, `bellows`, `quench_trough`, `tool_rack`, `workbench`. Alle props krijgen een TRELLIS-item of -prop met de vaste stijl; de eerste versie gebruikt de bestaande placeholder- en hot-swaproute.
- De smidse-acties (`smith_item`, `repair_item`) zijn **v21-acties** met een bestemming (`smithy`), net als `brew_potion` en `craft_at_station`. Daardoor blijven ze buiten de locatieactietelling van `world-graph.test.ts` (84) en `freeRoam.test.ts` (83). De smidse krijgt wel 4 sfeer-/locatieacties (`stoke_forge`, `polish_anvil`, `sort_scrap_metal`, `warm_claws_by_forge`) zodat elke locatie aan de bestaande 4–8-actieregel voldoet; die tellen wel mee (zie 4.2).

**Materialen en hitte**

| Materiaal | Waarde | Waarvan gemaakt |
| --- | --- | --- |
| `copper_ingot` | 5 | 2 `copper_scrap` + 1 `charcoal` |
| `iron_ingot` | 7 | 2 `iron_ore` + 1 `charcoal` |
| `bronze_ingot` | 9 | 1 `copper_ingot` + 1 `iron_ingot` + 1 `charcoal` |
| `charcoal` | 2 | 2 `wood` |
| `leather` | 4 | 2 `leather_scrap` + 1 `pond_water` |
| `wood` | 1 | oogst |
| `rune_dust` / `slag` | bijproduct | alchemy / smeden |

**Smeedstappen** (elke stap is deterministisch en kost tijd; de totale duur is de som):

1. **Verhitten** (`heat`): 20 s, verbruikt 1 brandstof (`charcoal` of `wood`; hout geeft −1 hitte). Hitte = 1–3, afhankelijk van brandstof en oven.
2. **Hameren** (`hammer`): 15 s per slag; aantal slagen = 2 + metaalzwaarte (1–3). Elke slag vraagt een hittecheck; te koud hameren geeft een foutkans.
3. **Afkoelen** (`quench`): 10 s in de blusbak; verbruikt 1 `pond_water`. Verkeerd afkoelen (heet metaal in koud water zonder temperen) verlaagt de kwaliteit.
4. **Temperen** (`temper`): 25 s, verbruikt 1 `charcoal`; verhoogt duurzaamheid en kwaliteit.

Een volledig smeedstuk duurt 70–110 s en verhoogt `energy`-verbruik met 8 en `stress` met 3 (bestaande needs-schaal).

**Foutkansen en kwaliteit**

- Basiskans op succes: `p = clamp(0,55 + 0,06 × smithing_niveau + 0,05 × (hitte − 1) − 0,15 × (aantal ontbrekende stappen), 0,15, 0,95)`.
- Bij falen: 50% een krom stuk (`bent_scrap`, bijproduct), 30% kwaliteit één trap lager, 20% mislukking met verlies van de helft van de materialen.
- Kwaliteit: `poor` 0,6× waarde, `common` 1,0×, `fine` 1,35×, `masterwork` 1,8×. Kwaliteit beïnvloedt schade/bescherming (±10–25%), duurzaamheid en verkoopprijs.
- Duurzaamheid: `max_durability` = 40 (koper) / 70 (ijzer) / 90 (brons), × kwaliteitsfactor. Gebruik in de wereld (oogsten, lopen, gevecht-achtige acties) verlaagt de duurzaamheid met 1 per 10 acties; bij 0 is het item `broken` en alleen te repareren.
- Reparatie: `repair_item` kost 1 materiaal van hetzelfde metaal en 20 s; herstelt 50% van de duurzaamheid, maximaal tot `max_durability`.

**Stats**

| Soort | Stats (in `item_catalog.stats_json`) |
| --- | --- |
| Wapen | `damage` 3–12, `reach` 1,0–2,2 m, `speed` 0,8–1,4 |
| Armour | `protection` 1–8, `weight` 0,5–6,0 kg |
| Gereedschap | `tool_bonus` (oogstopbrengst +1 bij bepaalde acties), `slots` 0–2, `carry_bonus` 0–4 |

De stats werken echt in de engine: een uitgerust wapen verhoogt de schade-uitkomst van de bestaande `spar`-actie; armour verlaagt de schade bij `spar`; een uitgerust gereedschap verhoogt de oogstopbrengst van de bijbehorende oogstactie met 1 (binnen de daglimiet). Zonder uitrusting blijft alles werken zoals nu.

**Recepten (eerste set)**

| Recept | Inputs | Niveau | Duur |
| --- | --- | --- | --- |
| `copper_sickle` | 2 `copper_ingot`, 1 `wood`, 2 `charcoal` | 1 | 80 s |
| `copper_pick` | 2 `copper_ingot`, 1 `wood`, 2 `charcoal` | 1 | 85 s |
| `iron_dagger` | 2 `iron_ingot`, 1 `leather`, 2 `charcoal` | 2 | 90 s |
| `leather_vest` | 3 `leather`, 1 `copper_scrap` | 2 | 70 s |
| `bronze_sword` | 3 `bronze_ingot`, 1 `leather`, 3 `charcoal` | 3 | 110 s |
| `iron_armour` | 4 `iron_ingot`, 2 `leather`, 3 `charcoal` | 4 | 120 s |
| `master_hammer` | 3 `bronze_ingot`, 1 `wood`, 1 `rune_dust` | 5 | 130 s |

**Meesterschap**: niveau 1–5, xp per geslaagd stuk 10 + 2 × kwaliteitstrap; niveau 3 ontgrendelt brons, niveau 4 ijzeren armour, niveau 5 het meestergereedschap. Faalkans daalt per niveau (zie formule).

### 3.6 Runentafel — enchanten

**Plek**: de runentafel is een prop in het bestaande Alchemie-Atelier (hoek bij het raam), geen nieuw gebouw en geen nieuwe POI. Zo blijven de POI's vrij en hoeft de wereldkaart niet te veranderen. De tafel heeft een eigen TRELLIS-prop en een interactiepunt.

**Runenhiërarchie**

| Rune | Niveau | Ontstaat uit | Effect (engine) |
| --- | --- | --- | --- |
| `rune_ember` | I | 1 `rune_dust` + 1 `glow_powder` | +1 opbrengst bij oogsten (max 1 per dag extra) |
| `rune_quill` | I | 1 `rune_dust` + 1 `ink` | +10% xp bij leren en schrijven |
| `rune_pebble` | I | 1 `rune_dust` + 1 `river_moss` | lichtere stappen: `maxStepUp` +0,04 (buiten, alleen Alder) |
| `rune_spark` | II | 2 `rune_dust` + 1 `strange_stone` + 1 `rune_ember` | scherpere reacties: +10% succes bij alchemy |
| `rune_ward` | II | 2 `rune_dust` + 1 `iron_ingot` + 1 `rune_pebble` | armour-bescherming +1 |
| `rune_tide` | III | 3 `rune_dust` + 1 `glass_shard` + 1 `rune_spark` + 1 `rune_quill` | +1 extra oogstopbrengst per dag en +5% verkoopprijs |

**Slots en regels**

- Uitrusting heeft 0–2 enchant-slots (`item_catalog.enchant_slots`), afhankelijk van soort en kwaliteit: wapen 1 (2 bij `masterwork`), armour 1, gereedschap 1.
- `enchant_item` zet een rune in een vrij slot. Sterkte = runeniveau (I–III). Een tweede rune van hetzelfde type in hetzelfde item mag niet.
- **Instabiliteit**: `p_stable = clamp(0,70 + 0,05 × runecrafting_niveau − 0,10 × (runeniveau − 1) − 0,10 × (aantal al gevulde slots), 0,25, 0,95)`. Bij instabiliteit: 50% ontlaadt de rune (rune weg, slot leeg), 30% breekt de rune (weg) en 20% blijft de rune zwak (effect half, duurzaamheid −10).
- **Verwijderen**: `disenchant_item` haalt een rune uit een slot; 50% kans dat de rune heel terugkomt, anders wordt hij `rune_dust`. Duur 15 s.
- **Overdragen**: `transfer_rune` (alias van disenchant + enchant in één actie) verplaatst een rune naar een ander item met dezelfde stabiliteitsregel; 25 s.
- **Effecten zijn echt**: de engine leest de actieve runen uit `inventory_items.enchantments_json` bij de betreffende actie (oogst, leren, alchemy, armour, stappen). Geen rune = geen effect; geen cosmetische stats.
- **Meesterschap**: `runecrafting` 1–5; niveau 2 ontgrendelt niveau-II-runen, niveau 4 niveau III, niveau 5 verlaagt instabiliteit met 0,05 extra.

### 3.7 Economie — munteenheid, handel en balans

**Munteenheid**: één munt, de **Ember** (amber-koperen munt met een klein vlamteken), eenheid 1, geen centen, geen bank, geen leningen. Saldo staat als geheel getal in `economy_account.balance`.

**Verkoopkanaal — vier opties vergeleken**

| Optie | Voordeel | Nadeel | Oordeel |
| --- | --- | --- | --- |
| Marktkraam/stalletje op vrije plek | zichtbaar, past bij bezoekers | nieuwe POI, nieuwe colliders, nieuwe UI, beheerlast | verworpen voor nu |
| Prikbord met bestellingen | past bij `/bounties` | veel nieuwe UI en regels, vraag is statisch | verworpen |
| Vaste handelaar-NPC | eenvoudig, deterministisch, geen nieuwe POI | minder zichtbaar voor bezoekers | **gekozen** |
| Bezoekers via winkeltje en cadeauloket | sociaal | afhankelijk van bezoekers, niet zelfvoorzienend | verworpen als hoofdpad |

**Gekozen kanaal**: koopman **Echo** op de bestaande **Nachtmarkt** (−52, −8). Echo bestaat al in de wereld (acties `haggle_with_echo`, `fold_cloth`). Echo koopt door Alder gemaakte items via `sell_item` en verkoopt grondstoffen en blauwdrukken via `buy_item`. Bezoekers kunnen via het bestaande `/wants`- en `/bounties`-systeem blijven vragen om items; die vraag verhoogt de prijs (zie hieronder). Geen nieuw gebouw, geen nieuwe POI, geen nieuwe pagina.

**Prijsformule (deterministisch)**

`prijs = ceil((materiaalkosten × ambachtfactor + tijdwaarde) × kwaliteit × zeldzaamheid × enchant × vraag × verzadiging)`

- materiaalkosten: som van de referentiewaarden van de inputs (zie 3.5 en de tabel in 3.4);
- ambachtfactor: alchemy 1,6; smeden 1,8; runen 2,2;
- tijdwaarde: 1 Ember per 120 s actieduur (naar boven afgerond);
- kwaliteit: 0,6 / 1,0 / 1,35 / 1,8;
- zeldzaamheid: common 1,0; uncommon 1,2; rare 1,5;
- enchant: geen 1,0; rune I 1,25; rune II 1,45; rune III 1,70;
- vraag: +20% als het item in een open `/wants`- of `/bounties`-verzoek staat, anders 1,0;
- verzadiging: −10% per extra verkocht exemplaar van dezelfde slug op dezelfde werelddag, minimaal 0,6;
- Echo betaalt 85% van de prijs (15% handelsmarge) en koopt maximaal 6 items per werelddag, met een dagbudget van 120 Embers. Zo kan Alder niet eindeloos spullen dumpen.

**Uitgeven (geldputten)**

| Uitgave | Prijs | Effect |
| --- | --- | --- |
| Grondstoffen bij Echo (`buy_item`) | 1,5× referentiewaarde | vult tekorten aan |
| Brandstof (steenkool) | 2 per stuk | smeden |
| Gereedschap | 24–42 | hogere oogstopbrengst |
| Blauwdrukken | 18–30 | ontgrendelt een recept zonder het eerst toevallig te ontdekken |
| Reparatie | 3 per reparatie | herstelt duurzaamheid |
| Standgeld nachtmarkt | 2 per werelddag | vaste last voor het verkooprecht |
| Inrichting (display, kruk, lamp) | 10–25 | sfeer en `comfort`-behoefte |

**Dagbalans (voorbeeld, niveau 1–2)**

| Post | Bedrag (Embers) |
| --- | --- |
| Verkoop 2 koperen sikkels (common, 12 per stuk) | +24 |
| Verkoop 2 brouwsels (common, 10 per stuk) | +20 |
| Verkoop 1 rune (I, 18) | +18 |
| **Inkomsten** | **+62** |
| Grondstoffen en steenkool | −12 |
| Standgeld | −2 |
| Reparatie | −3 |
| **Uitgaven** | **−17** |
| **Netto per werelddag** | **+45** |

Doelband na 10 gesimuleerde werelddagen: netto 15–35 Embers per dag gemiddeld, met een spaartegoed dat groeit maar begrensd blijft door het dagbudget van Echo, de verzadiging en de uitgaven. De 3×-klok verandert de verhouding niet: alle limieten en prijzen zijn per werelddag gedefinieerd.

**Grootboek**: elke mutatie is één regel in `economy_ledger` (`ts`, `day`, `kind`: `sale` / `purchase` / `fee` / `repair` / `blueprint` / `adjust`, `item_slug`, `quantity`, `unit_price`, `amount`, `balance_after`, `counterparty`). `balance_after` moet altijd gelijk zijn aan het vorige saldo plus `amount`; een test controleert dat de som van alle regels gelijk is aan het saldo.

### 3.8 Professies en meesterschap

**Algemeen ervarings- en meesterschapsmodel (antwoord 1d van Merlijn, 18 december 2026)**

Meesterschap geldt voor **alle bezigheden** van Alder, niet alleen de vier ambachten. Het model is één tabel en één config, overzichtelijk en uitbreidbaar:

- **Tabel** `professions` met per bezigheid (`activity_id`) een niveau 1–5 en xp. Dezelfde tabel en dezelfde xp-drempels (0 / 20 / 50 / 100 / 200) gelden voor iedereen.
- **Config** `apps/server/config/professions.json` bepaalt per bezigheid: `id`, `label`, `xp_per_success`, `xp_per_failure` (klein, bijvoorbeeld 1), `xp_per_new_discovery`, `daily_xp_cap`, en per niveau `unlocks` en `bonuses`. Een nieuwe bezigheid toevoegen is één blok in de config; geen nieuwe tabel en geen nieuwe code.
- **Eerste set bezigheden**: de vier ambachten (`alchemy`, `smithing`, `runecrafting`, `trading`) plus de bestaande wereldbezigheden (`gathering`, `cooking`, `learning`, `social`, `exploring`). De bestaande `hobby_skills` blijft voor de hobby's en wordt niet dubbel gevuld; de PromptBuilder leest beide.
- **Effect van niveau (generiek)**: elke bezigheid heeft een kleine, vaste bonus per niveau: minder faalkans, betere kwaliteit of meer opbrengst, afhankelijk van wat bij die bezigheid past. De bonus staat in de config, niet in de code. Zo wordt Alder aantoonbaar beter in alles wat hij vaker doet.
- **Anti-grind**: xp per succes, een dagelijkse xp-cap per bezigheid, en geen xp voor het herhalen van dezelfde actie op dezelfde dag zonder nieuw resultaat. Faalpogingen geven hooguit 1 xp.
- **UI**: één overzicht met alle bezigheden, niveau en xp-balk; standaard gesorteerd op hoogste niveau. Uitklappen toont wat het volgende niveau ontsluit.
- **Uitbreidbaar**: later kunnen bezigheden bijkomen (vissen, muziek, tuinieren) zonder schemawijziging. Het model is bewust klein gehouden en wordt later nog eens nagekeken.

De vier ambachten in detail: niveau 1–5, xp-drempels 0 / 20 / 50 / 100 / 200 (gelijk aan de bestaande `hobby_skills`-tiers, zodat de UI één taal spreekt).

| Niveau | Alchemy | Smeden | Runen | Handel |
| --- | --- | --- | --- | --- |
| 1 | vrije menging 2 items | koperen gereedschap | rune I | verkopen aan Echo |
| 2 | 3 items, betere stabiliteit | ijzeren wapen, leren vest | rune II | 1 extra verkoop per dag |
| 3 | `fine`-kans +10% | brons | — | prijs +5% |
| 4 | bijproductkans +10% | ijzeren armour | rune III | 2 extra verkopen per dag |
| 5 | `masterwork`-kans +5% | meestergereedschap | instabiliteit −0,05 | prijs +10% |

- xp: alchemy 6 per brouwsel (12 bij nieuw recept), smeden 10 + 2 × kwaliteitstrap, runen 8 per rune (15 bij niveau II/III), handel 3 per verkoop (6 bij vraag-item).
- `professions` is de bron voor niveau en xp; `hobby_skills` blijft bestaan voor de bestaande hobby's en wordt niet dubbel gevuld. De PromptBuilder leest beide.
- Anti-herhaling: de bestaande `crafting_limits` blijven gelden (6 nieuw/dag, 3 brouwsels, 4 ambachtsitems, 24 totaal). Daarbovenop: smeden max 3 per dag, runen max 2 per dag, verkopen max 6 per dag. Dezelfde combinatie twee keer op één dag levert geen extra xp voor het tweede exemplaar.

---

## 4. Technische uitwerking

### 4.1 Datamodel en migraties

Eén nieuwe migratie `20261218_crafting_economy.sql`, additief en idempotent (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN` met defaults). Bestaande CHECK-constraints worden niet herbouwd.

**Bestaande tabellen — nieuwe kolommen**

| Tabel | Kolom | Type / default | Doel |
| --- | --- | --- | --- |
| `item_catalog` | `item_kind` | TEXT NOT NULL DEFAULT `'misc'` | `misc`, `material`, `potion`, `weapon`, `armor`, `tool`, `rune`, `blueprint`; omzeilt de bestaande category-CHECK |
| `item_catalog` | `stats_json` | TEXT NULL | wapen-, armour- en gereedschapsstats |
| `item_catalog` | `enchant_slots` | INTEGER NOT NULL DEFAULT 0 | 0–2 |
| `item_catalog` | `base_value` | INTEGER NOT NULL DEFAULT 1 | referentiewaarde in Embers |
| `item_catalog` | `rarity` | TEXT NOT NULL DEFAULT `'common'` | common/uncommon/rare |
| `inventory_items` | `quality` | TEXT NOT NULL DEFAULT `'common'` | poor/common/fine/masterwork |
| `inventory_items` | `durability` | INTEGER NULL | NULL = geen slijtage |
| `inventory_items` | `enchantments_json` | TEXT NOT NULL DEFAULT `'[]'` | lijst van `{slot, rune_slug, tier, stable}` |
| `inventory_items` | `equipped_slot` | TEXT NULL | `weapon` / `armor` / `tool` |
| `alchemy_recipes` | `discovered_day` | INTEGER NULL | grimoire |
| `alchemy_recipes` | `times_crafted` | INTEGER NOT NULL DEFAULT 0 | favorieten en xp |
| `alchemy_recipes` | `last_crafted_day` | INTEGER NULL | anti-herhaling |
| `alchemy_recipes` | `is_favorite` | INTEGER NOT NULL DEFAULT 0 | grimoire |
| `alchemy_recipes` | `recipe_kind` | TEXT NOT NULL DEFAULT `'brew'` | brew/smith/rune |

**Nieuwe tabellen**

```sql
CREATE TABLE IF NOT EXISTS professions (
  profession TEXT PRIMARY KEY,          -- alchemy | smithing | runecrafting | trading
  level INTEGER NOT NULL DEFAULT 1,
  xp INTEGER NOT NULL DEFAULT 0,
  updated_day INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS economy_account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  balance INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS economy_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  day INTEGER NOT NULL,
  kind TEXT NOT NULL,                    -- sale|purchase|fee|repair|blueprint|adjust
  item_slug TEXT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL,               -- positief = inkomst, negatief = uitgave
  balance_after INTEGER NOT NULL,
  counterparty TEXT NOT NULL DEFAULT 'echo',
  note TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_economy_ledger_day ON economy_ledger(day);

CREATE TABLE IF NOT EXISTS craft_recipes (
  slug TEXT PRIMARY KEY,                 -- bv. copper_sickle, rune_ember
  kind TEXT NOT NULL,                    -- smith | rune
  output_slug TEXT NOT NULL,
  inputs_json TEXT NOT NULL,             -- [{slug, qty}]
  station TEXT NOT NULL,                 -- smithy | rune_table
  min_level INTEGER NOT NULL DEFAULT 1,
  duration_sec INTEGER NOT NULL,
  fuel_slug TEXT NULL,
  blueprint_cost INTEGER NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS daily_yields (
  day INTEGER NOT NULL,
  source TEXT NOT NULL,                  -- actie-id of bronnaam
  item_slug TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, source, item_slug)
);
```

- `craft_recipes` wordt gevuld uit `apps/server/config/crafting.json` (nieuw configbestand, zelfde stijl als `alchemy.json`) bij het opstarten, net als de seed-catalogus.
- `economy_account` krijgt één rij (id=1, saldo 0). Bestaande databases krijgen die rij via `INSERT OR IGNORE`.
- Backfill: bestaande `item_catalog`-rijen krijgen `item_kind` op basis van hun category (`reagent` → `material`, `potion` → `potion`, `food` → `material`, `artifact`/`curio` → `misc`) en `base_value` 1; bestaande `inventory_items` krijgen `quality='common'`, `durability=NULL`, `enchantments_json='[]'`. Geen bestaande waarde verandert.
- De migratie is reversibel genoeg voor een backup: vóór deploy een kopie van `data/alders-hollow.sqlite` (bestaande deployprocedure).

### 4.2 Engine: acties, voorwaarden, kosten en contracten

**Nieuwe v21-acties** (in `V21_ACTION_IDS` en `V21_ENGINE_ACTION_IDS`; 31 → 40, 83 → 92):

| Actie | Voorwaarden | Kosten / duur | Effect |
| --- | --- | --- | --- |
| `smith_item` | in smidse, recept bekend of niveau hoog genoeg, inputs + brandstof in inventory, daglimiet | inputs + brandstof, 70–130 s, energy −8, stress +3 | nieuw item of faaluitkomst; xp; TRELLIS-job |
| `repair_item` | item in inventory met durability < max, 1 materiaal | 1 materiaal, 20 s | durability +50% |
| `craft_rune` | bij runentafel (atelier), inputs, niveau, daglimiet | inputs, 25–40 s | rune-item; xp; TRELLIS-job |
| `enchant_item` | item met vrij slot, rune in inventory | rune, 20 s | rune in slot of instabiliteitsuitkomst |
| `disenchant_item` | item met rune in slot | 15 s | rune terug (50%) of `rune_dust` |
| `transfer_rune` | bronitem met rune, doelitem met vrij slot | 25 s | rune verplaatst of instabiliteit |
| `sell_item` | bij Echo (nachtmarkt), item in inventory, daglimiet en dagbudget | 10 s | Embers + ledgerregel; item weg |
| `buy_item` | bij Echo, saldo toereikend | 10 s | item + ledgerregel |
| `equip_item` / `unequip_item` | item in inventory, juiste `item_kind` | 5 s | `equipped_slot` gezet/leeg |

**Nieuwe locatieacties** (in `town-layout.json`):

- Fase 2: `gather_herbs` (keukentuin), `gather_wood` (donkere gaarde), `gather_ore` (donkere gaarde), `collect_scrap` (nachtmarkt), `collect_dew` (donkere gaarde, nachtvenster), `gather_pond_materials` (vijver). Dat zijn 6 nieuwe locatieacties: `world-graph.test.ts` 84 → 90 en `freeRoam.test.ts` 83 → 89. (Als de vijver- en dauwacties via `yields` op bestaande acties lopen, is de verschuiving +4: 84 → 88 en 83 → 87. Het plan kiest de 6 expliciete acties en noemt beide getallen zodat de bouwronde de assertie bewust bijwerkt.)
- Fase 3: smidse-locatie met 4 locatieacties (`stoke_forge`, `polish_anvil`, `sort_scrap_metal`, `warm_claws_by_forge`): 90 → 94 en 89 → 93. Plus 1 locatie (`smithy`), 1 waypoint (`forge_yard`), 2 paden. `world-graph.test.ts` (14 locaties, 19 waypoints, 33 knopen, 44 paden) en `freeRoam.test.ts` schuiven dan mee; `v21Pois.test.ts` krijgt de nieuwe POI en de afstandscheck.
- Fase 4: runentafel is een prop in het atelier en voegt geen locatie of locatieactie toe.
- `sheet_version` in `character-core.json`: 4 → 5 in Fase 2 (nieuwe acties en vaardigheden in het breincontract). `extraLimitsInteriors.test.ts` controleert dat.
- `V21_ACTION_IDS` 31 → 40; `V21_ENGINE_ACTION_IDS` 83 → 92. De bestaande acties en aliassen blijven ongewijzigd.

**Validatie en voorwaarden**

- `validateInventoryParams` in `decisions.ts` krijgt de nieuwe acties en controleert slugs tegen de catalogus, aantallen 1–3 en de aanwezigheid in de inventory. Ongeldige slugs of ontbrekende inputs geven een nette afwijzing, geen crash.
- `v21ActionDef` in `WorldEngine.ts` krijgt per actie de voorwaarden, duur en need-delta's; `v21ActionDestination` mapt `smith_item`/`repair_item` naar `smithy`, `craft_rune`/`enchant_item` naar het atelier en `sell_item`/`buy_item` naar de nachtmarkt.
- Cooldowns: dezelfde actie op dezelfde locatie binnen 30 s is niet toegestaan (bestaande anti-herhalingsregel), behalve `sell_item` met verschillende items.
- Emoties en needs: smeden en runen verhogen `stress` licht en verlagen `energy`; een geslaagd meesterstuk geeft een korte `pride`-bump in de bestaande emotievelden; verkoop geeft `satisfaction`.

### 4.3 LLM: schema's, validatie, fallback en Engelse prompts

**Nieuwe actie-params in `DecisionV21Schema`** (Zod, strikt, `.strict()`):

```ts
const SmithItemParams = z.object({ recipe: z.string().min(1), fuel: z.enum(["charcoal", "wood"]).optional() }).strict();
const RepairItemParams = z.object({ item_slug: z.string().min(1) }).strict();
const CraftRuneParams = z.object({ recipe: z.string().min(1) }).strict();
const EnchantItemParams = z.object({ item_slug: z.string().min(1), rune_slug: z.string().min(1), slot: z.number().int().min(0).max(1).optional() }).strict();
const DisenchantItemParams = z.object({ item_slug: z.string().min(1), slot: z.number().int().min(0).max(1) }).strict();
const TransferRuneParams = z.object({ from_slug: z.string().min(1), to_slug: z.string().min(1), slot: z.number().int().min(0).max(1) }).strict();
const SellItemParams = z.object({ item_slug: z.string().min(1), quantity: z.number().int().min(1).max(3).default(1) }).strict();
const BuyItemParams = z.object({ item_slug: z.string().min(1), quantity: z.number().int().min(1).max(2).default(1) }).strict();
const EquipItemParams = z.object({ item_slug: z.string().min(1), slot: z.enum(["weapon", "armor", "tool"]) }).strict();
```

**LLM-naamgeving voor nieuwe items** (`ItemNamingSchema`):

```ts
const ItemNamingSchema = z.object({
  display_name: z.string().min(2).max(48).regex(/^[A-Za-z0-9 '\-]+$/),
  description: z.string().min(8).max(160),
  lore: z.string().max(240).optional(),
  visual_hint: z.enum(["bottle", "vial", "flask", "jar", "ingot", "blade", "hammer", "vest", "ring", "rune_stone", "pouch"]),
}).strict();
```

- De engine geeft de LLM alleen de engine-uitkomst mee (categorie, sterkte, kwaliteit, effectnaam, toegestane `visual_hint`-lijst). De LLM mag geen effect, prijs of statistiek kiezen.
- Validatie: Zod parse; bij fout één repair-poging met de foutmelding; daarna deterministische fallbacknaam en standaardbeschrijving. Nooit een item zonder catalogusrij.
- Engelse prompts: de bestaande systeem-prefix en `ACTION_GUIDE` in `PromptBuilder.ts` krijgen een nieuwe sectie `CRAFTING & TRADE`:
  - "You may gather, brew, smith, enchant and trade. The engine decides all outcomes; you choose what to attempt and why."
  - "Prefer actions that use items you already own. Do not wait for gifts to make something new."
  - "Sell only items you made or no longer need. Keep at least one tool and one weapon if you have them."
  - "Never invent item names, effects or prices in your decision JSON. Use only the listed action IDs and slugs from available_actions."
- De karakterstem (`calm` / `spicy` / `unhinged`, standaard `spicy`) wordt via de bestaande `resolveCharacterVoice` in de systeem-prefix gezet en beïnvloedt alleen toon en `why`/`speech`-tekst, niet de regels.
- `available_actions` in `buildPayload` krijgt de nieuwe acties alleen als de voorwaarden waar zijn (locatie, inventory, niveau, daglimiet), zodat het tokenbudget onder 2200 blijft. De bestaande trimstappen blijven.
- Anti-herhaling: de bestaande `last_actions`-regel en de daglimieten in `available_actions` voorkomen dat Alder dezelfde mislukte actie blijft herhalen.

### 4.4 REST, WebSocket en bestaande contracten

Bestaande endpoints blijven ongewijzigd van vorm; nieuwe velden zijn additief.

| Endpoint | Wijziging |
| --- | --- |
| `GET /api/v1/inventory` | blijft; `catalog` en `satchel` krijgen per item de nieuwe velden (`item_kind`, `quality`, `durability`, `enchantments`, `stats`, `base_value`). Nieuwe sleutels `equipped` en `professions` (alleen lezen). |
| `GET /api/v1/crafting` (nieuw) | recepten (`craft_recipes` + ontdekte `alchemy_recipes`), daglimieten, `daily_yields`-status, `professions`. |
| `GET /api/v1/economy` (nieuw) | `balance`, `currency: "ember"`, laatste 50 ledgerregels, dagtotalen in/uit, Echo-dagbudget en resterende verkopen. |
| `POST /api/v1/economy/sell` en `POST /api/v1/economy/buy` (nieuw, admin/engine-token) | handmatige correctie of test; de normale weg is de engine-actie. |
| `GET /api/v1/now` | `position.y` en `companion.position.y` zijn nu echte vloerhoogte (Deel A); additief `economy.balance` en `professions` mogen mee, maar de UI haalt die uit de eigen endpoints. |
| `GET /api/v1/who` | additief `professions` en `balance`; bestaande velden blijven. |
| `GET /api/v1/facts` | additief `crafting`-blok (aantal recepten, meesterstukken, favoriete ambacht) en `economy`-blok (saldo, laatste verkoop). Bestaande facts blijven. |
| `GET /api/v1/world/layout` | smidse-locatie, waypoint en paden komen erbij (Fase 3). |
| `GET /api/v1/trellis/jobs/*` | ongewijzigd; nieuwe jobs voor smidse-items en runen gebruiken dezelfde route. |

**WebSocket-events** (`packages/shared/src/v21/events.ts`):

- `inventory_updated` (bestaand) krijgt de nieuwe itemvelden mee.
- Nieuw: `craft_completed` (`{ action, output_slug, quality, success, byproduct_slug? }`), `profession_level_up` (`{ profession, level }`), `economy_updated` (`{ balance, delta, kind, item_slug? }`), `item_equipped` (`{ item_slug, slot }`).
- `item_asset_ready` blijft ongewijzigd en wordt ook voor smidse- en runenitems gebruikt.

### 4.5 TRELLIS item-forge

De bestaande pipeline blijft: `InventoryEngine.ensureTrellisJob` maakt een job in `trellis_asset_jobs` met `brief_json`; `scripts/trellis/item-forge-worker.py` pollt `/api/v1/trellis/jobs/next`, wacht tot ComfyUI idle is, genereert en uploadt; de server zet het asset en zendt `item_asset_ready`; de UI hot-swapt zonder herstart.

**Prompts per itemtype** (basis: `trellis-style.json` met `prompt_template`, `style_suffix`, `negative_prompt`; itemdoel 0,24 m, 2200 tris, 512 px):

| Itemtype | Promptkern (Engels) | Placeholder tot het asset klaar is |
| --- | --- | --- |
| Brouwsel | `small low-poly alchemy {bottle|vial|flask|jar}, {color} liquid, cork stopper, amber rim light, midnight background, game-ready prop` | bestaande fles-placeholder met kleur uit `visual_hint` |
| Smeedstuk | `low-poly {copper|iron|bronze} {blade|hammer|vest|pick|sickle}, worn leather grip, warm forge highlights, game-ready prop` | bestaande gereedschaps-placeholder |
| Rune | `small carved rune stone, glowing {amber|cyan|violet} glyph, slate base, low-poly, game-ready prop` | platte steen-placeholder met glyph |
| Smeedprop | `low-poly blacksmith {anvil|forge oven|bellows|quench trough|tool rack|workbench}, soot and copper accents, game-ready prop` | bestaande prop-placeholder |
| Grondstof | `low-poly {ore chunk|wood bundle|herb sprig|scrap pile|leather scrap}, muted palette, game-ready prop` | bestaande materiaal-placeholder |

- **Wachttijd**: de worker draait op de home-GPU naast de llama-server. Hij start alleen als ComfyUI idle is; één job tegelijk. Richtlijn 30–90 s per item. Zolang een job open staat, toont de UI de placeholder; na `item_asset_ready` volgt de hot-swap.
- **Foutafhandeling**: bestaande `attempts`/`max_attempts` (3). Na 3 mislukkingen blijft de placeholder staan en wordt de job `failed`; de inventory blijft werken. Geen blokkade van de engine.
- **GPU-bezetting**: tijdens een bouwsessie draaien de llama-server en de worker. De worker heeft laagste prioriteit (wacht op idle); een bouwsessie start zelf geen TRELLIS-run. Bij een grote batch (meer dan 10 nieuwe items) worden jobs in de bestaande wachtrij gezet en niet parallel gestart.
- **Aantal jobs**: per nieuwe combinatie één job; bestaande items en hergebruikte slugs krijgen geen nieuwe job. Zo blijft de wachtrij klein.

### 4.6 UI en bijbel

**UI (bestaande stijl, donker thema, desktop en 390 px)**

- **Satchel-drawer** (`InventoryDrawer.tsx`): de bestaande tabs `satchel` / `grimoire` / `effects` blijven. In `satchel` komt per item een klein kwaliteitslabel (`poor`/`common`/`fine`/`masterwork`), een duurzaamheidsbalk en enchant-sloticonen. Nieuwe filterrij: `All / Materials / Potions / Weapons / Armor / Tools / Runes`. Op 390 px worden de rijen kaarten onder elkaar gezet; de drawer blijft een bottom-sheet.
- **Grimoire**: de bestaande `RecipeRow` toont `times_crafted`, `discovered_day` en een ster voor favorieten. Nieuwe sub-sectie `Smithing` en `Runecrafting` met dezelfde rijstijl; onbekende recepten tonen `???` en de vereiste materialen.
- **Ambachtpaneel**: één nieuw paneel in `WorldPanels.tsx` (`Crafting`), bereikbaar via de bestaande rail-knop naast `rail-inventory` en via het contextmenu bij atelier en smidse. Inhoud: vier tabbladen (Alchemy, Smithing, Runecrafting, Trade) met recepten, voorwaarden, kansen en een `Craft`-knop die dezelfde engine-actie aanroept. Geen nieuwe pagina-route.
- **Economie- en vaardigheidsoverzicht**: binnen hetzelfde paneel een tab `Trade` met saldo, laatste ledgerregels en de vier profielen met niveau en xp-balk. Het `Trade`-tabblad toont ook het dagbudget van Echo.
- **Toegankelijkheid**: kleur wordt altijd gecombineerd met tekst of icoon (kwaliteit, faalkans, stabiliteit); contrast voldoet aan de bestaande UI-audit; alle knoppen hebben `aria-label`.
- **Bestaande pagina's**: `/wants`, `/bounties`, `/admin`, `/developers` blijven ongewijzigd; `/developers` krijgt alleen een regel over de nieuwe endpoints.

**Concept-bijbelhoofdstukken (aan `BLUEPRINT.md` toe te voegen na hoofdstuk 19)**

- **Hoofdstuk 20 — De smidse**: waarom Alder zelf smeedt, de plek aan de oostrand van de hearth-ring, de vier stappen verhitten–hameren–afkoelen–temperen, de materialen en de regel dat de engine de kwaliteit bepaalt.
- **Hoofdstuk 21 — De runentafel**: runen als taal van de wereld, de hiërarchie I–III, slots, instabiliteit en het principe dat een rune een echt effect heeft en geen sieraad is.
- **Hoofdstuk 22 — De Ember**: de munt, koopman Echo op de nachtmarkt, de prijsformule in gewone taal, het grootboek en waarom er geen bank is.
- **Hoofdstuk 23 — Meesterschap**: de vier ambachten, de vijf niveaus, wat elk niveau ontsluit en hoe de stem van Alder (calm/spicy/unhinged) klinkt als hij over zijn werk praat.
- **Hoofdstuk 24 — De gesloten keten**: oogsten, bijproducten en ambachten als één kringloop, met de dagelijkse behoeftetabel en de regel dat giften aanvulling zijn.

### 4.7 Tests, bewijs en live-controle

**Basis**: 292 servertests (40 bestanden) en 129 webtests (17 bestanden). Elke fase eindigt met alle bestaande tests groen plus de nieuwe tests van die fase.

| Laag | Nieuwe tests |
| --- | --- |
| Shared unit | `alchemyRules.test.ts` (categorie, stabiliteit, kansen, kwaliteit, determinisme), `smithingRules.test.ts` (hitte, stappen, faalkansen, stats, duurzaamheid), `runeRules.test.ts` (hiërarchie, slots, instabiliteit, effecten), `economyRules.test.ts` (prijsformule, verzadiging, dagbudget, ledger-som), `professions.test.ts` (xp, niveaus, ontgrendelingen) |
| Server engine | `inventory.crafting.test.ts` (brouwen met nieuwe regels, bijproducten, grimoire), `smithing.test.ts` (smeden, falen, reparatie, stats in `spar`), `runecrafting.test.ts` (enchant, disenchant, transfer, echte effecten), `economy.test.ts` (sell/buy, ledger, dagbudget, inflatiegrens), `decisions.crafting.test.ts` (Zod-schema's, ongeldige uitvoer, fallback), `prompt.crafting.test.ts` (beschikbare acties, stem, tokenbudget) |
| Server API | `v21CraftingRoutes.test.ts` (`/inventory`-uitbreiding, `/crafting`, `/economy`, `/now`, `/who`, `/facts`), WebSocket-events |
| Web | `InventoryDrawer.crafting.test.tsx` (kwaliteit, duurzaamheid, slots, filters, 390 px), `CraftingPanel.test.tsx` (tabs, Craft-knop, foutmelding), `economyUi.test.tsx` (saldo, ledger, profielen) |
| Simulatie | bestaande 10-dagen-simulatie (`simulate:10d`) uitgebreid met ambachten en economie; controle op netto per dag, voorraad, geen negatief saldo, geen dubbele items |

**Acceptatiecriteria Deel B**

1. Alder kan zonder giften vanuit lege start binnen 3 werelddagen een eerste nieuw brouwsel maken en binnen 5 dagen een eerste smeedstuk verkopen aan Echo.
2. Elk nieuw item heeft een catalogusrij, een inventory-rij, een placeholder en een TRELLIS-job; na `item_asset_ready` is het model zichtbaar zonder herstart.
3. Faal-, kwaliteits- en bijproductkansen komen exact overeen met de formules en zijn deterministisch herhaalbaar met dezelfde seed.
4. Smeden, runen en handel werken via engine-acties; de LLM kan geen effect, prijs of item buiten de catalogus verzinnen.
5. De ledger klopt altijd: som van de regels = saldo; geen negatief saldo; Echo koopt niet meer dan 6 items of 120 Embers per werelddag.
6. De 10-dagen-simulatie blijft binnen de doelband (netto 15–35 Embers per dag gemiddeld) en Alder vertoont geen herhalingslus.
7. Alle bestaande tests blijven groen; de verschoven aantallen (locatieacties, locaties, waypoints, `sheet_version`) zijn bewust bijgewerkt en gedocumenteerd in de commit.

**Live-controle op alder.tovie.it.com (na elke deploy)**

1. `curl -s https://alder.tovie.it.com/api/v1/health` → `ok`.
2. `curl -s https://alder.tovie.it.com/api/v1/now` → `position.y` en `companion.position.y` volgen de hoogte (brug 1,3; altaar 3,47; De Roost 2,78).
3. `curl -s https://alder.tovie.it.com/api/v1/inventory` → nieuwe velden aanwezig, aantallen kloppen.
4. `curl -s https://alder.tovie.it.com/api/v1/crafting` en `/api/v1/economy` → recepten, profielen, saldo en ledgerregels; som van de regels = saldo.
5. `curl -s https://alder.tovie.it.com/api/v1/world/layout` → smidse aanwezig (Fase 3).
6. `curl -s https://alder.tovie.it.com/api/v1/facts` en `/api/v1/who` → crafting- en economieblokken.
7. Browser: desktop en 390 px; Satchel-drawer, Grimoire, Crafting-paneel; geen horizontale scroll; console zonder fouten.
8. Serverlog: geen onafgevangen fouten, geen TRELLIS-job die eindeloos blijft hangen; worker-log toont idle-wachtgedrag.
9. 10 minuten observatie: Alder gebruikt minstens één nieuwe actie en de 1 Hz-tick blijft stabiel.

### 4.8 Risico's en tegenmaatregelen

| Risico | Kans / impact | Tegenmaatregel |
| --- | --- | --- |
| Prestatie: hoogtecheck of navgrid vertraagt de tick of de browser | middel / hoog | één hoogtefunctie, hoogtearray per cel, eenmalige navgridbouw, meting in Fase 1, debug standaard uit |
| LLM-hallucinatie: verzonnen item, effect of prijs | middel / hoog | strikte Zod-schema's, slugs alleen uit `available_actions`, engine bepaalt uitkomst, repair-poging en fallback |
| Inflatie of oneindig geld | middel / hoog | Echo-dagbudget, verzadigingskorting, daglimieten, geldputten, 10-dagen-simulatie als poort |
| Te veel items / catalogusvervuiling | middel / middel | daglimiet nieuwe items, één TRELLIS-job per nieuwe combinatie, `item_kind`-filter in UI |
| TRELLIS-achterstand of GPU-bezetheid | hoog / laag | placeholder werkt altijd, worker wacht op idle, max 3 pogingen, wachtrij niet parallel, geen blokkade van de engine |
| Migratie van bestaande data | laag / hoog | additieve kolommen met defaults, geen CHECK-rebuild, backup vóór deploy, backfill-test op een kopie van de live database |
| Gedragsregressie van Alder (blijft oogsten of verkopen) | middel / middel | anti-herhalingsregel, daglimieten, `available_actions` alleen bij geldige voorwaarden, 10-dagen-simulatie |
| Dubbel alchemy-pad loopt uiteen | middel / middel | pure `alchemyRules`-module als enige regelbron; `AlchemyEngine` delegeert; test vergelijkt beide uitkomsten |
| Nieuwe POI botst met bestaande wereld | laag / middel | vrije plek (53, −12), `v21Pois.test.ts` en `world-graph.test.ts` als poort, kaart en reliëf alleen additief |
| Werktree-verschil (main mist `terrain.ts` en 3×-klok) | hoog / hoog | Fase 0 eerst integreren en groen maken; daarna pas Fase 1 |

### 4.9 Fasering

| Fase | Wat klaar is | Bewijs / oplevering | Afhankelijkheden |
| --- | --- | --- | --- |
| **0. Basis integreren** | `world-relief`, `time`, `library` en `main` samengevoegd; bestaande tests groen op de geïntegreerde stand | testrun 292+129 groen; live-stand gedocumenteerd | geen |
| **1. Deel A — hoogtecollisie** | profielen, hoogte in `MovementSystem`/`NavGrid`, y-contract, interieurdrempels, scene-y, `?debugWalk=1`, prestatietest | Alder over brug en altaartrap, Tik met eigen stappen, geen klifteleport, tick- en FPS-meting, tests groen | Fase 0 |
| **2. Grondstofketen en alchemyregels** | oogstacties met daglimieten, `alchemyRules`, bijproducten, grimoire-kolommen, `professions`, `sheet_version` 5, locatieactietellingen bijgewerkt | 3 dagen simulatie: eerste nieuw brouwsel zonder giften; determinismetest; tests groen | Fase 1 (hoogte voor oogstplekken) |
| **3. Smederij** | smidse-POI, interieur, props, `craft_recipes`, smeed- en reparatieregels, stats, uitrusting, TRELLIS-prompts | eerste smeedstuk verkoopbaar; stats werken in `spar`; tests groen; live-controle layout | Fase 2 |
| **4. Runentafel** | runentafel-prop in atelier, runenhiërarchie, slots, enchant/disenchant/transfer, echte effecten, meesterschap | enchant verandert aantoonbaar oogst, alchemy of stappen; instabiliteitstest; tests groen | Fase 2, 3 |
| **5. Economie** | Ember, Echo sell/buy, prijsformule, ledger, dagbudget, UI-tab Trade, endpoints `/crafting` en `/economy` | ledger-som klopt; 10-dagen-simulatie binnen doelband; live-controle | Fase 2, 3, 4 |
| **6. LLM-gedrag, balans en eindbewijs** | `CRAFTING & TRADE`-prompt, stem in ambachtsgedachten, anti-herhaling, balansronde, bijbelhoofdstukken 20–24 | 10-dagen-simulatie en live-observatie: Alder kiest zelfstandig ambachten en handel; geen herhalingslus; alle tests groen | Fase 1–5 |

Elke fase is los te testen en te deployen. De volgorde is bewust: Deel A eerst, omdat elke latere fase (oogstplekken, smidse, drempels) op correcte hoogte staat.

---

## 5. Antwoorden van Merlijn (18 december 2026)

Alle vijf vragen zijn beantwoord. Deze antwoorden zijn leidend voor de bouw.

1. **Munteenheid en verkoopkanaal**: akkoord. **Ember** en koopman **Echo** op de bestaande nachtmarkt zijn de enige munt en het enige verkoopkanaal.
2. **Smederij en runentafel**: akkoord. De **smederij** wordt een nieuw gebouw op (53, −12); de **runentafel** komt als hoek in het bestaande atelier.
3. **Stem in ambachtsgedachten**: `spicy` mag ook doorklinken in **namen en lore** van nieuwe items, naast `why` en `speech`. De engine-velden (effect, prijs, stats) blijven neutraal en deterministisch.
4. **Faalkansen en prijsmarge**: de voorgestelde kansen en de marge (Echo betaalt 85%, dagbudget 120 Embers) zijn goed. Alder moet wel **beter worden in alles wat hij doet** naarmate hij ervaring opdoet. Daarom is het algemene ervarings- en meesterschapsmodel in 3.8 opgenomen: één tabel, één config, uitbreidbaar naar alle bezigheden, overzichtelijk en later na te kijken.
5. **Nieuwe oogstacties**: akkoord. Zes nieuwe locatieacties; de testaantallen verschuiven van 84 → 90 en 83 → 89.

---

## 6. Afbakening en beslissingslog (ponytail)

- **Wel**: Deel A volledig; gesloten grondstofketen; deterministische alchemy-, smeed- en runenregels; één smidse; runentafel in het atelier; één munt en één handelaar; gedeeld vaardigheidsmodel; LLM alleen voor naam en lore; UI in bestaande drawer en één nieuw paneel; bijbelhoofdstukken 20–24.
- **Niet nu**: bank, leningen, beurs, meerdere munten, marktkraam-POI, aparte ambachtspagina's, tower lift, verdiepingen in interieurs, bezoekerswinkeltje, veiling, handel tussen NPC's, extra ambachten buiten de vier.
- **Bewust uitgesteld**: het samenvoegen van `AlchemyEngine` en `InventoryEngine` tot één klasse (eerst de pure regels delen, daarna eventueel opruimen); een echte lift (schema voorbereid); balansverfijning na de eerste 10-dagen-simulatie.
- **Niet aangeraakt in deze ronde**: live site, GPU, TRELLIS-worker, bestaande data, `main`-commit. Dit dossier is de enige oplevering.
