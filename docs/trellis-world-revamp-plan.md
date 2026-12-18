# TRELLIS-world-revamp: voorbereiding D1 (kaart) en D2 (oude gebouwen)

Status 18 december 2026: **voorbereid, niet gestart**. De TRELLIS-chat gebruikt de GPU nog voor tests, dus D1 en D2 wachten. Dit document legt de lijst, maten, prioriteit, het kaartplan en de POI-controle vast. De machineleesbare bron is `apps/server/config/trellis-buildings.json`; de controle staat in `packages/shared/test/v21Pois.test.ts` en draait mee met elke testrun.

## 1. Oude gebouwen en landmarks (D2)

Maten zijn de doelmaten van het nieuwe model in meters (breedte × diepte × hoogte). Voor gebouwen met een collision-footprint komen breedte en diepte exact overeen met `apps/server/config/collision-world.json`; de test bewaakt dat. Deuren, kamers en colliders blijven leidend en veranderen niet bij een modelwissel.

| Prioriteit | ID | Soort | Doelmaat W×D×H (m) | Interieur | Waarom deze prioriteit |
|---|---|---|---|---|---|
| P0 | `roost` | stenen uilentoren | 10 × 9 × 8,0 | ja (3,2 m muur) | Thuisbasis van Alder, eerste blik van de speler, hoogste herkenbaarheid |
| P0 | `atelier` | houten werkplaats | 11 × 9 × 6,0 | ja (3,2 m muur) | Grootste footprint, ezel en warm raam zijn een vaste blikvanger |
| P0 | `terminal` | CRT-booth | 10 × 9 × 5,6 | ja (3,1 m muur) | Groene schermgloed en apart silhouet; vaak bezocht |
| P0 | `archive` | oude kelderruïne | 10 × 9 × 5,4 | ja (3,3 m muur) | Monumentale steenmassa met mos; visueel zwaarste gebouw na De Roost |
| P0 | `watchtower` | houten uitkijktoren | 8 × 8 × 10,5 | ja (3,0 m muur) | Hoogste silhouet van de wereld; valt vanaf elke afstand op |
| P0 | `sound_corner` | muziekkamer | 10 × 9 × 5,2 | ja (3,1 m muur) | Groot interieurgebouw met piano en synth bij het raam |
| P0 | `museum_newsstand` | museum-kiosk | 10 × 9 × 5,6 | ja (3,2 m muur) | Nieuwste hero-gebouw; luifel en vitrine bepalen de uitstraling |
| P1 | `shrine` | stenen altaar | 6 × 6 × 3,4 | nee | Hart van de bezoekersacties; offerkom moet van dichtbij leesbaar blijven |
| P1 | `night_market` | marktkraam | 4,4 × 2,6 × 3,4 | nee | Sterk silhouet met gestreept doek; doek blijft een apart mesh voor de wind |
| P1 | `payphone` | koperen telefooncel | 2,1 × 2,1 × 2,8 | nee | Kleine landmark; footprint 2,1 × 2,1 m blijft exact |
| P1 | `old_bridge` | stenen vijverbrug | 2,9 × 6,4 × 1,8 | nee | Enige oversteek van de vijver; dek en leuning moeten op de collider passen |
| P2 | `kitchen_garden` | moestuinbedden | 7,2 × 4,8 × 1,2 | nee | Open set; kan later ook uit losse TRELLIS-props bestaan |
| P2 | `pond` | vijverrand en riet | 18 × 9,5 × 1,0 | nee | Water en Reflector blijven live; alleen de oever en het riet zijn kandidaten |
| P2 | `lookout` | houten reling | 6 × 4 × 1,4 | nee | Moet het vrije uitzicht houden; geen hoge geometrie |
| P2 | `dark_grove` | donkere poort | 6 × 6 × 3,2 | nee | Poort rond het pad; de doorgang moet vrij blijven |

Volgorde bij vrijgeven van de GPU: eerst de zeven P0-gebouwen (test één gebouw, dan de rest), daarna P1 en pas als laatste P2. Lever per gebouw een GLB, preview en manifest-entry volgens `docs/trellis-assets.md` en `docs/trellis-style-guide.md`. Nieuwe gebouwen in de vier vergrendelde zones volgen dezelfde stijl en worden vanaf het begin als TRELLIS-model gemaakt.

## 2. Kaartplan (D1)

De huidige kaart is `apps/web/public/assets/map/hollow-map.png` (2400 × 1740) en wordt gemaakt door `scripts/trellis/make-world-map.py`. De MiniMap in de HUD projecteert de wereldgrenzen (`minX -100`, `maxX 100`, `minZ -70`, `maxZ 75`) met vaste rand (60 px) op die afbeelding en zet daar live POI-markers en korte labels overheen. De D1-kaart vervangt alleen de afbeelding; de projectie en de overlay blijven gelijk.

