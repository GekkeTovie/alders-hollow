# Alder-model en animaties — contract voor uitwisseling

Bijgewerkt op 17 december 2026 (verfijningsronde). Dit document beschrijft hoe Alder in de 3D-scene zit en waaraan een nieuwe of verbeterde versie moet voldoen om 1-op-1 inwisselbaar te zijn.

## 1. Herkomst: geen GLB, geen rig, geen clips

Alder is **geen** GLB/Blender-model en heeft **geen** ribben, skin of animatieclips. De scene bouwt hem volledig procedureel in Three.js op:

- bestand: `apps/web/src/scene/AlderMesh.tsx` (export `createAlderMesh(character, levels)`, `resolveAlderGesture(action, location)` en type `AlderRig`)
- ook geëxporteerd via `apps/web/src/scene/index.ts`
- materiaal-dithering: `apps/web/src/scene/DitherMaterial.ts` (`createDitherMaterial`, `createDitherStandardMaterial`)
- aanroep in de scene: `apps/web/src/scene/TownScene.tsx` rond regel 413 (`createAlderMesh(CHARACTER, PALETTE.dither_color_levels || 6)`), update in de frame-lus rond regel 1009 (`alder.update(renderSnap, dt, elapsed, actorSample?.alder?.yaw)`), eerste stand rond regel 695 (`alder.update(initialSnap, 0, 0)`)
- config: `apps/server/config/character-core.json` → `visuals` (`primary_color`, `accent_color`, `hat_color`, `emissive_monocle_color`, `accessories`, `mood_animations`)
- regressietest: `apps/web/test/alderMesh.test.ts` (onderdelen, oogopbouw, benen, alle toestanden, knipperen, pose-mapping)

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
- **Afmetingen (na schaal, gemeten met de renderharness):** circa **2,09 m breed × 4,22 m hoog (inclusief puntmuts) × 2,17 m diep**; in rust `minY ≈ 0,01` (voetzolen) en `maxY ≈ 4,22` (ster aan de mutspunt). De spraak-/gedachtebubbel hangt op `ALDER_BUBBLE_HEIGHT = 4.05` in `apps/web/src/scene/worldMath.ts`.
- **Root motion:** geen. De server bepaalt de positie in `now.position`; `update()` interpoleert `currentPos` naar `targetPos` (`1 - exp(-7.5 * dt)`) en zet `root.position = currentPos + loopbob/hop`. Een externe asset mag dus geen eigen verplaatsing in de animatie hebben.
- **Palette en stijl:** kleuren komen uit `character.visuals`; materialen gebruiken dezelfde Bayer-4×4-dithering (`levels` = `palette.dither_color_levels`, standaard 6), warme koperen gloed `#FFB84C`. Geen fotorealistische stijlbreuk.
- **Texturen:** procedurele canvas-texturen van **1024×1024** (veerpatroon voor lijf/hoofd/staart, buikveerpatroon, **gezichtsveerpatroon op de gezichtsschijf**, geweven mutsstof, leer met stiksel) plus een 128×128 glow-sprite voor de monocle. Alle textures worden in `dispose()` vrijgegeven.
- **Geometrie (verfijnd):** gladde spheres/cones (lijf 40×28, hoofd 40×30, oogbollen 30×22, oogleden 32×16), veerlobben aan de vleugels, drie staartveren in een waaier, **korte gevederde benen** (dij, manchet, geschubd loopbeen, poot met drie voortenen, achterteen en klauwen), boven-/ondersnavel, oorpluimen, puntmuts met **brim met gat** en sluitende band, koperen monocle met dunne ketting en leren schoudertas met riem. Geen extern bestand, geen netwerklaadactie.
- **Benoemde objecten (voor inspectie en tests):** `alder-shadow`, `alder-body`, `alder-leg-L/R`, `alder-foot-L/R`, `alder-wing-L/R`, `alder-tail`, `alder-satchel`, `alder-head`, `alder-face-disc-L/R`, `alder-eye-L/R`, `alder-eye-white-L/R`, `alder-iris-L/R`, `alder-pupil-L/R`, `alder-glint-L/R`, `alder-lids-L/R`, `alder-upper-lid-L/R`, `alder-lower-lid-L/R`, `alder-beak`, `alder-beak-lower`, `alder-tuft-L/R`, `alder-hat`, `alder-hat-brim`, `alder-hat-crown`, `alder-hat-tip`, `alder-monocle`, `alder-monocle-glow`, `alder-monocle-chain`. `group.userData.pose` bevat de actieve pose (`sleep`, `thinking`, `idle`, `sit`, `stir`, `write`, `read`, `play`, `offer`, `market`, `lean`, `lookup`).

