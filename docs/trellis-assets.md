# TRELLIS.2-assetspecificatie — Alder's Hollow uitbreiding

Deze specificatie is voor de TRELLIS-sessie (sessie B) die de 3D-assets voor de uitgebreide wereld maakt. De app gebruikt zolang procedurele placeholders; de GLB's en het manifest komen in `apps/web/public/assets/trellis/` en worden daar door de app alleen gelezen. **Die map is exclusief eigendom van de TRELLIS-sessie**; de app-code schrijft er nooit iets en de implementatie beschrijft geen bestanden in die map.

## 1. Algemene regels

- **Formaat:** GLB (glTF 2.0 binary), één asset per bestand.
- **Oriëntatie:** Y-up; front facing −Z (of zoals per asset vermeld); geen rotatie in het bestand.
- **Oorsprong:** op de grond (0, 0, 0) in het midden van de voetafdruk, zodat de prop op `position` uit `town-layout.json` kan staan. Geen zwevende of half begraven modellen.
- **Schaal:** meters, 1 unit = 1 m. Volwassen ooghoogte is 1,72; de deuropening van een kraam is ongeveer 2,0 m. Houd de opgegeven afmetingen aan (x = breedte, y = hoogte, z = diepte).
- **Tri-budget:** grote prop (locaties) **maximaal 8.000 tris**; kleine prop/decoratie **maximaal 3.000 tris**. Tel het totaal na triangulatie.
- **Materialen:** gedeeld waar mogelijk (1–4 materialen per asset, geen textures groter dan 512×512; effen kleuren of kleine procedurele/geverfde textures mogen). Geen externe URL's, geen alpha-blending tenzij echt nodig.
- **Stijl:** low-poly, zacht en mattig (roughness hoog, metalness alleen op koperen accenten), warme koperen accenten **#FFB84C**, geen tekst op de modellen, geen felle kleuren buiten de palette.
- **Palette:** `night_sky #0E131F`, `dusk_sky #2B2438`, `day_sky #7C8FA6`, `ground #1E242B`, `path #353B45`, `lantern_glow #FFB84C`.
- **Schaduwdiepte:** donkere, koele schaduwkanten die passen bij de bestaande wereld (geen harde zwarte vlakken); licht komt van boven/schuin boven en warme gloed van lantaarns.
- **Geen tekst:** geen letters, cijfers, logo's of uithangborden met tekst op de modellen.
- **Bronbestanden:** bewaar werkbestanden/renders op `D:`; alleen eind-GLB's, previews en `manifest.json` horen in `apps/web/public/assets/trellis/`.

## 2. Levering en manifest

Lever in `apps/web/public/assets/trellis/`:

- `*.glb` — de eindassets.
- `previews/*.webp` (of `.png`) — één preview per asset (handig voor controle).
- `manifest.json` — schema dat de app leest:

```json
{
  "version": 1,
  "assets": [
    {
      "id": "night_market_stall",
      "name": "Nachtkraam met zeil",
      "file": "night_market_stall.glb",
      "location": "night_market",
      "prop_style": "night_market_stall_with_canopy",
      "origin": "ground",
      "up": "y",
      "dimensions": { "x": 4.4, "y": 3.4, "z": 2.6 },
      "triangles": 4200,
      "preview": "previews/night_market_stall.webp"
    }
  ]
}
```

- `file` (of `url`) is relatief ten opzichte van `apps/web/public/assets/trellis/`; `..` en absolute paden zijn niet toegestaan en worden door de loader geweigerd.
- Koppel elke locatie-asset aan de `prop_style` uit `apps/server/config/town-layout.json` en/of aan de `location`-id. De loader matcht eerst op `location`, dan op `prop_style`, en vervangt de placeholder zodra de GLB geladen is.
- `position` (optioneel `{x,y,z}`), `rotation_y` (graden) en `scale` (getal of `{x,y,z}`) mogen in het manifest staan voor fijnplaatsing; standaard staat het model op de locatiepositie met oorsprong op de grond.
- Ontbreekt `manifest.json` of is het ongeldig, dan negeert de app het stil en blijven de procedurele placeholders staan (geen console-fouten).
- **Niet doen:** de map `apps/web/public/assets/trellis/` vanuit de app-kant vullen of overschrijven; dat doet alleen de TRELLIS-sessie.

