# Interieurs en TRELLIS-gebouwen op elkaar afgestemd

Stand: 18 december 2026. Dit document beschrijft hoe de zeven gemounte TRELLIS-gebouwen en hun interieurs bij elkaar passen, wat er aan de negen bestaande interieurs is nagekeken en welke interieurs en P1-landmarks nieuw zijn gegenereerd.

De koppeling zelf staat machineleesbaar in `apps/server/config/building-interiors.json`. Dat bestand en dit document worden samen gemaakt met `python scripts/trellis/interior-sync.py profile` en bevatten per gebouw de buitenmaten, footprint, deur, vloerhoogte, verdiepingen, kamerindeling, stijl/materialen en alle props met status, posities, maten en controle op de kamer.

## 1. Overzicht van de gemounte gebouwen

| Gebouw | TRELLIS-asset (tris) | Buitenmaat B×D×H (m) | Footprint wereld (x, z) | Deur B×H (m), wanddikte | Deurpositie | Vloer / plafond | Verdiepingen | Kamer lokaal |
|---|---|---|---|---|---|---|---|---|
| The Roost (`roost`) | `assets/trellis/building_roost.glb` (7047 tris) | 10.0 × 9.0 × 8.0 | x -5.0…5.0, z -40.4…-31.4 | 1.7 × 2.25, 0.35 (interieur 0.28) | x 0.0, z -31.4 (zuidwand, maxZ) | y 0.0 / plafond 3.2 | 1 (begane grond; buitenhoogte 8.0) | x -5.0…5.0, z -4.5…4.5 |
| Alchemy Atelier (`atelier`) | `assets/trellis/building_atelier.glb` (7285 tris) | 11.0 × 9.0 × 6.0 | x -30.5…-19.5, z -20.4…-11.3 | 1.7 × 2.25, 0.35 (interieur 0.28) | x -25.0, z -11.3 (zuidwand, maxZ) | y 0.0 / plafond 3.2 | 1 (begane grond; buitenhoogte 6.0) | x -5.5…5.5, z -4.5…4.5 |
| The Old Terminal (`terminal`) | `assets/trellis/building_terminal.glb` (7276 tris) | 10.0 × 9.0 × 5.6 | x 20.0…30.0, z -20.4…-11.3 | 1.8 × 2.25, 0.35 (interieur 0.28) | x 25.0, z -11.3 (zuidwand, maxZ) | y 0.0 / plafond 3.1 | 1 (begane grond; buitenhoogte 5.6) | x -5.0…5.0, z -4.5…4.5 |
| The Ruins / Old Cellar (`archive`) | `assets/trellis/building_archive.glb` (7496 tris) | 10.0 × 9.0 × 5.4 | x -39.1…-29.1, z 14.3…23.4 | 1.7 × 2.25, 0.35 (interieur 0.28) | x -34.1, z 23.4 (zuidwand, maxZ) | y 0.0 / plafond 3.3 | 1 (begane grond; buitenhoogte 5.4) | x -5.0…5.0, z -4.5…4.5 |
| Wooden Watchtower (`watchtower`) | `assets/trellis/building_watchtower.glb` (7450 tris) | 8.0 × 8.0 × 10.5 | x 33.4…41.4, z 16.6…24.6 | 1.6 × 2.25, 0.35 (interieur 0.28) | x 37.4, z 24.6 (zuidwand, maxZ) | y 0.0 / plafond 3.0 | 1 (begane grond; buitenhoogte 10.5) | x -4.0…4.0, z -4.0…4.0 |
| Sound Corner (`sound_corner`) | `assets/trellis/building_sound_corner.glb` (7298 tris) | 10.0 × 9.0 × 5.2 | x -32.5…-22.5, z 4.7…13.7 | 1.7 × 2.25, 0.35 (interieur 0.28) | x -27.5, z 13.7 (zuidwand, maxZ) | y 0.0 / plafond 3.1 | 1 (begane grond; buitenhoogte 5.2) | x -5.0…5.0, z -4.5…4.5 |
| Micro-Museum & Newsstand (`museum_newsstand`) | `assets/trellis/building_museum_newsstand.glb` (7117 tris) | 10.0 × 9.0 × 5.6 | x -43.5…-33.5, z -23.9…-14.9 | 1.8 × 2.25, 0.35 (interieur 0.28) | x -38.5, z -14.9 (zuidwand, maxZ) | y 0.0 / plafond 3.2 | 1 (begane grond; buitenhoogte 5.6) | x -5.0…5.0, z -4.5…4.5 |

### The Roost (`roost`)

- TRELLIS-model: `assets/trellis/building_roost.glb`, gemeten 10.00 × 8.00 × 9.00 m (B×H×D), 7047 tris; live in manifest: ja.
- Stijl: small stone owl tower with a steep slate roof and warm copper lantern accents Materialen: dark slate grey stone, warm brown timber, aged copper trim and a soft amber window glow Palet: slate grey #363832 and #615847, warm brown #44200E and #67391E, copper #C1762F and amber #FFB84C
- Gemeten textuurpalet van het GLB: #431F0D (26%), #1A100B (24%), #4F3828 (24%), #635A48 (16%), #B99E70 (10%).
- Bronprompt gebouw: "Low-poly stylized small stone owl tower with a warm glowing window and a steep slate roof, matte hand-painted dusk palette, warm copper lantern accents."
- Deur in het interieur (lokaal): x 0, z 4.50; breedte 1.7 m. Binnenkomst: {'x': 0, 'y': 0, 'z': 3.4}; uitgang: {'x': 0, 'z': 4.15, 'radius': 0.85} → {'x': 0, 'y': 0, 'z': -30.4}.
- Verdiepingen: 1 speelbare interieurlagen (niveau 0, vloer y 0.0, plafond 3.2 m); buitenhoogte gebouw 8.0 m. Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.
- Kamerconfig: `apps/server/config/interiors/roost.json` met 6 props (nagekeken 5, vervangen 1, nieuw 0); alle 6 passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: 6/6.

| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |
|---|---|---|---|---|---|
| `roost_desk` | nagekeken, ok | -2.60, 0.00, -3.80 | 0.00 rad | 2.00 × 0.95 × 0.80 | 2.00 × 0.95 × 0.80 (2792 tris) |
| `roost_chair` | nagekeken, ok | -0.80, 0.00, -3.60 | 0.35 rad | 0.60 × 0.90 × 0.60 | 0.60 × 0.90 × 0.60 (2735 tris) |
| `roost_bookshelf` | nagekeken, ok | 1.40, 0.00, -4.00 | 0.00 rad | 1.90 × 2.40 × 0.50 | 1.90 × 2.40 × 0.50 (4571 tris) |
| `roost_nest` | nagekeken, ok | 3.40, 0.00, 1.60 | -0.40 rad | 1.80 × 0.65 × 1.50 | 1.80 × 0.65 × 1.50 (4549 tris) |
| `roost_lantern` | nagekeken, ok | -4.20, 0.00, 2.80 | 0.00 rad | 0.40 × 1.70 × 0.40 | 0.40 × 1.70 × 0.40 (2778 tris) |
| `roost_rug` | vervangen | -0.60, 0.00, 0.40 | 0.00 rad | 2.40 × 0.04 × 1.60 | 2.40 × 0.04 × 1.60 (2710 tris) |

### Alchemy Atelier (`atelier`)

- TRELLIS-model: `assets/trellis/building_atelier.glb`, gemeten 11.00 × 6.00 × 9.00 m (B×H×D), 7285 tris; live in manifest: ja.
- Stijl: timber alchemy workshop with a crooked slate-blue tiled roof and an easel Materialen: weathered timber, slate-blue roof tiles, aged copper fittings and glass flasks Palet: weathered timber #3E2B1F and #594B3F, grey-brown #706759, slate-blue #5B6563, copper #C1762F
- Gemeten textuurpalet van het GLB: #1D1D1B (26%), #4B2D1C (23%), #5A4B3F (23%), #70685A (16%), #8D988F (11%).
- Bronprompt gebouw: "Low-poly stylized timber alchemy workshop with an easel outside, crooked tiled roof, warm workshop window, matte hand-painted dusk palette."
- Deur in het interieur (lokaal): x 0, z 4.50; breedte 1.7 m. Binnenkomst: {'x': 0, 'y': 0, 'z': 3.4}; uitgang: {'x': 0, 'z': 4.15, 'radius': 0.85} → {'x': -25, 'y': 0, 'z': -10.4}.
- Verdiepingen: 1 speelbare interieurlagen (niveau 0, vloer y 0.0, plafond 3.2 m); buitenhoogte gebouw 6.0 m. Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.
- Kamerconfig: `apps/server/config/interiors/atelier.json` met 6 props (nagekeken 3, vervangen 0, nieuw 3); alle 6 passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: 6/6.

| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |
|---|---|---|---|---|---|
| `atelier_workbench` | nagekeken, ok | 0.00, 0.00, -3.70 | 0.00 rad | 2.40 × 1.00 × 0.90 | 2.40 × 1.00 × 0.90 (4516 tris) |
| `atelier_flask_rack` | nagekeken, ok | -4.40, 0.00, -3.60 | 0.35 rad | 1.60 × 1.80 × 0.50 | 1.60 × 1.80 × 0.50 (4736 tris) |
| `atelier_alembic` | nagekeken, ok | 3.90, 0.00, -3.40 | 0.00 rad | 0.84 × 1.60 × 0.84 | 0.84 × 1.60 × 0.84 (2834 tris) |
| `atelier_crystal_stand` | nieuw | 4.20, 0.00, -0.60 | 0.00 rad | 0.72 × 1.40 × 0.72 | 0.72 × 1.40 × 0.72 (2799 tris) |
| `atelier_cauldron` | nieuw | -4.00, 0.00, -0.40 | 0.00 rad | 1.24 × 0.90 × 1.24 | 1.24 × 0.90 × 1.24 (4641 tris) |
| `atelier_stool` | nieuw | 1.50, 0.00, -2.20 | 0.20 rad | 0.54 × 0.70 × 0.54 | 0.54 × 0.70 × 0.54 (2691 tris) |

### The Old Terminal (`terminal`)

- TRELLIS-model: `assets/trellis/building_terminal.glb`, gemeten 10.00 × 5.60 × 9.00 m (B×H×D), 7276 tris; live in manifest: ja.
- Stijl: retro teal CRT terminal booth with a glowing green screen Materialen: weathered teal painted boards, dark retro casing, aged brass and a soft green screen glow Palet: teal #486C60 and #408677, dark teal #2F4C45, weathered wood #31231A, copper #C1762F and green #5CE28D
- Gemeten textuurpalet van het GLB: #302017 (25%), #476D61 (24%), #454C41 (23%), #4E8373 (18%), #5F9D88 (10%).
- Bronprompt gebouw: "Low-poly stylized retro CRT terminal booth with a small green glowing screen, weathered boards and brass fittings, matte hand-painted dusk palette."
- Deur in het interieur (lokaal): x 0, z 4.50; breedte 1.8 m. Binnenkomst: {'x': 0, 'y': 0, 'z': 3.4}; uitgang: {'x': 0, 'z': 4.15, 'radius': 0.85} → {'x': 25, 'y': 0, 'z': -10.4}.
- Verdiepingen: 1 speelbare interieurlagen (niveau 0, vloer y 0.0, plafond 3.1 m); buitenhoogte gebouw 5.6 m. Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.
- Kamerconfig: `apps/server/config/interiors/terminal.json` met 6 props (nagekeken 0, vervangen 0, nieuw 6); alle 6 passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: 6/6.

| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |
|---|---|---|---|---|---|
| `terminal_computer_desk` | nieuw | 0.00, 0.00, -3.70 | 0.00 rad | 2.20 × 0.95 × 0.90 | 2.20 × 0.95 × 0.90 (4538 tris) |
| `terminal_crt_monitor` | nieuw | 0.15, 0.95, -3.85 | 0.00 rad | 0.80 × 0.55 × 0.65 | 0.80 × 0.55 × 0.65 (2641 tris) |
| `terminal_chair` | nieuw | 1.50, 0.00, -2.20 | 0.30 rad | 0.68 × 0.95 × 0.68 | 0.68 × 0.95 × 0.68 (2744 tris) |
| `terminal_mug` | nieuw | -0.75, 0.95, -3.75 | 0.00 rad | 0.40 × 0.25 × 0.35 | 0.40 × 0.25 × 0.35 (912 tris) |
| `terminal_pinboard` | nieuw | 4.72, 1.55, -1.60 | -1.57 rad | 1.50 × 1.10 × 0.12 | 1.50 × 1.10 × 0.12 (2827 tris) |
| `terminal_plant` | nieuw | -4.20, 0.00, 2.80 | 0.00 rad | 0.60 × 0.90 × 0.60 | 0.60 × 0.90 × 0.60 (2688 tris) |

### The Ruins / Old Cellar (`archive`)

- TRELLIS-model: `assets/trellis/building_archive.glb`, gemeten 10.00 × 5.40 × 9.00 m (B×H×D), 7496 tris; live in manifest: ja.
- Stijl: old mossy stone cellar ruin with an arched doorway and built-in bookshelves Materialen: mossy grey stone blocks, dark oak, old parchment and soft moss Palet: moss green #303F2B and #567159, grey stone #525B43, dark shadow #18251B and copper #C1762F
- Gemeten textuurpalet van het GLB: #3D5943 (26%), #16221A (22%), #3D4127 (20%), #7E8C74 (19%), #203C2B (13%).
- Bronprompt gebouw: "Low-poly stylized old stone cellar ruin with bookshelves, mossy stone blocks and a dark arched doorway, matte hand-painted dusk palette."
- Deur in het interieur (lokaal): x 0, z 4.50; breedte 1.7 m. Binnenkomst: {'x': 0, 'y': 0, 'z': 3.4}; uitgang: {'x': 0, 'z': 4.15, 'radius': 0.85} → {'x': -34.1, 'y': 0, 'z': 24.3}.
- Verdiepingen: 1 speelbare interieurlagen (niveau 0, vloer y 0.0, plafond 3.3 m); buitenhoogte gebouw 5.4 m. Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.
- Kamerconfig: `apps/server/config/interiors/archive.json` met 6 props (nagekeken 0, vervangen 0, nieuw 6); alle 6 passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: 6/6.

| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |
|---|---|---|---|---|---|
| `archive_shelf` | nieuw | 0.00, 0.00, -4.00 | 0.00 rad | 2.60 × 3.00 × 0.55 | 2.60 × 3.00 × 0.55 (4506 tris) |
| `archive_reading_table` | nieuw | -2.40, 0.00, -0.60 | 0.00 rad | 1.90 × 0.90 × 1.00 | 1.90 × 0.90 × 1.00 (4676 tris) |
| `archive_book_cart` | nieuw | 2.60, 0.00, -2.80 | -0.25 rad | 0.95 × 1.10 × 0.60 | 0.95 × 1.10 × 0.60 (2801 tris) |
| `archive_globe` | nieuw | 4.20, 0.00, 0.40 | 0.00 rad | 0.66 × 1.30 × 0.66 | 0.66 × 1.30 × 0.66 (2805 tris) |
| `archive_armchair` | nieuw | 2.60, 0.00, 2.20 | -0.60 rad | 0.95 × 1.00 × 0.90 | 0.95 × 1.00 × 0.90 (4654 tris) |
| `archive_floor_lamp` | nieuw | -4.30, 0.00, 2.60 | 0.00 rad | 0.44 × 1.70 × 0.44 | 0.44 × 1.70 × 0.44 (2713 tris) |

### Wooden Watchtower (`watchtower`)

- TRELLIS-model: `assets/trellis/building_watchtower.glb`, gemeten 8.00 × 10.50 × 8.00 m (B×H×D), 7450 tris; live in manifest: ja.
- Stijl: wooden watchtower with cross-braced timber legs, a small lookout room and a plank roof Materialen: warm weathered timber planks, dark iron straps, slate-teal roof and aged brass Palet: warm timber #5B3B29 and #75513D, pale wood #9C745E, dark wood #3F2B17 and copper #C1762F
- Gemeten textuurpalet van het GLB: #694E36 (28%), #593927 (26%), #3C2915 (24%), #A07761 (14%), #626E67 (8%).
- Bronprompt gebouw: "Low-poly stylized wooden watchtower with a small lookout room, cross-braced timber legs, a warm lantern and a plank roof, matte hand-painted dusk palette."
- Deur in het interieur (lokaal): x 0, z 4.00; breedte 1.6 m. Binnenkomst: {'x': 0, 'y': 0, 'z': 3}; uitgang: {'x': 0, 'z': 3.65, 'radius': 0.85} → {'x': 37.4, 'y': 0, 'z': 25.6}.
- Verdiepingen: 1 speelbare interieurlagen (niveau 0, vloer y 0.0, plafond 3.0 m); buitenhoogte gebouw 10.5 m. Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.
- Kamerconfig: `apps/server/config/interiors/watchtower.json` met 6 props (nagekeken 0, vervangen 0, nieuw 6); alle 6 passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: 6/6.

| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |
|---|---|---|---|---|---|
| `watchtower_telescope` | nieuw | 0.60, 0.00, -0.40 | 0.40 rad | 0.84 × 1.90 × 0.84 | 0.84 × 1.90 × 0.84 (4590 tris) |
| `watchtower_star_table` | nieuw | -2.60, 0.00, -2.90 | 0.00 rad | 1.60 × 0.90 × 0.85 | 1.60 × 0.90 × 0.85 (4562 tris) |
| `watchtower_chest` | nieuw | 2.80, 0.00, -2.90 | -0.20 rad | 0.95 × 0.70 × 0.55 | 0.95 × 0.70 × 0.55 (2844 tris) |
| `watchtower_stool` | nieuw | 2.90, 0.00, 1.60 | 0.50 rad | 0.54 × 0.65 × 0.54 | 0.54 × 0.65 × 0.54 (2748 tris) |
| `watchtower_lantern` | nieuw | -2.90, 0.00, 2.20 | 0.00 rad | 0.40 × 0.90 × 0.40 | 0.40 × 0.90 × 0.40 (2737 tris) |
| `watchtower_chart_shelf` | nieuw | -3.55, 0.00, -0.40 | 1.57 rad | 1.20 × 1.50 × 0.45 | 1.20 × 1.50 × 0.45 (2818 tris) |

### Sound Corner (`sound_corner`)

- TRELLIS-model: `assets/trellis/building_sound_corner.glb`, gemeten 10.00 × 5.20 × 9.00 m (B×H×D), 7298 tris; live in manifest: ja.
- Stijl: little music room with an upright piano and mini synth, timber walls and a warm lamp Materialen: teal painted timber, dark walnut, aged brass, ivory keys and a soft warm lamp glow Palet: teal #4E524D and #5B6563, dark walnut #403127, warm brown #533826, copper #C1762F and amber #FFB84C
- Gemeten textuurpalet van het GLB: #483325 (26%), #272625 (24%), #4E514E (22%), #5E6663 (19%), #868B84 (10%).
- Bronprompt gebouw: "Low-poly stylized little music room with an upright piano and mini synth hinted at the window, timber walls, warm lamp, matte hand-painted dusk palette."
- Deur in het interieur (lokaal): x 0, z 4.50; breedte 1.7 m. Binnenkomst: {'x': 0, 'y': 0, 'z': 3.4}; uitgang: {'x': 0, 'z': 4.15, 'radius': 0.85} → {'x': -27.5, 'y': 0, 'z': 14.6}.
- Verdiepingen: 1 speelbare interieurlagen (niveau 0, vloer y 0.0, plafond 3.1 m); buitenhoogte gebouw 5.2 m. Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.
- Kamerconfig: `apps/server/config/interiors/sound_corner.json` met 6 props (nagekeken 0, vervangen 0, nieuw 6); alle 6 passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: 6/6.

| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |
|---|---|---|---|---|---|
| `sound_piano` | nieuw | -3.20, 0.00, -3.60 | 0.00 rad | 2.00 × 1.30 × 1.00 | 2.00 × 1.30 × 1.00 (4532 tris) |
| `sound_synth_rack` | nieuw | 3.10, 0.00, -3.70 | 0.00 rad | 1.90 × 1.35 × 0.80 | 1.90 × 1.35 × 0.80 (4534 tris) |
| `sound_speaker_stack` | nieuw | 4.10, 0.00, -0.80 | 0.00 rad | 1.00 × 1.90 × 1.20 | 1.00 × 1.90 × 1.20 (4629 tris) |
| `sound_stool` | nieuw | -2.40, 0.00, -0.20 | 0.20 rad | 0.72 × 0.80 × 0.72 | 0.72 × 0.80 × 0.72 (2693 tris) |
| `sound_record_cabinet` | nieuw | -4.20, 0.00, 0.80 | 0.00 rad | 1.00 × 1.20 × 1.90 | 1.00 × 1.20 × 1.90 (4462 tris) |
| `sound_wall_panel` | nieuw | 0.00, 1.95, -4.35 | 0.00 rad | 2.80 × 1.10 × 0.12 | 2.80 × 1.10 × 0.12 (4602 tris) |

### Micro-Museum & Newsstand (`museum_newsstand`)

- TRELLIS-model: `assets/trellis/building_museum_newsstand.glb`, gemeten 10.00 × 5.60 × 9.00 m (B×H×D), 7117 tris; live in manifest: ja.
- Stijl: teal kiosk pavilion with a striped awning and a small glass display window Materialen: deep teal painted boards, cream striped awning fabric, dark wood counter, aged brass and glass display Palet: deep teal #1F3838 and #495955, grey-teal #5E746E, dark wood #39342F and #543C2F, copper #C1762F
- Gemeten textuurpalet van het GLB: #475954 (30%), #1D3737 (24%), #818D85 (18%), #38332D (15%), #553B2E (14%).
- Bronprompt gebouw: "Low-poly stylized micro museum and newsstand pavilion with a striped awning, small display window and brass sign brackets, matte hand-painted dusk palette."
- Deur in het interieur (lokaal): x 0, z 4.50; breedte 1.8 m. Binnenkomst: {'x': 0, 'y': 0, 'z': 3.4}; uitgang: {'x': 0, 'z': 4.15, 'radius': 0.85} → {'x': -38.5, 'y': 0, 'z': -14}.
- Verdiepingen: 1 speelbare interieurlagen (niveau 0, vloer y 0.0, plafond 3.2 m); buitenhoogte gebouw 5.6 m. Het TRELLIS-gebouwmodel toont ook dak/toren boven de begane grond; die bouwlagen hebben geen speelbare interieurruimte.
- Kamerconfig: `apps/server/config/interiors/museum_newsstand.json` met 6 props (nagekeken 0, vervangen 0, nieuw 6); alle 6 passen in de kamer, onder het plafond en buiten de deurstrook. GLB's aanwezig: 6/6.