## 3. Verfijningsronde 17 december 2026: wat er mis was en wat er is opgelost

| Probleem in de oude versie | Oorzaak | Oplossing |
|---|---|---|
| Ogen "glitchen"/flickeren en het oogwit had een veerpatroon | De gezichtsschijf (veertextuur, `SphereGeometry(0.26)` met `scale.z = 0.3` op z 0.515) lag vrijwel gelijk met de oogbol (front z ≈ 0,593 tegen 0,605) en sneed er doorheen; pupil en iris lagen op dezelfde diepte. Dat gaf z-fighting en per frame een andere winnaar. | Gezichtsschijf staat nu als losse veerschijf **achter** de ogen (z 0,46, dikte 0,22, front 0,519); de oogbol steekt 0,12 m verder naar voren. Iris en pupil zijn dunne kappen met een iets grotere straal (0,143 en 0,146) op een gladde, textuurloze oogbol (0,14). Geen parallelle vlakken meer. |
| Felle gele ring om het oog / bijna neon | De monocle-ring (straal 0,165, emissive 2,1) en de glow-sprite (0,78, opacity 0,5–0,7, additive) zaten bovenop het oog; `goldBasic` was volledig witheet. | Monocle-ring is kleiner en dunner (0,165/0,018) en zweeft als echte monocle vóór het oog in plaats van eroverheen; koperen materiaal met emissive 0,55 (+0,12 puls, 0,15 bij denken); glow-sprite 0,46 met opacity ≈ 0,22; ster en hanger gebruiken gedempt goud (`gold`-materiaal) in plaats van fel `MeshBasicMaterial`. |
| Geen benen, losse zwevende voeten | Alleen drie tenen op y 0,2; het lijf eindigde op y 0,316, dus 10+ cm lucht ertussen. | Korte benen toegevoegd: gevederde dij (zit in het lijf), manchet, geschubd amberkleurig loopbeen en een poot met drie voortenen, achterteen en klauwen. Benen hangen als kinderen van `bodyGroup` aan het lijf, draaien vanuit de heup (`alder-leg-L/R`) en de poten vanuit de enkel (`alder-foot-L/R`). De voet-hoogte wordt gecompenseerd voor de ademhalingsschaal van het lijf, zodat de voeten op de grond blijven. |
| Buik onzichtbaar | De roomkleurige buikbol lag volledig binnen de lijfbol (front 0,57 tegen 0,612). | Buik steekt nu vóór de borst uit (z 0,455, front ≈ 0,635) en is duidelijk zichtbaar. |
| Mutsband zweefde en snijden door de kop | De band (straal 0,515–0,55) was wijder dan de kegel (0,41 op die hoogte); het hoofd stak door de dichte brim. | Brum is een `LatheGeometry` met een gat voor het hoofd; de band sluit op de kegel (0,395–0,46 op y 0,135–0,285) en de gesp zit op het bandoppervlak. De muts zit hoger (y 0,46), zodat het hoofd niet meer door de rand steekt. |
| Oorpluimen staken door de muts | Pluimen stonden op (±0,32, 0,42) recht omhoog. | Pluimen zitten nu laag op de zijkant van de kop (±0,45, 0,13, −0,07), wijzen schuin naar buiten onder de brim en richten op bij nieuwsgierigheid (`perk`), zonder de muts te raken. |
| Staart prikte als een hoorn tussen de poten | De staart was een kegel met `rotation.x = -0,85` op de achterkant. | Drie aparte staartveren in een waaier, naar achteren en licht omlaag (`rotation.x ≈ -1,85`), met een lichte zwaai. |
| Riem en tas hingen los | De riem stopte op het lijf en liep niet tot de tas; de tas was een kleine losse doos. | Riem loopt nu over het bolloppervlak (via de buik) van rechterschouder naar de tas op de linkerheup; tas is iets groter met flap en koperen gesp. |
| Vleugels hingen als losse donkere bollen en werkten niet in poses | De schouderpivot zat binnen het lijf, waardoor een naar voren gedraaide vleugel in het lijf verdween. | Schouderpivot naar de zijkant/voorzijde (±0,62, 0,22, 0,16), vleugel iets langer; vleugels komen daardoor echt vóór het lijf uit bij interactieposes en blijven in rust langs het lijf liggen. |
| Oogleden donker en te hoog/ernaast | Oude oogleden schoven vanuit het oogcentrum met een vreemde openingshoek en sneden door pupil/glint (0,124/0,123 tegen pupil 0,123 en glint 0,14). | Oogleden zijn kappen met straal 0,162/0,16 om hetzelfde oogcentrum als de oogbol, in een eigen `lids`-groep (los van de kijkrichting). Ze klappen van boven (−0,15 rad) naar de voorzijde (π/2) en van onder (0,22) naar boven (−π/2) en sluiten de hele zichtbare oogbol. Iris/pupil/glint (max. 0,15) blijven er altijd binnen. De glint verdwijnt bij sluiten. Kleur van de oogleden is zachter (lijfkleur gemengd met room). |

