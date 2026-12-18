# Parchment Paper — item model (18 december 2026)

## Wat er eerst stond

Job 1 van de item-forge (`parchment_paper`) leverde een GLB van 602.188 B
(2.193 tris, 0,146 × 0,240 × 0,143 m) met een SDXL-textuur. Van meerdere kanten
bekeken (`docs/screenshots/parchment/old/`) is het geen perkament of papier: het
is een staande, druppelvormige vorm met een blauwe en koperen glyf-patroon,
tussen een zaadje en een kleine glyph-piramide in.

De prompt die de server voor job 1 bouwde:

> Low-poly stylized hand-painted game prop of Parchment Paper (ingredient): A
> pale sheet of parchment, sized for copying runes and glyphs.. Made of
> parchment paper, dark ink, copper clasp. small hand-held item about 0.15 to
> 0.24 m tall. Palette: deep night blue #0E131F, warm dusk black #0E0B08,
> lantern copper #FFB84C and #C1762F, with small cool cyan #38BDF8 or violet
> #A78BFA highlights. Matte finish, clear readable silhouette, hand-painted look
> that matches a nocturnal village world, no text, no letters, no logo.

De tekst→beeld-stap maakte van "parchment paper, dark ink, copper clasp" een
dichte, staande vorm; een dun vel overleeft die route niet goed.

## Tussenmodel (nu live)

Omdat de GPU bezet is door de interieur-batch (`interior_batch.py`) is er geen
nieuwe ComfyUI/TRELLIS-run gestart. In plaats daarvan staat er een eigen
low-poly model:

- Bron: `scripts/trellis/parchment-paper.mjs` (three.js, export met
  `export-glb.mjs` uit de threejs-3d-skill).
- Uitvoer: `apps/web/public/models/items/parchment_paper.glb` (33.544 B,
  844 tris, 0,200 × 0,027 × 0,150 m, materialen `Parchment` en `Ink`).
- Preview: `apps/web/public/images/items/parchment_paper.webp` (512×512).
- Vorm: een dun vel (20 × 16 segmenten) met een licht opkrullende hoek,
  verouderde randen via vertexkleuren (`#dcc79a` midden, `#9a7444` rand),
  vijf eenvoudige inktrunen en drie schrijflijnen. Geen tekst of letters.
- Renders voor/na: `docs/screenshots/parchment/old/` en
  `docs/screenshots/parchment/new/` (front, right, top, 3/4).

## TRELLIS-prompt voor later

Als de GPU vrij is, kan dezelfde item-route opnieuw met TRELLIS. Gebruik dan
een beschrijving die een plat vel afdwingt en geen staande vorm:

> Low-poly stylized hand-painted game prop of Parchment Paper (ingredient): one
> single flat rectangular sheet of aged parchment lying nearly flat, slightly
> curled at one corner, thin paper edge, warm cream paper with darker stained
> edges, a few simple dark ink rune marks and short writing lines drawn on the
> surface, no rolled scroll, no bottle, no box. Made of thin aged parchment
> paper and dark ink. small hand-held item about 0.15 to 0.24 m tall. Palette:
> deep night blue #0E131F, warm dusk black #0E0B08, lantern copper #FFB84C and
> #C1762F, with small cool cyan #38BDF8 or violet #A78BFA highlights. Matte
> finish, clear readable silhouette, hand-painted look that matches a nocturnal
> village world, no text, no letters, no logo.

Negative prompt: voeg `rolled scroll, bottle, box, pyramid, seed, standing
object, thick block` toe aan de bestaande `negative_prompt` in
`apps/server/config/trellis-style.json` (of geef het mee in de job-brief).