| Prop | Status | Positie (x, y, z) | Rot Y | Doelmaat B×H×D (m) | Gemeten GLB |
|---|---|---|---|---|---|
| `museum_display_case` | nieuw | 0.00, 0.00, -3.80 | 0.00 rad | 2.40 × 1.25 × 0.85 | 2.40 × 1.25 × 0.85 (4515 tris) |
| `museum_newsstand_rack` | nieuw | -4.15, 0.00, -1.40 | 0.00 rad | 1.05 × 1.85 × 2.20 | 1.05 × 1.85 × 2.20 (4569 tris) |
| `museum_reading_desk` | nieuw | 3.30, 0.00, -3.60 | 0.00 rad | 2.00 × 0.95 × 0.90 | 2.00 × 0.95 × 0.90 (4494 tris) |
| `museum_fossil_cabinet` | nieuw | 4.20, 0.00, 0.50 | 0.00 rad | 1.00 × 2.10 × 1.90 | 1.00 × 2.10 × 1.90 (4495 tris) |
| `museum_magazine_table` | nieuw | -3.70, 0.00, 1.80 | 0.00 rad | 1.60 × 0.65 × 0.85 | 1.60 × 0.65 × 0.85 (2695 tris) |
| `museum_postcard_stand` | nieuw | 4.20, 0.00, 3.60 | -0.30 rad | 0.80 × 1.50 × 0.80 | 0.80 × 1.50 × 0.80 (2678 tris) |

## 2. Controle van de negen bestaande interieurs

Elk bestaand interieur is opnieuw gemeten (GLB-maten en driehoeken) en vergeleken met de collider in de kamerconfig, de kamer, de deurstrook, de vloerhoogte en de stijl/materialen van het gebouw.

| Interieur | Gebouw | Eerste meting B×H×D (m) | Doel (collider) | Stijl | Oordeel | Actie |
|---|---|---|---|---|---|---|
| `roost_desk` | roost | 2.00 × 0.95 × 0.80 (2792 tris) | 2.00 × 0.95 × 0.80 | past | goedgekeurd | goedgekeurd, geen wijziging |
| `roost_chair` | roost | 0.60 × 0.90 × 0.60 (2735 tris) | 0.60 × 0.90 × 0.60 | past | goedgekeurd | goedgekeurd, geen wijziging |
| `roost_bookshelf` | roost | 1.90 × 2.40 × 0.50 (4571 tris) | 1.90 × 2.40 × 0.50 | past | goedgekeurd | goedgekeurd, geen wijziging |
| `roost_nest` | roost | 1.80 × 0.65 × 1.50 (4549 tris) | 1.80 × 0.65 × 1.50 | past | goedgekeurd | goedgekeurd, geen wijziging |
| `roost_lantern` | roost | 0.40 × 1.70 × 0.40 (2778 tris) | 0.40 × 1.70 × 0.40 | past | goedgekeurd | goedgekeurd, geen wijziging |
| `roost_rug` | roost | 2.02 × 0.06 × 1.60 (2807 tris) | 2.40 × 0.04 × 1.60 | past niet | afgekeurd, opnieuw gemaakt | opnieuw gegenereerd met TRELLIS in Roost-palet en exact op 2.4 x 0.04 x 1.6 m |
| `atelier_workbench` | atelier | 2.40 × 1.00 × 0.90 (4516 tris) | 2.40 × 1.00 × 0.90 | past | goedgekeurd | goedgekeurd, geen wijziging |
| `atelier_flask_rack` | atelier | 1.60 × 1.80 × 0.50 (4736 tris) | 1.60 × 1.80 × 0.50 | past | goedgekeurd | goedgekeurd, geen wijziging |
| `atelier_alembic` | atelier | 0.84 × 1.60 × 0.84 (2834 tris) | 0.84 × 1.60 × 0.84 | past | goedgekeurd | goedgekeurd, geen wijziging |

Stijlcontrole per bestaand interieur (visuele beoordeling van preview en gemeten textuurpalet):