## 4. Animaties: geen clips, maar toestanden in `update()`

De scene speelt geen clipnamen af. Alle beweging volgt uit `NowResponse` (`doing.action`, `doing.location`, `world.sleeping`, `speech`, `needs`, `feeling`) en `elapsed`. Alle posewaarden worden zacht gedempt (`damp`) zodat wisselen tussen acties niet springt.

### 4.1 Bestaande toestanden (uitgebreid en gecontroleerd)

| Toestand | Trigger in `now` | Wat `update()` doet |
|---|---|---|
| Idle / ademen | altijd | zachte ademhalingsschaal op het lijf (benen gecompenseerd), lichte hoofdzwaai, staartzwaai, monocle-gloed pulseert zacht |
| Denken / hoofddraaien | `doing.action === null` | hoofd helt langzaam (`rotation.z`), kijkt zacht heen en weer (`rotation.y`), ogen kijken mee (`gazeX`), oorpluimen en muts volgen |
| Lopen / huppen | `targetPos` meer dan 0,1 m van `currentPos` | `walkBlend`: waggel, benen zwaaien om de heup en voeten kantelen/tillen, lijf leunt licht voorover, vleugels wiegen mee, muts en hanger zwaaien; root-bob blijft boven de grond |
| Slapen in de roost | `world.sleeping` | ogen volledig dicht, hoofd zakt en kantelt, vleugels ingetrokken, tragere ademhaling, monocle dimt, benen blijven staan (geen voeten onder de grond) |
| Praten | `speech` gevuld en niet slapend | ondersnavel opent en sluit ritmisch, kleine hoofdbeweging en knikje, lichaamsadem |
| Hoge stemming / fladder-hup | `feeling.mood > 0.25` | `flutter`: kleine hop, vleugels fladderen, benen tucken, staart zwaait, schaduw krimpt op de grond |
| Slungelen / moe | `needs.rest > 0.55` | lijf zakt iets in, hoofd zakt, oogleden half dicht (squint + trage knipoog), mitse rand zakt mee |
| Nieuwsgierig / oorpluimen perken | `needs.curiosity > 0.5` | oorpluimen richten op en schalen iets op (blijven onder de brim), hoofd licht omhoog |
| Knipperen | altijd (behalve slapend) | snelle sluiting (55 ms), korte stand (30 ms), opening (110 ms), elke derde keer een dubbele knipoog; volgende knipoog 2,7–4,2 s later; glint verbergt bij sluiten |
| Zwaaien / begroeten | `mood > 0.55`, stilstaand, geen werkpose, elke 16 s een golf van 1,8 s | rechtervleugel omhoog en zwaait heen en weer, hoofd kantelt licht mee |
| Hoofdschudden | `rest > 0.55` of `mood < -0.25`, stilstaand, geen werkpose, elke 11 s | langzaam nee-schudden met het hoofd (`headYaw`) |

### 4.2 Interactie- en expressieposes (nieuw)

`resolveAlderGesture(action, location)` koppelt de actie uit `now.doing.action` aan een pose. Onbekende acties vallen terug op de locatie (`doing.location`): `atelier → stir`, `archive → read`, `sound_corner → play`, `shrine → offer`, `night_market/kitchen_garden → market`, `terminal → write`. Zit- en rustacties krijgen geen werkpose; die krijgen alleen de zit-houding.