## 3. Assetlijst

Prioriteit: **P0** = locaties (eerst nodig), **P1** = natuurlijk en straatdecoratie, **P2** = detailprops per locatie. Formaat is steeds GLB, Y-up, oorsprong op de grond. De Engelse prompt is bedoeld voor TRELLIS.2 (image-to-3D) en beschrijft één losstaand object.

### 3.1 Locaties (P0, max 8.000 tris)

| id | Naam | Doel / prop_style | Afmetingen (b×h×d, m) | Orientatie | Prompt (EN) |
|---|---|---|---|---|---|
| `night_market_stall` | Nachtkraam met zeil | `night_market` / `night_market_stall_with_canopy` | 4,4 × 3,4 × 2,6 | front naar −Z | Low-poly wooden night market stall with a sloped striped fabric canopy, a simple counter, two hanging brass lanterns with warm copper glow (#FFB84C), a few crates and clay pots, matte muted palette of dark wood, dusk purple and warm copper, no text, game-ready stylized 3D prop. |
| `old_stone_bridge` | Oude stenen brug | `old_bridge` / `old_stone_pond_bridge` | 6,5 × 1,2 × 2,8 | lengte langs de bruglijn (−5, 13.5) → (−2.4, 17.8); loopdek op y≈0.2 | Low-poly old stone footbridge with a gently arched deck, worn grey stone blocks, low side walls and two small copper lantern caps with warm glow (#FFB84C), mossy edges, matte hand-painted look, no text, stylized 3D game asset. |
| `vegetable_garden_bed` | Moestuinbed met groenten | `kitchen_garden` / `vegetable_garden_beds_basket` | 4,2 × 0,9 × 2,8 (set van 3 bedden mag in één GLB) | front naar −Z | Low-poly raised wooden vegetable garden beds with dark soil, rows of stylized cabbages, carrots and herbs in muted greens and earthy orange, a small wicker basket and a wooden watering bucket beside them, matte stylized game prop, warm copper accents, no text. |
| `archive_bookshelf` | Boekenplank / archiefkast | `archive` / `archive_bookshelf_cabinet` | 3,2 × 4,2 × 1,0 | front naar −Z | Tall low-poly dark wooden archive cabinet with shelves full of muted book spines, rolled papers, small drawers and a folded ladder, a brass reading lamp with warm copper glow (#FFB84C), matte stylized game prop, no text, no readable letters. |
| `wooden_watchtower` | Houten uitkijktoren | `watchtower` / `wooden_watchtower` | 3,4 × 7,0 × 3,4 | front naar −Z | Low-poly wooden watchtower with four sturdy legs, cross braces, a ladder, a railed observation platform and a small pitched roof, one hanging copper lantern (#FFB84C), weathered dark timber, matte stylized game asset, no text. |
| `dark_grove_gate` | Poort naar donker bosje | `dark_grove` / `dark_grove_gate` | 3,0 × 3,8 × 1,2 | front naar −Z | Low-poly dark wooden and stone gate arch overgrown with ivy and twisted vines, two shadowy low-poly trees behind it with tiny glowing amber eyes (#FFB84C), deep blue-green night palette, matte stylized game prop, no text. |

Voor de voedselhoek kan één gecombineerde GLB (`vegetable_garden_bed`) de drie bedden plus mand en emmer bevatten; losse details staan in §3.4.

### 3.2 Natuurlijk (P1, max 3.000 tris)

| id | Naam | Doel | Afmetingen (m) | Prompt (EN) |
|---|---|---|---|---|
| `mushroom_cluster` | Paddenstoelengroep | decoratie bosje/randen | 1,1 × 0,5 × 1,0 | Low-poly cluster of five stylized mushrooms with muted cream caps, soft copper spots and dark stems, matte stylized game prop, no text. |
| `reed_clump` | Rietpol | vijverrand | 1,4 × 1,6 × 1,2 | Low-poly clump of tall reeds and cattails with muted olive and brown stalks, slight curve, matte stylized game prop, no text. |
| `bush` | Struik | verspreid langs paden | 1,6 × 1,2 × 1,5 | Low-poly rounded night bush with layered dark teal-green foliage blobs, matte stylized game prop, no text. |
| `small_tree` | Kleine boom | bosje en wereldrand | 2,2 × 3,6 × 2,2 | Low-poly stylized small tree with a dark brown trunk and three stacked cone-shaped dark green foliage tiers, matte game asset, no text. |
| `ivy` | Klimop | tegen muren/poort | 1,2 × 1,8 × 0,3 | Low-poly trailing ivy patch with small dark green leaves and a few copper-tinted leaves, flat-backed for attaching to walls, matte stylized game prop, no text. |
| `stone_bench` | Stenen bankje | erf/rustplek | 1,8 × 0,8 × 0,7 | Low-poly simple stone bench made of two worn slabs on block feet, cool grey stone with soft moss at the base, matte stylized game prop, no text. |

### 3.3 Straat (P1, max 3.000 tris; lantaarnpaal max 4.000)

| id | Naam | Doel | Afmetingen (m) | Prompt (EN) |
|---|---|---|---|---|
| `lamp_post` | Lantaarnpaal | langs paden en waypoints | 0,7 × 3,0 × 0,7 | Low-poly wrought iron street lamp post with a curved arm and a glass lantern glowing warm copper (#FFB84C), matte dark metal, stylized game prop, no text. |
| `wooden_signpost` | Houten wijzerbord | kruisingen (markt, brug, bosje) | 0,9 × 2,2 × 0,4 | Low-poly wooden signpost with three blank arrow-shaped boards pointing in different directions, weathered dark wood with small copper nails, matte stylized game prop, no text or letters. |
| `crate` | Krat | markt/atelier | 0,7 × 0,6 × 0,7 | Low-poly wooden crate with slatted sides and slightly uneven planks, matte warm dark wood, stylized game prop, no text. |
| `milk_can` | Melkbus | voedselhoek/straat | 0,4 × 0,75 × 0,4 | Low-poly metal milk can with a lid and two side handles, matte worn tin with soft copper highlights, stylized game prop, no text. |
| `toolbox` | Gereedschapskist | atelier/straat | 0,7 × 0,35 × 0,4 | Low-poly wooden toolbox with a metal handle and two small copper latches, one tiny hammer and trowel poking out, matte stylized game prop, no text. |
| `barrel` | Ton | markt/straat | 0,65 × 0,95 × 0,65 | Low-poly wooden barrel with dark metal hoops, slightly bulging staves, matte stylized game prop, no text. |
| `clothesline` | Waslijn met doek | straat/erf | 3,2 × 1,9 × 0,3 | Low-poly clothesline between two wooden poles with three simple muted cloth pieces (cream, dusk blue, warm copper) hanging, matte stylized game prop, no text. |

### 3.4 Locatiedetails (P2, max 3.000 tris per stuk)

**Shrine**
- `extra_candles` — Extra kaarsen: cluster of 5–7 short and tall candles in warm cream wax with small glowing flames and copper holders, matte stylized game prop, no text.
- `offering_bowl` — Offerkom: low-poly shallow stone or copper offering bowl with a few folded paper slips inside, matte stylized game prop, no text or readable writing.
- `stone_side_table` — Stenen tafeltje: low-poly small round stone side table on a short pillar with a smooth worn top, matte cool grey stone, stylized game prop, no text.

**Atelier**
- `brush_pot` — Kwastpot: low-poly ceramic pot holding three paintbrushes and a quill with dark handles and a small copper band, matte stylized game prop, no text.
- `paper_roll` — Rol papier: low-poly roll of parchment paper tied with a copper ribbon, with one loose curled sheet beside it, matte stylized game prop, no text.
- `lectern` — Lessenaar: low-poly wooden reading lectern with a slanted top, a brass candle holder and a closed book, matte stylized game prop, no text.

**Terminal**
- `floppy_box` — Floppy-doos: low-poly open cardboard box filled with stacked dark floppy disks with small muted color labels (no readable letters), matte stylized game prop.
- `keyboard` — Toetsenbord: low-poly chunky retro computer keyboard with blank muted keys and a coiled cable, matte beige-grey plastic, stylized game prop, no letters.
- `cable_reel` — Kabelrol: low-poly round wooden cable reel with dark cable wrapped around it and a loose end, matte stylized game prop, no text.

**Klankhoek**
- `music_stand` — Muziekstandaard: low-poly folding metal music stand with a blank sheet of parchment on it, matte dark metal with small copper hinge accents, stylized game prop, no text.
- `loose_synth` — Losse synthesizer: low-poly compact analog synthesizer with knobs, sliders and a small blank display, muted dark panel with copper accents and warm glow, matte stylized game prop, no text.
- `headphone_hook` — Koptelefoonhaak: low-poly wall hook with a pair of chunky retro headphones hanging on it, matte dark metal and muted brown pads, copper accent, stylized game prop, no text.

**Voedselhoek**
- `bread_basket` — Broodmand: low-poly woven wicker basket with two rustic loaves of bread and a linen cloth, matte warm browns, stylized game prop, no text.
- `water_bucket` — Wateremmer: low-poly wooden water bucket with metal hoops, a rope handle and a dark wet rim, matte stylized game prop, no text.
- `apple_crate` — Appelkist: low-poly slatted wooden crate filled with muted red and green apples, matte stylized game prop, no text.
- `herb_pots` — Kruidenpotjes: set of four small terracotta herb pots with different muted green herbs and a tiny copper label spike (blank), matte stylized game prop, no text.

### 3.5 Overige locatiedecoratie (P2, optioneel)

Extra kleine decoraties uit de briefing mogen worden toegevoegd (bijv. losse lantaarnpaal-varianten, stenen, extra kratten). Gebruik dezelfde regels en zet ze met een unieke `id` en eventueel `location`/`prop_style` in het manifest.

## 4. Vervolgaanvraag na de schaalronde (geen wijziging van de lopende batch)

De app gebruikt nu een wereld van 200 × 145 en vijf buitengebouwen die exact hun `room_bounds` volgen. De bestaande TRELLIS-batches en `D:/alder-assets` blijven ongemoeid. Voor een latere licht/prop-batch is de volgende aanvulling gewenst:

- losse lantaarnpaal (hoogte 2,8–2,9 m) met uitwisselbare warme kop voor markt en randen;
- zachte kaars/lichtbron voor altaar en telefooncel, en een koelgroen kristallampje voor het atelier;
- riet-/waterlichtaccents voor vijver en oude brug; koel groen, niet fel;
- een aparte smederijplek met vuurmand bestaat niet in de huidige `town-layout.json` (14 locaties). Neem die alleen op als Merlijn later een nieuwe locatie kiest; gebruik dan het bestaande vuuraccent van het atelier als stijlreferentie;
- een latere GLB voor Roost, Atelier, Terminal, Archief of Uitkijktoren moet dezelfde footprint en zuiddeur volgen als `room_bounds` (`door.width`, hoogte 2,25), zodat de buitenkant, deurtrigger en kamer passen.

Gebruik bij deze lichtprops zo veel mogelijk emissive materialen; de app gebruikt maximaal drie echte point lights in de buitenwereld.

## 5. Opleverchecklist

- [ ] Elke GLB is Y-up, oorsprong op de grond, midden van de voetafdruk, schaal in meters.
- [ ] Tri-budget gehaald: locaties ≤ 8.000, kleine props ≤ 3.000; totaal aantal tris staat in het manifest.
- [ ] Eén losstaand object per GLB; geen tekst, logo's of leesbare letters.
- [ ] Kleuren binnen de palette; koperen accenten rond `#FFB84C`; matte materialen, geen felle kleuren.
- [ ] Geen externe textures/URL's; texture(s) ≤ 512×512; materialen gedeeld waar mogelijk.
- [ ] Preview-afbeelding per asset aanwezig en gecontroleerd.
- [ ] `manifest.json` geldig JSON volgens §2, met `id`, `file`, `location` of `prop_style`, `dimensions`, `triangles` en `preview`; geen `..` of absolute paden.
- [ ] Locatie-assets gekoppeld aan `night_market`, `old_bridge`, `kitchen_garden`, `archive`, `watchtower`, `dark_grove` en/of de bijbehorende `prop_style`.
- [ ] Bestanden staan uitsluitend in `apps/web/public/assets/trellis/` (eind-GLB's, previews, manifest); bronbestanden op `D:`.
- [ ] App start zonder consolefouten zowel mét als zonder manifest (placeholder-terugval).