- `roost_desk`: warm bruin hout (#55312A, #663F37) met koper/amber; past bij de Roost-toren (bruin hout #44200E/#67391E, koper).
- `roost_chair`: teal-blauw zitvlak met warm hout en koper; past bij de Roost (teal leien #363832, bruin hout).
- `roost_bookshelf`: teal kastframe, warm hout en perkament; past bij de Roost (teal leien, bruin hout, koper).
- `roost_nest`: natuurlijke twijgen, droge bladeren en mos; past bij de stenen Roost-toren.
- `roost_lantern`: koperen lantaarn met amber gloed; past bij de koperen lantaarns van de Roost.
- `roost_rug`: oud kleed was te smal (2,02 m i.p.v. 2,40 m) en te dik (0,058 m i.p.v. 0,04 m); opnieuw gemaakt in Roost-palet.
- `atelier_workbench`: donker hout met teal/blauwe flessen; past bij het Atelier (bruin hout, leiblauwe dakpannen, glaswerk).
- `atelier_flask_rack`: houten rek met teal/blauwe/groene flessen; past bij het Atelier.
- `atelier_alembic`: koperen destilleerketel met teal glas; past bij het Atelier (koper, leiblauw, glas).

Extra correcties in de kamerconfigs (plaatsing van props die wel de juiste maat hadden):

- `terminal_crt_monitor` (`apps/server/config/interiors/terminal.json`): position y 0.97 -> 0.95 — monitor staat nu op het computerbureau (bureauhoogte 0.95 m) in plaats van 2 cm erboven.
- `terminal_mug` (`apps/server/config/interiors/terminal.json`): position [1.65, 0.97, -3.78] -> [-0.75, 0.95, -3.75]; interact_point [0.8, 0, -2.55] -> [-0.75, 0, -2.85] — mok zweefde op 0.97 m naast het bureau (bureau is 2.2 m breed, x -1.1..1.1); staat nu op het bureau.
- `sound_wall_panel` (`apps/server/config/interiors/sound_corner.json`): position y 2.2 -> 1.95 — paneel stak 0.2 m door het plafond (2.2 + 1.1 = 3.3 m > wandhoogte 3.1 m); bovenkant nu 3.05 m.

## 3. Nieuwe interieurs (33) en vier P1-landmarks

De 33 nieuwe interieurs zijn per gebouw gegenereerd op basis van het huidige TRELLIS-gebouwmodel. Elke prompt gebruikt de materialen en het palet van dat gebouw (zie de STYLE-tabel in `scripts/trellis/interior-sync.py`), de bronbeelden zijn met de vaste Alder-stijl gemaakt en de meshes met TRELLIS.2 (reconstructie 512, 3 textuurstappen, euler). Daarna is elk GLB exact op de collidermaat geschaald (tolerantie 0,5 cm) en geëxporteerd naar `apps/web/public/assets/models/interiors/<gebouw>/<prop>.glb`.

### Alchemy Atelier

| Nieuw interieur | Doelmaat B×H×D (m) | Gemeten GLB | GLB |
|---|---|---|---|
| `atelier_crystal_stand` | 0.72 × 1.40 × 0.72 | 0.72 × 1.40 × 0.72 (2799 tris) | `assets/models/interiors/atelier/atelier_crystal_stand.glb` |
| `atelier_cauldron` | 1.24 × 0.90 × 1.24 | 1.24 × 0.90 × 1.24 (4641 tris) | `assets/models/interiors/atelier/atelier_cauldron.glb` |
| `atelier_stool` | 0.54 × 0.70 × 0.54 | 0.54 × 0.70 × 0.54 (2691 tris) | `assets/models/interiors/atelier/atelier_stool.glb` |

### The Old Terminal

| Nieuw interieur | Doelmaat B×H×D (m) | Gemeten GLB | GLB |
|---|---|---|---|
| `terminal_computer_desk` | 2.20 × 0.95 × 0.90 | 2.20 × 0.95 × 0.90 (4538 tris) | `assets/models/interiors/terminal/terminal_computer_desk.glb` |
| `terminal_crt_monitor` | 0.80 × 0.55 × 0.65 | 0.80 × 0.55 × 0.65 (2641 tris) | `assets/models/interiors/terminal/terminal_crt_monitor.glb` |
| `terminal_chair` | 0.68 × 0.95 × 0.68 | 0.68 × 0.95 × 0.68 (2744 tris) | `assets/models/interiors/terminal/terminal_chair.glb` |
| `terminal_mug` | 0.40 × 0.25 × 0.35 | 0.40 × 0.25 × 0.35 (912 tris) | `assets/models/interiors/terminal/terminal_mug.glb` |
| `terminal_pinboard` | 1.50 × 1.10 × 0.12 | 1.50 × 1.10 × 0.12 (2827 tris) | `assets/models/interiors/terminal/terminal_pinboard.glb` |
| `terminal_plant` | 0.60 × 0.90 × 0.60 | 0.60 × 0.90 × 0.60 (2688 tris) | `assets/models/interiors/terminal/terminal_plant.glb` |

### The Ruins / Old Cellar

| Nieuw interieur | Doelmaat B×H×D (m) | Gemeten GLB | GLB |
|---|---|---|---|
| `archive_shelf` | 2.60 × 3.00 × 0.55 | 2.60 × 3.00 × 0.55 (4506 tris) | `assets/models/interiors/archive/archive_shelf.glb` |
| `archive_reading_table` | 1.90 × 0.90 × 1.00 | 1.90 × 0.90 × 1.00 (4676 tris) | `assets/models/interiors/archive/archive_reading_table.glb` |
| `archive_book_cart` | 0.95 × 1.10 × 0.60 | 0.95 × 1.10 × 0.60 (2801 tris) | `assets/models/interiors/archive/archive_book_cart.glb` |
| `archive_globe` | 0.66 × 1.30 × 0.66 | 0.66 × 1.30 × 0.66 (2805 tris) | `assets/models/interiors/archive/archive_globe.glb` |
| `archive_armchair` | 0.95 × 1.00 × 0.90 | 0.95 × 1.00 × 0.90 (4654 tris) | `assets/models/interiors/archive/archive_armchair.glb` |
| `archive_floor_lamp` | 0.44 × 1.70 × 0.44 | 0.44 × 1.70 × 0.44 (2713 tris) | `assets/models/interiors/archive/archive_floor_lamp.glb` |

### Wooden Watchtower

| Nieuw interieur | Doelmaat B×H×D (m) | Gemeten GLB | GLB |
|---|---|---|---|
| `watchtower_telescope` | 0.84 × 1.90 × 0.84 | 0.84 × 1.90 × 0.84 (4590 tris) | `assets/models/interiors/watchtower/watchtower_telescope.glb` |
| `watchtower_star_table` | 1.60 × 0.90 × 0.85 | 1.60 × 0.90 × 0.85 (4562 tris) | `assets/models/interiors/watchtower/watchtower_star_table.glb` |
| `watchtower_chest` | 0.95 × 0.70 × 0.55 | 0.95 × 0.70 × 0.55 (2844 tris) | `assets/models/interiors/watchtower/watchtower_chest.glb` |
| `watchtower_stool` | 0.54 × 0.65 × 0.54 | 0.54 × 0.65 × 0.54 (2748 tris) | `assets/models/interiors/watchtower/watchtower_stool.glb` |
| `watchtower_lantern` | 0.40 × 0.90 × 0.40 | 0.40 × 0.90 × 0.40 (2737 tris) | `assets/models/interiors/watchtower/watchtower_lantern.glb` |
| `watchtower_chart_shelf` | 1.20 × 1.50 × 0.45 | 1.20 × 1.50 × 0.45 (2818 tris) | `assets/models/interiors/watchtower/watchtower_chart_shelf.glb` |

### Sound Corner

| Nieuw interieur | Doelmaat B×H×D (m) | Gemeten GLB | GLB |
|---|---|---|---|
| `sound_piano` | 2.00 × 1.30 × 1.00 | 2.00 × 1.30 × 1.00 (4532 tris) | `assets/models/interiors/sound_corner/sound_piano.glb` |
| `sound_synth_rack` | 1.90 × 1.35 × 0.80 | 1.90 × 1.35 × 0.80 (4534 tris) | `assets/models/interiors/sound_corner/sound_synth_rack.glb` |
| `sound_speaker_stack` | 1.00 × 1.90 × 1.20 | 1.00 × 1.90 × 1.20 (4629 tris) | `assets/models/interiors/sound_corner/sound_speaker_stack.glb` |
| `sound_stool` | 0.72 × 0.80 × 0.72 | 0.72 × 0.80 × 0.72 (2693 tris) | `assets/models/interiors/sound_corner/sound_stool.glb` |
| `sound_record_cabinet` | 1.00 × 1.20 × 1.90 | 1.00 × 1.20 × 1.90 (4462 tris) | `assets/models/interiors/sound_corner/sound_record_cabinet.glb` |
| `sound_wall_panel` | 2.80 × 1.10 × 0.12 | 2.80 × 1.10 × 0.12 (4602 tris) | `assets/models/interiors/sound_corner/sound_wall_panel.glb` |

### Micro-Museum & Newsstand

| Nieuw interieur | Doelmaat B×H×D (m) | Gemeten GLB | GLB |
|---|---|---|---|
| `museum_display_case` | 2.40 × 1.25 × 0.85 | 2.40 × 1.25 × 0.85 (4515 tris) | `assets/models/interiors/museum_newsstand/museum_display_case.glb` |
| `museum_newsstand_rack` | 1.05 × 1.85 × 2.20 | 1.05 × 1.85 × 2.20 (4569 tris) | `assets/models/interiors/museum_newsstand/museum_newsstand_rack.glb` |
| `museum_reading_desk` | 2.00 × 0.95 × 0.90 | 2.00 × 0.95 × 0.90 (4494 tris) | `assets/models/interiors/museum_newsstand/museum_reading_desk.glb` |
| `museum_fossil_cabinet` | 1.00 × 2.10 × 1.90 | 1.00 × 2.10 × 1.90 (4495 tris) | `assets/models/interiors/museum_newsstand/museum_fossil_cabinet.glb` |
| `museum_magazine_table` | 1.60 × 0.65 × 0.85 | 1.60 × 0.65 × 0.85 (2695 tris) | `assets/models/interiors/museum_newsstand/museum_magazine_table.glb` |
| `museum_postcard_stand` | 0.80 × 1.50 × 0.80 | 0.80 × 1.50 × 0.80 (2678 tris) | `assets/models/interiors/museum_newsstand/museum_postcard_stand.glb` |

Aantal nieuwe interieurs: 33.

P1-landmarks (bestaande goedgekeurde bronbeelden uit `D:/alder-assets/raw/<id>/source.png`, opnieuw door TRELLIS.2 gehaald en als landmark geëxporteerd):

| Landmark | Locatie | Bestand | Doelmaat B×H×D (m) | Gemeten GLB | In manifest |
|---|---|---|---|---|---|
| `landmark_shrine` | shrine | `assets/trellis/landmark_shrine.glb` | 6 × 3.4 × 6 | 6.00 × 3.40 × 6.00 (7470 tris) | ja |
| `landmark_night_market` | night_market | `assets/trellis/landmark_night_market.glb` | 4.4 × 3.4 × 2.6 | 4.40 × 3.40 × 2.60 (7289 tris) | ja |
| `landmark_payphone` | payphone | `assets/trellis/landmark_payphone.glb` | 2.1 × 2.8 × 2.1 | 2.10 × 2.80 × 2.10 (7424 tris) | ja |
| `landmark_old_bridge` | old_bridge | `assets/trellis/landmark_old_bridge.glb` | 2.9 × 1.8 × 6.4 | 2.90 × 1.80 × 6.40 (7443 tris) | ja |

## 4. Hoe de koppeling interieur ↔ gebouw is vastgelegd

1. **Kamerconfig leidend voor spel en collision**: `apps/server/config/interiors/<gebouw>.json` bevat `room_bounds`, `wall_height`, `door`, de `props` met positie/rotatie/collider en de interactiepunten. De buitenkant van het gebouw staat in `apps/server/config/collision-world.json` en `trellis-buildings.json`.
2. **Koppelbestand**: `apps/server/config/building-interiors.json` legt per gebouw vast: het TRELLIS-gebouwasset (bestand, driehoeken, gemeten maten, live in manifest), de buitenmaten en footprint, de deur (breedte, hoogte, wanddikte buiten 0,35 m en binnen 0,28 m, positie wereld en lokaal), de vloerhoogte (y = 0) en plafondhoogte, de verdiepingen (`storeys`: één speelbare interieurlaag op de begane grond, plus de buitenhoogte van het gebouwmodel), de kamergrenzen, de stijl/materialen/palet en bronprompt van het gebouw, en alle props met status (`reviewed_ok`, `replaced`, `new`), positie, rotatie, doelmaat, gemeten GLB en fit-controle. Ook de audit van de negen bestaande interieurs, de plaatsingscorrecties en de vier landmarks staan erin. `apps/server/test/interiors.test.ts` controleert dit bestand tegen de kamerconfigs, het manifest en de GLB-bestanden, zodat een latere wijziging aan een gebouw of interieur meteen zichtbaar maakt wat er moet meebewegen.
3. **Assetpad**: elke prop verwijst met `model` naar `assets/models/interiors/<building_id>/<prop>.glb`; de mapnaam is dus altijd de gebouw-id uit het koppelbestand. De landmarks staan met hun `location_id` in `apps/web/public/assets/trellis/manifest.json` en verwijzen naar `assets/trellis/<slug>.glb`.
4. **Bronbestanden**: `D:/alder-assets/interior_assets.json` (42 interieurs) en `D:/alder-assets/revamp_buildings.json` (gebouwen en landmarks) houden de prompts, maten en seeds bij; `scripts/trellis/interior-sync.py` kan met subcommando's `prompts`, `images`, `meshes`, `images-batch`, `meshes-batch`, `status` en `profile` de hele keten opnieuw doorlopen. `profile` schrijft zowel het koppelbestand als dit document.

### Stijlregel voor nieuwe interieurs

- Prompt per prop met de materialen en het palet van het huidige TRELLIS-gebouw (STYLE-tabel in `interior-sync.py`), plus de vaste Alder-stijl voor het bronbeeld.
- Maat: breedte × hoogte × diepte exact uit de collider van de kamerconfig; oorsprong op de vloer (y = 0), gecentreerd in de voetafdruk, voorkant naar +Z (de kamer in).
- Wandgemonteerde props op hun `position.y` met de bovenkant onder `wall_height`; geen prop in de deurstrook (x = deur.x ± (deurbreedte/2 + 0,1), z = maxZ − 1,2 … maxZ).
- Props met `position.y > 0` houden `walkable: true` (testeis van `apps/server/test/interiors.test.ts`).

## 5. Wat niet is aangeraakt en verificatie

- Kaart, mist, hoogte en POI's (Bouwsessie 2 / `Alder Wereld Reliëf`): `scripts/trellis/make-world-map.py`, `apps/web/public/assets/map/*`, `apps/server/config/collision-world.json` en `town-layout.json` zijn niet gewijzigd. De vier nieuwe landmark-GLB's en hun manifest-entries staan klaar zodat een volgende kaartrun ze meeneemt.
- Alleen de bestaande kamerconfigs `terminal.json` en `sound_corner.json` kregen de drie plaatsingscorrecties hierboven; de overige interieurconfigs en alle tests bleven verder ongewijzigd.
- Controles: `apps/server/test/interiors.test.ts`, `apps/web/test/interiorsScale.test.ts`, `apps/web/test/trellisPlacements.test.ts` en `packages/shared/test/v21Pois.test.ts`.
## 6. Interieurkwaliteitsronde 2026-12-19

Deze ronde beoordeelde alle acht interieurs (inclusief The Smithy) op herkenbaarheid en werkte de grootste mismatches bij. De kamerconfigs en het koppelbestand zijn leidend gebleven; collision, portals en de bestaande test-eisen zijn niet verruimd.

| Gebouw | Bevinding vooraf | Aanpassing |
|---|---|---|
| The Old Terminal (`terminal`) | Donker en leeg; één CRT, bureau, stoel, plant en prikbord. | Warme teal/hout-sfeer met 4 lichten; drie terminalwerkplekken (hoofdbalie + twee zijstations met CRT's, toetsenborden en stoelen), lopend kleed, neonbord "THE OLD TERMINAL / INTERNET CAFE · OPEN LATE", prijslijst, vier posters, kabelbundels en een interactieve balie (`terminal_counter`, actie `order_tea`) langs de oostwand. Het groene TRELLIS-bureel is vervangen door een procedureel retro computerbureau. |
| The Smithy (`smithy`) | Zes props waren 12-driehoeks plaatsvervangende dozen. | Zes procedurele smidse-GLB's (aambeeld, smidse, blaasbalg, blusbak, gereedschapsrek, werkbank) op exacte collidermaat; stenen lambrisering, schoorsteenhook, hangende gereedschappen en kettingen, gloeiende kolen, ijzerstaven en extra decor (`water_bucket`, `toolbox`, `crate`). Witte stoombolletjes uit de blusbak verwijderd na visuele controle. |
| Alchemy Atelier (`atelier`) | Leeg oogde niet als atelier; drie props misten hun GLB. | Procedurele GLB's voor tekentafel, pigmentenrek en runetafel toegevoegd en in `building-interiors.json` vastgelegd. |
| Sound Corner (`sound_corner`) | Twee props misten hun GLB. | Procedurele GLB's voor instrumentenrek en compositietafel toegevoegd en vastgelegd. |
| The Ruins / Old Cellar (`archive`) | Bibliotheek klopte, maar oogde als generiek houtwerk in plaats van een mossige ruïnekelder. | Mossige steen-/groensfeer, stenen boog en lage steenblokken langs de wanden, mosplekken en hangend mos; extra decor `ivy`. |
| Micro-Museum & Newsstand (`museum_newsstand`) | Museum klopte, maar miste de teal kiosk-identiteit van buiten. | Diepe teal sfeer, uithangbord "MICRO-MUSEUM & NEWSSTAND / FOSSILS · POSTCARDS · COLD DRINKS" en gestreepte teal/cream luifel boven de vitrines. |
| The Roost (`roost`) | Gezellig thuisinterieur; past bij de naam. | Ongewijzigd. |
| Wooden Watchtower (`watchtower`) | Lookout met telescoop, sterrenkaart en kist; past. | Ongewijzigd. |

- Screenshots voor/na staan in `docs/screenshots/interiors-20261219/before/` en `docs/screenshots/interiors-20261219/after/` (per gebouw `<id>.png` en `<id>-hud.png`).
- De nieuwe GLB's zijn procedureel gebouwd met three.js `GLTFExporter` op exacte doormaat, omdat ComfyUI/TRELLIS lokaal niet beschikbaar was (`127.0.0.1:8188` gaf geen antwoord).
- Uithangborden en posters worden in de browser als CanvasTexture getekend; de tekst schaalt automatisch mee met de bordbreedte.
- Smidse (**bijgewerkt 21 december 2026; eerdere constatering achterhaald**): `building_smithy.glb` bestaat inmiddels in `apps/web/public/assets/trellis/` en in het manifest (7112 driehoeken, 10 × 6,5 × 9 m, preview `previews/building_smithy.png`), en `building-interiors.json` zet `live_in_manifest: true`. De buitenkant van de smidse gebruikt dit model; de procedurele placeholder (`stone_forge_with_warm_chimney` in `NewProps.tsx`) blijft alleen als terugval. De zes smidse-props binnen zijn echte GLB's. `apps/server/test/assetsManifest.test.ts` bewaakt de vlag. (Oorspronkelijke notitie van vóór 20 december: het bestand was toen nog niet gevonden in git, `D:/alder-assets` of `D:/trellis-out`.)
