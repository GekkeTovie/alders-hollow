# TRELLIS.2 style guide — Alder's Hollow items

One style for every new item in the Hollow: items Alder brews or crafts, items
from a visitor gift (`help_gift` → `visitor_gift` / `parchment_paper`), and
items from future batches. The machine-readable source is
`apps/server/config/trellis-style.json`. The server builds every item job from
that file, and the Python item-forge worker pins the same suffix, negative
prompt, seed and target budget on the TRELLIS.2 pipeline.

## 1. Look and palette

- Low-poly, stylized, matte, hand-painted look. Warm copper accents, cool night
  shadows, no glossy plastic and no neon.
- Palette (use these hex values):

  | role | hex |
  |---|---|
  | night sky / deepest shadow | `#0E131F` |
  | dusk black / dark wood shadow | `#0E0B08` |
  | lantern glow / warm copper accent | `#FFB84C` |
  | aged copper / brass | `#C1762F` |
  | cool cyan highlight | `#38BDF8` |
  | violet highlight | `#A78BFA` |

- Extra world tones that fit the same look: ground `#1E242B`, path `#353B45`,
  dusk sky `#2B2438`.
- No text, letters, numbers, logo's or readable writing on any model.

## 2. Reuse from the existing batches

The 35-asset batch (`D:/alder-assets/assets.json`) and the interior batch
(`D:/alder-assets/interior_assets.json`) use the same SDXL suffix,
negative prompt and seed:

- Positive suffix: `T2I_SUFFIX` from `D:/alder-assets/tools/asset_pipeline.py`
  — "single isolated object, centered, full object in frame, plain light grey
  studio background, soft even studio lighting, low-poly stylized hand-painted
  3d model prop, soft matte finish, muted dusk palette ... warm copper (FFB84C)
  accents, no text, no letters, no logo, no watermark, product photo".
- Negative prompt: `T2I_NEGATIVE` from `asset_pipeline.py` — multiple objects,
  grids, sheets, text, watermark, blurry, busy background, people,
  photorealistic, glossy, neon colors.
- Seed: fixed base seed `12345` for the source image and `12345` for the mesh,
  like every entry in both batch catalogs.

Both values live in `apps/server/config/trellis-style.json` (`style_suffix`,
`negative_prompt`, `seed`). The worker overrides `pipeline.T2I_SUFFIX` and
`pipeline.T2I_NEGATIVE` with these values before each job, so batches and
game items stay in one visual style.

## 3. Item prompt template

The server builds the item prompt from the catalog entry:

```
Low-poly stylized hand-painted game prop of {name} ({category}): {description}.
Made of {materials}. {size_class}. Palette: deep night blue #0E131F, warm dusk
black #0E0B08, lantern copper #FFB84C and #C1762F, with small cool cyan #38BDF8
or violet #A78BFA highlights. Matte finish, clear readable silhouette,
hand-painted look that matches a nocturnal village world, no text, no letters,
no logo.
```

- `materials` comes from the keyword rules in `trellis-style.json` (glass for
  potions, copper/brass for wire and buttons, parchment for paper and ink,
  moss/leaf for herbs, stone/clay for stones, and so on). Default: dark wood,
  aged brass, matte glass.
- `size_class` for an item: "small hand-held item about 0.15 to 0.24 m tall".
- The worker receives the full brief: item slug, name, description, category,
  materials, size (`size_class`, `max_dim_m`, `triangle_budget`,
  `texture_size`), style (`style_id`, `style_version`, palette), final prompt,
  negative prompt and seed.

## 4. Geometry, scale and anchor

- Units: meters, 1 unit = 1 m.
- Up: Y. Front: −Z.
- Origin: on the ground (0, 0, 0), center of the footprint, no tilt/rotation
  baked in the GLB.
- Item size: longest side at most `0.24 m`.
- Triangle budget: items at most `2200` tris after decimation.
- Texture: 512×512 max, shared materials where possible, no external URLs.
- Material look: matte (roughness high), metalness only on copper/brass
  accents.

## 5. Pipeline and automatic flow

1. An item enters the game: Alder brews or crafts a new item, or an item is
   added to the catalog, or a visitor gives a gift (`help_gift` /
   `POST /api/v1/vending/gift`).
2. The server creates one `trellis_asset_jobs` row per item slug (dedupe on
   `target_type + target_slug`) with the styled prompt and the structured
   brief. The catalog item gets `asset_status = queued`; the placeholder stays
   visible in the world and inventory until the GLB is ready.
3. The desktop worker (`scripts/trellis/item-forge-worker.py`) polls
   `GET /api/v1/trellis/jobs/next` with `TRELLIS_WORKER_TOKEN`. The server
   never needs to reach the desktop.
4. The worker waits until ComfyUI has no running prompt, runs text→image→mesh
   with the fixed style, exports the GLB (scale, budget, matte material,
   ground origin) and a preview image, and posts both as base64 to
   `POST /api/v1/trellis/jobs/:id/complete`.
5. The server writes `apps/web/public/models/items/<slug>.glb` and
   `apps/web/public/images/items/<slug>.(webp|png)`, sets the catalog item to
   `asset_status = ready` with `model_glb_url`/`photo_url`, and broadcasts
   `item_asset_ready`. The web scene hot-swaps the placeholder without a
   reload.
6. Failed jobs report `error_msg`. The server retries while `attempts <
   max_attempts` (3 by default): the job goes back to `queued` and the error
   stays visible. After the last attempt the job and the catalog item show
   `failed`. A new acquisition of that item queues it again.
7. `GET /api/v1/trellis/jobs?status=failed` (worker bearer token) shows job
   status, attempts, error messages and counts.

## 6. New batches

Future batch catalogs must use `style_suffix`, `negative_prompt`, the palette
and the seed from `apps/server/config/trellis-style.json`, plus the geometry
rules in section 4. Do not edit the style file per item; bump `version` and
`style_id` only for a real style change.
