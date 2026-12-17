# Alder-model en animaties — contract voor uitwisseling

Bijgewerkt op 17 december 2026. Dit document beschrijft hoe Alder in de 3D-scene zit en waaraan een nieuwe of verbeterde versie moet voldoen om 1-op-1 inwisselbaar te zijn.

## 1. Herkomst: geen GLB, geen rig, geen clips

Alder is **geen** GLB/Blender-model en heeft **geen** ribben, skin of animatieclips. De scene bouwt hem volledig procedureel in Three.js op:

- bestand: `apps/web/src/scene/AlderMesh.tsx` (export `createAlderMesh(character, levels)` en type `AlderRig`)
- ook geëxporteerd via `apps/web/src/scene/index.ts`
- materiaal-dithering: `apps/web/src/scene/DitherMaterial.ts` (`createDitherMaterial`, `createDitherStandardMaterial`)
- aanroep in de scene: `apps/web/src/scene/TownScene.tsx` rond regel 413 (`createAlderMesh(CHARACTER, PALETTE.dither_color_levels || 6)`), update in de frame-lus rond regel 1009 (`alder.update(renderSnap, dt, elapsed, actorSample?.alder?.yaw)`), eerste stand rond regel 695 (`alder.update(initialSnap, 0, 0)`)
- config: `apps/server/config/character-core.json` → `visuals` (`primary_color`, `accent_color`, `hat_color`, `emissive_monocle_color`, `accessories`, `mood_animations`)

Er is dus geen bestaand modelbestand om te verwijderen of te vervangen door een GLB. Een toekomstige GLB-/Blender-versie kan alleen 1-op-1 worden ingewisseld als hij dezelfde `AlderRig`-interface levert en dezelfde standen en schaal aanhoudt.

## 2. Contract van `AlderRig`

```ts
interface AlderRig {
  group: THREE.Group; // wordt aan de scene toegevoegd
  update(now: NowResponse, dt: number, elapsed: number, yawHint?: number): void;
  dispose(): void; // geometrie, materialen en textures vrijgeven
}
```

- **Anker/origine:** voeten op de grond, midden van de voetafdruk op `(0, 0, 0)` in de ruimte van `group`; grondvlak `y = 0`. Schaduwvlek blijft op de grond (ook tijdens lopen/huppen).
- **Oriëntatie:** front naar **+Z** (snavel, ogen, neuzen van de voeten wijzen naar +Z); `root.rotation.y` draait de hele uil. `yawHint` is de gewenste yaw in radialen; `atan2(travelX, travelZ)` is de bewegingsrichting.
- **Schaal:** `root.scale = 1.18` (eenheden zijn meters, gelijk aan de wereld).
- **Afmetingen (na schaal, gemeten met de renderharness):** circa **2,14 m breed × 4,30 m hoog (inclusief puntmuts) × 2,17 m diep**; lichaam + hoofd tot de hoedrand circa 2,5 m. `minY ≈ 0,01` (voetzolen), `maxY ≈ 4,31` (ster aan de mutspunt). De spraak-/gedachtebubbel hangt op `ALDER_BUBBLE_HEIGHT = 4.05` in `apps/web/src/scene/worldMath.ts`.
- **Root motion:** geen. De server bepaalt de positie in `now.position`; `update()` interpoleert `currentPos` naar `targetPos` (`1 - exp(-7.5 * dt)`) en zet `root.position = currentPos + loopbob/hop`. Een externe asset mag dus geen eigen verplaatsing in de animatie hebben.
- **Palette en stijl:** kleuren komen uit `character.visuals`; materialen gebruiken dezelfde Bayer-4×4-dithering (`levels` = `palette.dither_color_levels`, standaard 6), warme koperen gloed `#FFB84C`. Geen fotorealistische stijlbreuk.
- **Texturen (sinds 17 december 2026):** procedurele canvas-texturen van **1024×1024** (veerpatroon voor lijf/hoofd/staart, buikveerpatroon, gezichtsschijf, geweven mutsstof, leer met stiksel) plus een 128×128 glow-sprite voor de monocle. Alle textures worden in `dispose()` vrijgegeven. Vóór deze ronde had Alder alleen effen materialen en een 64×64 glow.
- **Geometrie:** gladde hoge-resolutie spheres/cones (o.a. lijf 40×28, hoofd 40×30, oogbollen 28×20, oogleden 32×16) met veerlobben aan de vleugels, drie staartveren, tenen met klauwen en aparte boven-/ondersnavel. Geen extern bestand, geen netwerklaadactie.