| Pose | Wat je ziet | Acties (voorbeelden; volledige lijst in `ACTION_GESTURE` in `AlderMesh.tsx`) |
|---|---|---|
| `sit` (houding, combineert met een pose hierboven) | lijf zakt 0,18 m, benen vouwen naar voren (heup −1,05 rad), voeten blijven plat vooruit, hoofd lager | `sit_on_stool`, `sit_at_desk`, `sit_at_piano`, `sit_at_terminal`, `sit_and_listen`, `sit_in_silence`, `sit_between_roots`, `rest_in_armchair`, `rest_in_nest`, `rest_at_roost` |
| `stir` | voorover leunen, rechtervleugel maalt cirkelend boven de ketel/werkbank, hoofd volgt, ogen kijken omlaag | `stir_cauldron`, `mix_flasks`, `mix_ink`, `patch_synth`, `tune_strings`, `clean_brushes`, `water_herbs` |
| `write` | beide vleugels naar voren, rechtervleugel tikt/tekent ritmisch, hoofd diep omlaag, ogen op het werk | `write_mini_code`, `write_tiny_script`, `draw_in_atelier`, `draw_blueprint`, `sketch_floor_plan`, `write_note`, `copy_passage`, `clip_notes`, `sketch_arch`, `sketch_sky_chart`, `run_floppy`, `organize_floppies` |
| `read` | vleugels voor de borst (boek), rechtervleugel slaat af en toe om, hoofd naar beneden en licht heen en weer, ogen lezen | `read_table`, `read_archive`, `read_aloud_softly`, `read_compass`, `browse_shelf`, `browse_parchment`, `read_newsstand`, `read_article`, `browse_magazines`, `sort_shelf`, `sort_cart`, `sort_zines`, `browse_records`, `study_old_notes`, `study_patterns`, `study_symbols`, `inspect_notes`, `inspect_flasks`, `inspect_fossils`, `inspect_shrine`, `check_signal`, `read_screen`, `read_old_mail`, `check_dial_tone`, `inspect_pinboard`, `browse_notice_board`, `study_star_chart`, `check_acoustic_panel`, `check_lantern`, `polish_monocle`, `polish_display_glass`, `examine_crystals` |
| `play` | beide vleugels naar voren en tikken afwisselend (piano/synth), hoofd wiegt op het ritme | `play_piano`, `tune_piano`, `hum_with_synth`, `tap_rhythm`, `write_lullaby`, `listen_owls`, `listen_roof_rain`, `listen_reeds`, `listen_under_bridge`, `listen_to_monitors`, `listen_static`, `listen_newsstand_radio`, `listen_wind_vane` |
| `offer` | rechtervleugel strekt vooruit en biedt aan, hoofd buigt licht | `light_candle`, `reply_to_offering`, `tidy_altar`, `leave_voice_note`, `use_payphone`, `drop_pebble`, `skip_stones`, `collect_leaf`, `touch_bark` |
| `market` | rechtervleugel reikt naar de kraam, hoofd kijkt naar de vleugel; bij `taste_spice`/`eat_snack`/`sip_tea` gaat de vleugel naar de snavel en kauwt de ondersnavel | `browse_stall`, `count_lanterns`, `taste_spice`, `haggle_with_echo`, `watch_lamps`, `eat_snack`, `pick_beans`, `tend_garden`, `smell_soil`, `sip_tea`, `tidy_nest`, `straighten_rug`, `fold_cloth`, `arrange_basket`, `count_distant_lights`, `count_roofs`, `count_bridge_stones`, `spin_globe`, `open_chest`, `roll_charts`, `pick_postcard` |
| `lean` | bovenlichaam leunt voorover tegen een rand, beide vleugels rusten erop, hoofd tuurt rond | `lean_on_railing`, `trail_hand_on_rail`, `watch_water`, `watch_reflections`, `observe_edge`, `watch_horizon`, `stare_at_pond`, `observe_ripples`, `descend_slowly`, `map_landmarks` |
| `lookup` | hoofd kantelt omhoog, ogen omhoog, langzame hoofdzwaai; bij `look_through_telescope` gaat een vleugel naar de kijker | `observe_sky`, `map_stars`, `look_through_telescope`, `chase_marginalia`, `follow_fireflies`, `explore_grove` |

`rest_in_armchair`, `rest_in_nest` en `rest_at_roost` krijgen daarnaast de rust-houding (achterover, half dichte ogen).

### 4.3 Wat een expliciete toestand/actie in de scene kan aansturen

