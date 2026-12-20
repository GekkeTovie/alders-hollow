# Graphics, atmosfeer en weercyclus — 18 december 2026

Vervolgronde op de TRELLIS-world-revamp, hoofdstuk 16 van de bijbel. De lopende interieur-batch, de GLB-export daarvan, D1 (TRELLIS-wereldkaart) en D2 (oude gebouwen herbouwen) zijn niet aangeraakt.

## 1. Weercyclus

- Data-driven in `apps/server/config/weather.json`: 7 types (`clear`, `partly_cloudy`, `overcast`, `mist`, `drizzle`, `rain`, `thunderstorm`), Engelse labels, `min_hours`/`max_hours` (2–7 in-world uur), `transition_minutes: 35`, temperatuur per type met nachtcorrectie (20:00–06:00, 4 °C kouder) en `mood_modifier` (+0.06 helder tot −0.13 onweer).
- `apps/server/src/sim/WeatherSystem.ts`: deterministische, seeded cyclus per werelddag. Elke dag vult 1440 minuten met slots; alle 7 types komen binnen 7 dagen langs; aan het begin van elk slot blendt de staat met smoothstep van het vorige naar het huidige type.
- `TimeSystem.weatherFor()` delegeert naar `WeatherSystem`; `modifier` blijft bestaan naast `kind`, `label`, `prevKind`, `prevLabel`, `prevModifier`, `blend` en `temperatureC`.
- Geen externe weerdienst: de ongebruikte `AmbientPulse`-klasse, de `ambientPulse`-config en de Open-Meteo-instellingen zijn op 19 december 2026 volledig verwijderd. `currentWeather()` gebruikt altijd de lokale deterministische cyclus uit `weather.json`.
- API `/api/v1/now` (`world`) en `world_tick.weather` bevatten nu `weather`, `weather_kind`, `weather_prev`, `weather_blend`, `temperature_c` en `mood_modifier`. De client werkt de weervelden direct vanuit `world_tick` bij en gebruikt de bestaande poll als fallback.
- `weather_mood_modifier` blijft de stemming van Alder beïnvloeden. `DecisionContext` heeft de nieuwe weervelden; `Autopilot` verhoogt bij regen/motregen/onweer of kou (< 8 °C) de kans op `rest_at_roost` en binnenacties (+0.22, `enter_building` +0.18) en verlaagt buitenacties (−0.12), met een Nederlandse weeropmerking in gedachte en `why`. `PromptBuilder` stuurt `weather_guidance` mee bij regen of kou; `rhythm.ts` kent de nieuwe Engelse en bestaande Nederlandse labels.

## 2. Hemel, licht en schaduwen