## 3. Animaties: geen clips, maar toestanden in `update()`

De scene speelt geen clipnamen af. Alle beweging volgt uit `NowResponse` en `elapsed`:

| Toestand | Trigger in `now` | Wat `update()` doet |
|---|---|---|
| Idle / ademen | altijd | zachte ademhalingsschaal op het lijf, lichte hoofdzwaai, monocle-gloed pulseert |
| Denken / hoofddraaien | `doing.action === null` of `read_compass`, niet slapend | hoofd helt langzaam (`rotation.z`), kijkt zacht heen en weer (`rotation.y`), oorpluimen en muts volgen |
| Lopen / huppen | `targetPos` meer dan 0,1 m van `currentPos` | `walkBlend`: waggel, voeten kantelen en tillen, lijf leunt licht voorover, muts en hanger zwaaien; root-bob blijft boven de grond |
| Slapen in de roost | `world.sleeping` | ogen volledig dicht, hoofd zakt en kantelt, vleugels ingetrokken, tragere ademhaling, monocle dimt |
| Praten | `speech` gevuld en niet slapend | ondersnavel opent en sluit ritmisch, kleine hoofdbeweging en lichaamsadem |
| Hoge stemming / fladder-hup | `feeling.mood > 0.25` | `flutter`: kleine hop, vleugels fladderen, voeten liften, schaduw krimpt op de grond |
| Slungelen / moe | `needs.rest > 0.55` | lijf zakt iets in, hoofd zakt, trage vermoeide knipoog |
| Nieuwsgierig / oorpluimen perken | `needs.curiosity > 0.5` | oorpluimen richten op en schalen iets op, muts volgt de hoofdtilt |
| Knipperen | altijd (behalve slapend) | snelle sluiting (55 ms), korte stand (30 ms), opening (110 ms), elke derde keer een dubbele knipoog; volgende knipoog 2,7–4,2 s later |

### Oogleden (gerepareerd)

De oude oogleden waren een platgedrukte sphere (`scale.y = 0.02`) die vanuit het oogcentrum omhoog schoof en daardoor verkeerd over de oogbol lag (te hoog/ernaast en door de oogbol heen). De nieuwe oogleden:

- zijn kapvormige schalen (`SphereGeometry`-segmenten) met een **iets grotere straal dan de oogbol** (0,124 en 0,123 tegen oogbol 0,115), zodat ze nooit door de oogbol snijden;
- hebben hun **origin en pivot exact in het oogcentrum** (`eyeGroup`, lokaal `(±0.2, 0.1, 0.49)`), net als de oogbol;
- draaien om de lokale X-as: het bovenlid van open (`-0.78 rad`, kap rust boven/achter op de oogbol) naar dicht (`π/2`, kap over de voorzijde); het onderlid van `0.15` naar `-0.95 rad`; samen sluiten ze de hele zichtbare oogbol;
- zijn benoemd (`alder-upper-lid-L/R`, `alder-lower-lid-L/R`) voor inspectie en testen; pupil krimpt licht en de glint verdwijnt tijdens het sluiten.

## 4. Wat de scene verwacht bij een toekomstige GLB-versie

Een GLB/Blender-versie is alleen inwisselbaar als:

1. `createAlderMesh(character, levels)` hetzelfde `AlderRig`-object teruggeeft (of de aanroep in `TownScene.tsx` wordt aangepast aan dezelfde interface);
2. het model Y-up, front +Z, voeten op `y = 0`, schaal 1.18 en dezelfde hoogte/breedte heeft, met dezelfde palette uit `character.visuals` en dithering via `DitherMaterial`;
3. de toestandsmapping uit §3 behouden blijft (idle, denken, lopen, slapen, praten, hop/fladder, slungelen, oorpluimen, knipperen met kloppende oogleden);
4. alle frames in rust/loop geen clipping met de grond, muts, monocle of schoudertas geven;
5. `dispose()` alle geometrie, materialen en textures vrijgeeft;
6. de spraakbubbel op `ALDER_BUBBLE_HEIGHT` blijft passen.

## 5. Controle en bewijs

- Renders van alle kanten, gezichtsdichtbij en oogleden (open, half dicht, dicht, opening) staan op `D:/alder-render-20261217/` (zie het eindverslag voor de bestandsnamen).
- Browsercheck in de game op `http://127.0.0.1:3000/` op 390 px en desktop; screenshots op `D:/alder-render-20261217/`.
- Typecheck/build: `pnpm --filter @alders-hollow/web typecheck` en `pnpm --filter @alders-hollow/web build`.