- `doing.action` komt uit de server (`WorldEngine`) en bevat de actie-ID (bijv. `stir_cauldron`, `play_piano`, `read_table`, `sit_at_terminal`, `light_candle`, `browse_stall`). Zie `apps/server/config/town-layout.json` (`locations[].actions[].id`) en `apps/server/config/interiors/*.json` (`props[].interactions[].action`).
- `doing.location` is de locatie-ID en wordt gebruikt als fallback als een actie-ID (nog) niet in `ACTION_GESTURE` staat.
- `position.location` en `now.interior` zijn beschikbaar maar niet nodig voor de poses.
- Nieuwe acties aansluiten = één regel toevoegen aan `ACTION_GESTURE` (of `SIT_ACTIONS`/`REST_ACTIONS`) in `AlderMesh.tsx`; de server en `NowResponse` hoeven niet te veranderen.

## 5. Nog niet gebouwd: wensen voor expressie en interactie (prioriteit)

| Prioriteit | Animatie | Beschrijving | Waarom / waar |
|---|---|---|---|
| P1 | **Object-afhankelijke pose** | Nu bepaalt alleen de actie-ID de pose, niet het meubel. `sit_at_desk` en `sit_at_terminal` leunen nu even ver voor als `sit_on_stool`. | Koppel `now.interior.prop_id` + `doing.action` aan specifieke houdingen: piano (handen lager, heen en weer), boekenkast (reiken omhoog), ketel (roeren op heuphoogte), altaar (bukken), nest (inrollen). |
| P1 | **Opstaan / neerstrijken als overgang** | Bij `sleeping` van true naar false (en omgekeerd) is er nu alleen een fade van pose, geen aparte opsta-/neerlegbeweging. | Toevoegen als getimede overgang (0,8 s) op basis van een vorige `sleeping`-waarde, zodat hij zichtbaar wakker wordt en gaat liggen. |
| P1 | **Echte zitpositie op de bankjes** | De `sit`-houding zakt 0,18 m en vouwt de benen, maar de scene zet Alder op de grondpositie; op een kruk of bankje zweeft hij nog naast/tegen het meubel. | Scene moet de zit-offset (stoelhoogte ~0,42 m) doorgeven of Alder op de interactieplek parkeren; daarna kan de body-drop precies op de zithoogte. |
| P2 | **Bladeren met boek/papier** | `read` heeft nu een page-turn-beweging zonder boekobject. | Klein boek-/papiermodel aan de linker- of rechtervleugel hangen tijdens `read`/`write` (canvas-textuur met regels). |
| P2 | **Roerlepel / flesje bij de alchemy bench** | `stir` cirkelt met de vleugel, maar zonder prop ernaast. | Optioneel lepel- of glazen flesje in de vleugel tijdens `stir`/`mix_flasks` (2-3 driehoeken volstaan). |
| P2 | **Muziekinstrument-details** | `play` tikt afwisselend; het past bij piano/synth maar niet specifiek bij `tune_strings` (stemmen) of `listen_*` (luisteren met gekanteld hoofd en één oorpluim omhoog). | Subvarianten van `play`: `tune` (één vleugel draait aan een stemknop), `listen` (hoofd kantelt 0,25 rad, oorpluim richt op, stil zitten). |
| P2 | **Zwaaien/knipoog naar bezoeker** | `zwaaien` draait nu op een tijdslot (elke 16 s) bij hoge stemming. | Reageer op een gebeurtenis (bijv. een nieuwe bezoeker of `now.speech` met groet) in plaats van alleen op de klok; voeg een knipoog (één oog dicht) toe voor expressie. |
| P3 | **Hoed afnemen / buigen als groet** | Alleen `offer` buigt nu. Een echte buiging met hoed-tip zou passen bij de Offering Altar en de markt. | `headPitch` + `hatGroup`-lift + vleugel naar de rand, 1,2 s. |
| P3 | **Vleugel naar het gezicht bij `polish_monocle` / `read_screen`** | `polish_monocle` valt nu onder `read` (boek voor de borst). | Subvariant `monocle`: rechtervleugel naar de monocle, hoofd licht draaien. |
| P3 | **Tik / companion-interactie** | Geen aparte animatie voor het aaien of optillen van Tik (de kever). | Alleen nodig als de scene daar een actie voor krijgt; dan `bend` (bukken) en `hold` (vleugels laag bij elkaar). |
| P3 | **Huppelen als reeks** | `hop` is nu één hoge fladderhop op `mood > 0.25`. | `hop` als driedubbele vrolijke hop tijdens lopen bij zeer hoge stemming, met grotere stappauzes. |