- `apps/web/src/scene/weather/SkyDome.ts`: shader-koepel met verloop uit `night_sky`/`dusk_sky`/`day_sky`, warme gloed aan de horizon rond zonsopkomst/-ondergang, bewegende zon en maan, sterren bij heldere nacht, drie wolkenlagen die met de wind meeschuiven, grijs bij overtrokken en donker bij onweer, en een horizon die in de `fogColor` overgaat.
- `TownScene`: één directional licht (zon overdag, maan 's nachts) met echte shadowmap (`PCFSoftShadowMap`, 2048 op hoog, 1024 op midden, uit op laag). De lichtrichting volgt de wereldklok; de schaduwcamera volgt Alder. Lichtkleur en -sterkte verschillen per dagdeel (warme lage zon, neutraal hoog, koel maanlicht) en dimmen bij bewolking/regen. Hemisferisch licht en een ambientlicht vullen de schaduwen; onweer heeft een subtiele flits.
- Lantaarns, vensters en vuurplaatsen krijgen via de bestaande glow-sprites en emissive materialen meer gloed bij schemer (bloom); de koperen monocle van Alder blijft zacht gloeien. Alleen het directional licht geeft schaduwen.
- `renderer.toneMapping = ACESFilmicToneMapping` (exposure 1.16) en sRGB-output; de OutputPass in de composer gebruikt dezelfde instellingen als het directe pad op lage kwaliteit.

## 3. Post-processing en reflecties

- `apps/web/src/scene/weather/PostFX.ts`: `EffectComposer` met `RenderPass` → `UnrealBloomPass` → subtiele vignette-`ShaderPass` → `OutputPass`. Bloom high: sterkte 0.38, radius 0.55, drempel 0.78; medium: 0.28/0.5/0.8 op halve resolutie. Laag gebruikt geen composer en rendert direct. Alleen deze lichte passes.
- De DitherMaterial-look (Bayer 4x4) blijft intact; de screenshots tonen het ditherpatroon in lucht, muren en vloer.
- `apps/web/src/scene/weather/Reflections.ts`: `Reflector`-spiegel voor de vijver (`TOWN.water`), 512 px op hoog, 256 px op midden, uit op laag; kleur volgt natheid en dag/nacht. Natte paden/gladde oppervlakken krijgen extra glans via de lagere ruwheid van de bestaande standaardmaterialen en de spiegel; er is geen dure screen-space pass.

## 4. Atmosfeer, deeltjes en wind

- Dieptemist: bestaande `FogExp2` schaalt met weer (mist/onweer dichter) en kleurt mee met de weertint. Daarnaast liggen er zes zachte horizontale mistvlakken laag boven de grond die alleen bij mist/regnachtig weer zichtbaar worden (hoogtemist).
- `apps/web/src/scene/weather/LightShafts.ts`: vier goedkope additieve lichtkegels bij laag zonlicht, op afstand van de camera, gedimd bij bewolking/regen en uit op laag.
- `apps/web/src/scene/weather/WeatherParticles.ts`: regenlijnen (900/450/180), spatjes op de grond (48/28/12), stof/avondgloed (100/60/30) en ademwolkjes bij kou (12/10/6). Alle buffers en uniforms worden één keer aangemaakt; de update schrijft alleen in bestaande arrays.
- Wind laat het riet en de lisdodden bij de vijver (beide vijverbouwers) en het gebladerte van de bomen wiegen via de bestaande InstancedMeshes. De marktkraam-zeilen bewegen nog niet mee (open punt).
- De bestaande vuurvliegjes en waterrimpels blijven; geluid is optioneel en niet toegevoegd.

## 5. Kwaliteitsniveaus en prestaties

- `apps/web/src/lib/quality.ts`: `low`/`medium`/`high` en `auto`. Auto kiest laag op mobiel (breedte ≤ 768 px of touch + < 1024 px) of bij `deviceMemory ≤ 4`/`hardwareConcurrency ≤ 4`, anders hoog. Keuze staat in `localStorage` (`alders-hollow-quality`).
- Schakelaar: Panels-menu → **Graphics quality** (Auto / Low / Medium / High), direct toegepast zonder de scene opnieuw op te bouwen. `data-quality` op `[data-testid="town-scene"]` toont het actieve niveau.
- Wat meeschaalt: schaduwen aan/uit en shadowmapgrootte, bloom aan/uit en resolutie, vijverreflectie aan/uit en resolutie, aantal regen/spat/stof/ademdeeltjes, aantal lichtbundels, wolken/sterren-detail in de hemel, pixelratio (2 / 1.5 / 1.25) en mistvlak-dekking.
- Opruimen: `PostFX`, `SkyDome`, `LightShafts`, `WeatherEffects`, `Reflections`, mist en de nieuwe windbuffers worden in de cleanup van `TownScene`/`TownWorld` opgeruimd. De nieuwe modules doen geen per-frame allocaties; de weervisual wordt alleen bijgewerkt als de weer-/minuutkey verandert.
- Bestaande GLB's zijn niet gecomprimeerd en er is nog geen Draco/KTX2-decoder aangesloten; de lopende interieur-batch/export en GPU zijn niet geraakt. Herhaalde props (bomen, stenen, riet, lisdodden) gebruiken al InstancedMeshes; materialen en texturen worden gecachet en gedeeld.

## 6. Bewijs

Lokale productiebuild (`pnpm --filter @alders-hollow/web build`) op `next start -p 3100`, headless Chrome 1440×900 en 390×844, met gemockte `/api/v1/now`-waarden voor dagdeel en weer. Screenshots staan in `docs/screenshots/graphics-weather/`:

- `before/desktop-home-before.png`, `before/mobile-home-before.png`: live site vóór deze wijziging.
- `after/desktop-home-after.png`, `after/mobile-home-after.png`: nieuwe build op dezelfde wereldminuut en hetzelfde weer als live; `after/desktop-panel-quality-low.png`: Panels-menu met kwaliteitsschakelaar op Low.
- `dayparts/{desktop,mobile}-{morning,midday,dusk,night}.png`: 08:20, 13:00, 18:05 en 23:00 bij helder weer.
- `weather/{desktop,mobile}-{clear,overcast,rain,mist,thunderstorm}.png`: 13:00 bij helder, overtrokken, regen, mist en onweer.
- `report.json`: FPS-metingen, quality-attributen, HUD-weertekst per scenario en overloopcontrole (`overflowX: false` op desktop en mobiel).

### Checks (lokaal)

- `pnpm --filter @alders-hollow/shared build`: exit 0.
- `pnpm --filter @alders-hollow/server typecheck`: exit 0.
- `pnpm --filter @alders-hollow/web typecheck`: exit 0.
- `pnpm --filter @alders-hollow/server exec vitest run`: volledige server-suite groen (o.a. `weather.test.ts` 8 tests, `weatherBehavior.test.ts` 5 tests, `sim.time.test.ts` 6 tests).
- `pnpm --filter @alders-hollow/web exec vitest run`: 14 bestanden, 115 tests groen (incl. `weatherVisual.test.ts` 8 tests).
- `pnpm --filter @alders-hollow/web build`: exit 0; `pnpm --filter @alders-hollow/server build`: exit 0.
- Browsercheck kwaliteitsschakelaar: `hasControl: true`; hoog → laag → midden → hoog gaf `data-quality` `low`/`medium`/`high`, `localStorage` volgde mee, `overflowX: false`.

### FPS (headless Chrome, 3 s meting, vsync-cap 60)

| Scenario | FPS | p95 frame |
| --- | --- | --- |
| Voor — live desktop 1440×900 | 56.4 | 16.8 ms |
| Voor — live mobiel 390×844 | 60.0 | 16.8 ms |
| Na — desktop laag | 60.1 | 16.9 ms |
| Na — desktop midden | 60.0 | 16.9 ms |
| Na — desktop hoog | 60.0 | 16.9 ms |
| Na — desktop hoog, onweer | 60.1 | 16.8 ms |
| Na — mobiel auto (laag) | 59.9 | 16.9 ms |
| Na — mobiel hoog (handmatig) | 60.2 | 16.9 ms |

Kanttekening: headless Chrome is door vsync op 60 FPS begrensd; deze cijfers tonen dat de 60 FPS-doelen in deze omgeving worden gehaald, maar geven geen GPU-headroom of echte telefoonmeting.

## 7. Open punten

- GLB-compressie (Draco/KTX2) en bijbehorende loader staan nog open; bestaande GLB's en de lopende interieur-batch/export zijn niet aangeraakt.
- Wind op marktkraam-zeilen/ander doek ontbreekt nog; riet, lisdodden en boomgebladerte bewegen wel.
- Reflecties zijn een vijver-Reflector plus glans op natte materialen; geen schermvullende screen-space reflecties.
- Geluid (regen/onweer) is niet toegevoegd (optioneel in de opdracht).
- Auto-kwaliteit is een heuristiek op apparaat/eigenschappen, geen echte GPU-benchmark; handmatige schakelaar blijft leidend.