**Doel**
- Hoge-resolutie kaart in dezelfde stijl als de wereld, opgebouwd uit de echte TRELLIS-modellen (P0/P1 eerst) en het bestaande terrein, water en paden.
- Doelformaat 3200 × 2320 px (zelfde verhouding 200:145 als de wereldgrenzen); minimaal 2400 px breed tot de TRELLIS-render klaar is.
- Eén kaartbeeld voor de hele wereld, inclusief de vier vergrendelde zones als zachte, getekende contouren tot ze opengaan.

**Opbouw**
1. Orthografische top-down render van de wereld met dezelfde camera-hoogte en spreiding; elk gebouw, elk pad, de vijver, de brug en de vier zonecontouren als aparte laag (PNG met alfa).
2. Objecten komen uit dezelfde GLB's als de wereld; geen tweede modellenreeks. De render gebruikt de palette van `town-layout.json` en de warme koperen accenten uit `docs/trellis-style-guide.md`.
3. Compositie in Python/Pillow bovenop de bestaande terrein- en padlagen, met dezelfde `px(x, z)`-projectie als de huidige kaart. Geen POI-namen, markers of UI in de afbeelding; die blijven live in `MiniMap.tsx`.
4. Opslaan als PNG onder 2,5 MB (of WebP met PNG-fallback als de loader dat toestaat), plus een `report.json` met formaat, bounds en lijst van gebruikte modellen.

**Stijl, licht en weer**
- De kaart gebruikt dezelfde look als de graphicsronde: matte low-poly materialen, warme lantaarns en ramen, koperen accenten en de palette uit de wereld.
- Vaste belichting: heldere schemering (zelfde tinten als de schemer-skybox) zonder ingebakken zonlicht of regen, zodat de kaart leesbaar blijft en niet botst met het live dagdeel en weer in de 3D-wereld.
- De kaart is een atlas, geen live scène: weer en dagdeel blijven in de wereld zelf. Bij een nieuwe zone of een nieuw gebouw wordt de kaart opnieuw gegenereerd; de runtime-kosten blijven nul.
- Geen nieuwe HUD-elementen: de kaart gebruikt de bestaande MiniMap, dezelfde knoppen en dezelfde labels.

**Integratie**
- Bestand vervangen op `apps/web/public/assets/map/hollow-map.png` (en het formaat in de projectie niet wijzigen), daarna web bouwen en herstarten (Next cachet `public`).
- De test hieronder bewaakt verhouding, minimale breedte en de POI-projectie.

## 3. POI-overlapcontrole

`packages/shared/src/v21/pois.ts` bouwt uit `town-layout.json` en `collision-world.json` voor elke locatie een footprint (rechthoek voor gebouwen, vaste doos of cirkel voor buitenplekken). `packages/shared/test/v21Pois.test.ts` controleert nu:

- elke locatie heeft een footprint en geen twee POI's overlappen;
- geen deur valt in een andere POI;
- nieuwe POI's passen binnen de wereldgrenzen en elke vergrendelde zone heeft een vrije bouwplek (cirkel van 8 m rond het zonecentrum) die niet met bestaande POI's overlapt;
- `trellis-buildings.json` dekt alle 15 locaties, heeft unieke slugs en geldige prioriteiten, en de maten kloppen met de bestaande footprints;
- `planned_buildings` in `trellis-buildings.json` is bedoeld voor nieuwe gebouwen: zodra een nieuw gebouw daar met zijn `shape` en `id` staat, faalt de test bij overlap of buiten de grenzen;
- de kaartafbeelding bestaat, is minstens 2400 px breed en heeft dezelfde verhouding als de wereldgrenzen.

Zo blijft de controle slagen na de D2-modelwissels (footprints veranderen niet) en na een nieuwe D1-kaart met dezelfde bounds, en faalt hij direct zodra een nieuw gebouw of kaartprojectie botst.

## 4. Uitvoeringsstappen zodra de GPU vrij is

1. D2: genereer P0-modellen met de vaste stijl (`trellis-style.json`, seed 12345), keur previews visueel, zet ze als GLB/manifest in `apps/web/public/assets/trellis/` met locatie-slug `building_*`.
2. Controleer per model: zelfde voetafdruk, oorsprong op de grond, deur vrij, schaduwvlag aan, geen ingebakken licht; draai `pnpm test` en bekijk de wereld op desktop en mobiel.
3. D1: vervang de kaart met de orthografische render uit de nieuwe modellen, houd de verhouding 200:145 en de bounds gelijk, draai de POI-test en de MiniMap-check.
4. Weer en licht komen automatisch uit de bestaande `SkyDome`, `PostFX` en `TownScene`; nieuwe GLB's krijgen dezelfde schaduw- en mistbehandeling als de bestaande TRELLIS-assets. Geen tweede licht- of weersysteem toevoegen.