## 6. Controle en bewijs (17 december 2026)

- Renders (Chrome headless, Three.js via esbuild-bundel van de worktree, dag- en nachtlicht): `D:/alder-render-20261217/verfijning/` met per bestand het clip- en camerastandpunt in de naam:
  - rust: `idle-front-day`, `idle-threequarter-day`, `idle-face-day`, `idle-face-night`, `idle-side-day`, `idle-back-day`, `idle-feet-day`, `idle-low-day`
  - beweging: `walk-side-day`, `walk-threequarter-day`, `hop-threequarter-day`, `blink-face-day` (gesloten en half open)
  - stemming: `slouch-front-day`, `perk-face-day`, `speak-face-day`, `thinking-threequarter-day`, `low-threequarter-day`, `sleep-face-day`, `sleep-threequarter-day`
  - interactie: `stir-*`, `write-*`, `read-*`, `play-*`, `offer-*`, `market-*`, `lean-side-day`, `lookup-threequarter-day`, `sit-threequarter-day`
- Metingen uit de harness (na schaal): rust 2,09 × 4,22 × 2,17 m, `minY = 0,01`, `maxY = 4,22`; slapend `minY = -0,02` (teennagel door schaal/rotatie, binnen tolerantie); zittend `minY = -0,03`; alle poses houden `maxY` tussen 3,96 en 4,31 m (bubbel op 4,05 m blijft bruikbaar).
- Geautomatiseerd: `pnpm --filter @alders-hollow/web exec vitest run` → 12 testbestanden, 101 tests groen, inclusief `test/alderMesh.test.ts` (8 tests: onderdelen, glad oogwit zonder veertextuur, oog-/lidmaten zonder snijden, benen aan het lijf en voeten op de grond, alle 17 toestanden zonder NaN en binnen hoogtecontract, slapen met dichte ogen en verborgen glint, knipperen, actie→pose-mapping en zitbenen).
- Typecheck: `pnpm --filter @alders-hollow/shared build` en daarna `pnpm --filter @alders-hollow/web typecheck` (exit 0).
- Build: `pnpm --filter @alders-hollow/web build` (zie eindverslag).

## 7. Wat de scene verwacht bij een toekomstige GLB-versie

Een GLB/Blender-versie is alleen inwisselbaar als:

1. `createAlderMesh(character, levels)` hetzelfde `AlderRig`-object teruggeeft (of de aanroep in `TownScene.tsx` wordt aangepast aan dezelfde interface);
2. het model Y-up, front +Z, voeten op `y = 0`, schaal 1.18 en dezelfde hoogte/breedte heeft, met dezelfde palette uit `character.visuals` en dithering via `DitherMaterial`;
3. de toestandsmapping uit §3 en §4 behouden blijft (idle, denken, lopen, slapen, praten, hop/fladder, slungelen, oorpluimen, knipperen met kloppende oogleden, zwaaien, hoofdschudden) plus de pose-mapping van §4.2;
4. alle frames in rust/loop/poses geen clipping met de grond, muts, monocle, boek of schoudertas geven;
5. `dispose()` alle geometrie, materialen en textures vrijgeeft;
6. de spraakbubbel op `ALDER_BUBBLE_HEIGHT` blijft passen.

## 8. Rigged GLB-versie (18 december 2026)

Alder heeft nu een echte GLB met skelet, skin en animatieclips. De procedurele uil uit §1–§4 blijft bestaan als terugval en als testbare basis.

- **Bestand:** `apps/web/public/assets/alder/alder_rigged.glb` (360.452 bytes, glTF 2.0 binair, één skinned mesh, 19 materialen zonder externe textures, geen camera's/lights).
- **Bron/export:** `scripts/alder/build_alder_rig.py` (Blender 4.5.9). Opnieuw maken:
  `"C:/Users/TovieIT/AppData/Local/AetherfallDevTools/blender-4.5.9-windows-x64/blender.exe" --background --python scripts/alder/build_alder_rig.py`
  (optioneel `-- --preview <tempmap>` voor CPU-Cycles-controlebeelden; houd previews buiten de repo).
- **Skelet:** 14 botten: `root`, `hips`, `chest`, `head`, `hat`, `beak_lower`, `wing_L`, `wing_R`, `satchel`, `tail`, `leg_L`, `foot_L`, `leg_R`, `foot_R`. Alle zichtbare onderdelen zijn via vertex groups aan de botten gebonden (3.402 vertices, 6.516 tris; 12 gebruikte groepen, `root` en `hips` dragen via de bot-hiërarchie). De GLB bevat geen grondschaduw meer; de procedurele schaduw (`alder-shadow`) volgt Alder.
- **Maat en oriëntatie:** authored 1,72 breed × 3,72 hoog × 1,79 diep (Y-up, front +Z, voeten op y=0). De GLB-houder in de scene schaalt met `ALDER_GLB_SCALE = 0.96` bovenop de root-schaal 1.18, zodat de hoogte ≈ 4,22 m blijft en de bubbel op `ALDER_BUBBLE_HEIGHT = 4.05` past. Geen root motion: positie, yaw en loopbeweging komen uit de bestaande root-update.
- **Clips (16):** `idle` (2,00 s), `walk` (0,83 s), `think` (2,33 s), `sleep` (3,17 s), `sit` (2,00 s), `call` (1,25 s), `stir` (1,67 s), `read` (2,00 s), `write` (1,25 s), `play` (1,25 s), `offer` (1,67 s), `market` (1,67 s), `lean` (2,00 s), `look_around` (3,00 s), `wave` (1,00 s), `hop` (0,83 s).
- **Mapping (`resolveAlderClip` in `apps/web/src/scene/AlderGlb.ts`):** slapen → `sleep`; lopen (`moving` of `walk_to`) → `walk`; zit/rustacties → `sit`; `resolveAlderGesture` stuurt `stir`/`write`/`read`/`play`/`offer`/`market`/`lean` en `lookup` → `look_around`; praten of `speak_aloud` → `call`; vrolijkheid (> 0,55) geeft elke ~16 s een korte `wave`, > 0,25 elke ~9 s een korte `hop`; anders `think` bij geen actie en `idle`.
- **Laden en terugval:** `createAlderMesh` maakt eerst de procedurele rig en start daarna asynchroon `createAlderGlbController` (dynamische `GLTFLoader`-import). Zodra de GLB laadt, verbergt de rig de procedurele onderdelen (behalve `alder-shadow`) en speelt een `AnimationMixer` de clips met korte crossfades; `wave` en `hop` zijn one-shots die daarna in `idle` rusten. Mislukt laden (offline, geen browser, testomgeving), dan blijft de procedurele uil zichtbaar. `dispose()` stopt de mixer en geeft mixer, acties, geometrie, materialen en textures vrij.
- **Testen:** `apps/web/test/alderGlb.test.ts` controleert het GLB (glTF 2.0, skin/joints, botten, alle 16 clips, maat/oriëntatie, geen camera's/lights), dat `call` de snavel en rechtervleugel beweegt, dat `play` beide vleugels tapt en dat `hop`/`walk`/`sit` de heup op de verticale as verplaatsen, de clip-mapping, het laden/spelen/opruimen met een testloader (inclusief eenmalige `wave` die daarna in `idle` rust), terugval bij fout en de procedurele terugval. `alderMesh.test.ts` blijft ongewijzigd groen.
- **Herstel 20 december 2026:** de heupverplaatsingen van `hop`, `walk` en `sit` gingen door de Blender-botruimte op de verkeerde as (voor/achter in plaats van omhoog/omlaag); `call` en `play` hadden een sinus die op alle keyframes nul was zodat snavel en vleugeltaps stilstonden; de grondschaduw zat in de skinned mesh en kon daardoor niet verborgen worden. Alle drie zijn in `build_alder_rig.py` hersteld en de GLB is opnieuw geëxporteerd; alle 16 clips houden de voeten op of boven de grond (laagste punt `sit` +0,006 authored).
- **Visuele controle:** CPU-Cycles-previews (front, threequarter, side, back, walk, stir, wave) in een tijdelijke map op 18 december 2026: ronde bruine uil, scheve puntmuts met band en ster, koperen monocle, buik, riem en tas, poten op de grond; `wave` toont de rechtervleugel omhoog. De previews zijn daarna verwijderd.
- **Oude bestanden:** er waren geen eerdere Alder-GLB's; alleen de nieuwe GLB is toegevoegd. De oude TRELLIS-modellen op C: horen bij andere assets en zijn niet aangeraakt.
