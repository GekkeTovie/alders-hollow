# Alder's Hollow — API v1

De server draait standaard op `http://127.0.0.1:8787`. De browser praat via Next.js/Caddy met dezelfde origin; de server is de enige die het LLM-endpoint benadert (op de VPS: het lokale model op de desktop-GPU via de reverse SSH-tunnel op `127.0.0.1:11435`).

## Conventies

- **Envelope:** elk JSON-antwoord bevat `"v": 1` en `"at": "<ISO-8601 UTC>"`, plus de velden hieronder.
- **Fouten:** `{ "v": 1, "at": "...", "error": { "code": "...", "message": "...", "issues"?: [...] } }`.
- **CORS:** alleen geconfigureerde `WEB_ORIGIN`-origin(s) (komma-gescheiden) en `http://localhost:3000` / `http://127.0.0.1:3000`.
- **Bodylimiet:** 32 kB (behalve `POST /api/v1/trellis/jobs/:id/complete`: 64 MB voor de GLB en preview). `Content-Type: application/json` voor POST.
- **Rate limit POST:** briefjes 5 per minuut en 20 per dag per IP; hulpacties 30 per minuut en 300 per dag per IP (plus per-soort cooldown en een wachtrijlimiet van 5). Bij overschrijding: `429 RATE_LIMITED` met `Retry-After` (seconden).
- **Herstartmodus:** als het brein start op of herstart, geven alle `/api/v1/*`-routes behalve `/api/v1/health` tijdelijk `503 BRAIN_RESTARTING` met `Retry-After: 2`. Als Alder slaapt is dat géén 503: `/now` geeft dan `world.sleeping: true`.
- **Schrijfacties:** `POST /api/v1/shrine/offerings`, `POST /api/v1/shrine/offerings/:id/like`, `POST /api/v1/help/actions`, `POST /api/v1/interact/point`, `POST /api/v1/world/props/:id`, `POST /api/v1/hands/:visitor_id/pickup`, `POST /api/v1/hands/:visitor_id/place`, `POST /api/v1/hands/:visitor_id/hat`, `POST /api/v1/bounties/:id/submit`, `POST /api/v1/admin/wants/:id`, `POST /api/v1/vending/gift`, `POST /api/v1/economy/sell`, `POST /api/v1/economy/buy` en `POST /api/v1/trellis/jobs/:id/complete`. De GET-routes zijn read-only.
- **Worker-token:** `POST /api/v1/economy/sell`, `POST /api/v1/economy/buy`, `GET /api/v1/trellis/jobs`, `GET /api/v1/trellis/jobs/next` en `POST /api/v1/trellis/jobs/:id/complete` vereisen `Authorization: Bearer <TRELLIS_WORKER_TOKEN>`; zonder geldig token volgt `401 UNAUTHORIZED` met `WWW-Authenticate: Bearer`.
- **Tijd:** wereldtijd is `world.day` (vanaf 1) en `world.minute` (0–1440, 1080 = 18:00). `clock` is `UU:MM` in wereldtijd, niet de klok in Europe/Amsterdam. De wereldklok loopt **3×** (`day_length_sec: 28800`, `world.time_scale: 3`): één werelddag duurt 8 echte uren en één wereldminuut 20 echte seconden. `active_time_scale` (4,7) en `sleep_time_scale` (30) schalen alleen de behoefte-daling per echte seconde. De klok hervat na een herstart op de bewaarde dag en minuut. Alder wordt rond 16:00 (wereldtijd) wakker, wordt in de schemering en nacht actiever en slaapt van 09:00 tot 16:00; tijdens slaap is `world.sleeping` dus `true` en blijven hulpacties in de wachtrij staan.

## Endpoints

### GET `/api/v1/health`

Altijd bereikbaar (geen 503). Voorbeeld:

```json
{
  "v": 1,
  "at": "2026-12-17T04:15:00.000Z",
  "ok": true,
  "ready": true,
  "service": "alders-hollow",
  "world_day": 3
}
```

### GET `/api/v1/now` (alias: `/api/v1/state`)

Huidige toestand van Alder. Antwoord header: `Cache-Control: public, max-age=15`. `/api/v1/state` geeft exact hetzelfde antwoord.

```json
{
  "v": 1,
  "at": "2026-12-17T10:55:00.000Z",
  "doing": {
    "action": "draw_in_atelier",
    "label": "Een alchemie-schets of tekening maken",
    "location": "atelier",
    "started_at": "2026-12-17T10:54:20.000Z",
    "ends_at": "2026-12-17T10:55:50.000Z",
    "progress": 0.44,
    "progress_percent": 44
  },
  "thought": "De lijnen willen nog niet sluiten.",
  "speech": "Ik heb honger.",
  "speech_expires_at": "2026-12-17T10:55:25.000Z",
  "feeling": { "mood": 0.31, "energy": 0.62, "words": "rustig en nog wat onvoldaan" },
  "needs": { "rest": 0.78, "curiosity": 0.52, "social": 0.44, "expression": 0.61, "quiet": 0.72, "food": 0.31, "stimulation": 0.48 },
  "need_meta": [
    { "key": "rest", "label": "Rust", "short": "rust", "value": 0.78, "percent": 78, "threshold": 0.3, "missing": false, "speech": "Ik ben moe." },
    { "key": "food", "label": "Voeding", "short": "voeding", "value": 0.31, "percent": 31, "threshold": 0.35, "missing": true, "speech": "Ik heb honger." }
  ],
  "missing": [
    { "key": "food", "label": "Voeding", "value": 0.31, "percent": 31, "threshold": 0.35, "shortage": 0.04, "speech": "Ik heb honger." }
  ],
  "help_actions": [
    { "id": "help_...", "visitor_id": "Merlijn", "kind": "food", "status": "queued", "created_tick": 118420, "start_tick": null, "end_tick": null, "target_location": "kitchen_garden", "payload": { "note": "brood" }, "applied": false, "idempotency_key": "...", "result_text": null, "created_at": "...", "updated_at": "..." }
  ],
  "world": {
    "day": 3, "minute": 655, "clock": "10:55", "phase": "active",
    "weather": "mist", "sleeping": false, "time_scale": 3
  },
  "position": { "x": -10, "y": 0, "z": -4, "location": "atelier" },
  "companion": {
    "id": "tik", "name": "Tik", "color": "#C88A3B", "mode": "roaming",
    "location": "shrine", "position": { "x": 0, "y": 0, "z": 2 },
    "target_location": "pond", "flipped_since_minute": null
  },
  "active_offering_count": 1
}
```

- `doing.progress` ligt tussen 0 en 1 (of `null` als er geen eindtijd is); `doing.progress_percent` is hetzelfde als afgerond percentage (0–100, of `null`).
- `speech` is de huidige uitspraak of `null`; `speech_expires_at` is het moment (ISO UTC) waarop de uitspraak automatisch verdwijnt (TTL `speech_ttl_sec: 25`).
- `companion.mode` is `roaming` of `flipped`.
- `needs` heeft zeven sleutels: `rest`, `curiosity`, `social`, `expression`, `quiet`, `food`, `stimulation`. Ze liggen tussen 0 en 1 en betekenen **vervulling**: 0 = groot tekort, 1 = volledig vervuld. `feeling.mood` en `feeling.energy` liggen tussen -1 en 1.
- `need_meta` bevat alle zeven needs in vaste volgorde met `label`, `short`, `percent` (`Math.round(clamp01 × 100)`), `threshold`, `missing` en de tekort-zin `speech`.
- `missing` bevat alleen behoeften onder hun drempel, gesorteerd op grootste tekort (`shortage = threshold − value`).
- `help_actions` bevat de actieve en wachtende hulpacties (`queued`/`active`), maximaal 10.
- `tempo`, `focus`, `interior`, `crafting_limits`, `economy` en `professions` geven de actuele tempo-/focusstatus, de kamer, de ambachtlimieten, de Ember-samenvatting en de beroepsniveaus. `world` bevat daarnaast `weather_kind`, `weather_prev`, `weather_blend` en `temperature_c`.

### GET `/api/v1/feed?limit=20`

Laatste acties uit `action_log`, nieuwste eerst. `limit` is 1–100 (standaard 20); ongeldig → `400 VALIDATION_ERROR`.

```json
{
  "v": 1,
  "at": "2026-12-17T04:15:00.000Z",
  "items": [
    {
      "id": 412,
      "action_type": "draw_in_atelier",
      "text": "Een alchemie-schets of tekening maken",
      "target_location": "atelier",
      "why": "De vormen in mijn hoofd willen eindelijk op papier.",
      "speech": null,
      "source": "small_model",
      "world_day": 3,
      "world_minute": 1335,
      "created_at": "2026-12-17T04:15:50.000Z",
      "payload": { "outcome": { "mood_before": 0.21, "mood_after": 0.34, "energy_before": 0.6, "energy_after": 0.55 } }
    }
  ],
  "count": 1
}
```

`source` is een van `small_model`, `big_model`, `queued`, `autopilot`, `fallback`. Queued stappen en autopilot/fallback hebben nul extra LLM-calls.

### GET `/api/v1/mind`

```json
{
  "v": 1,
  "at": "...",
  "thought": "…",
  "speech": null,
  "feeling_words": "…",
  "compass": { "day": 2, "text": "Waar eindigt de rand als niemand kijkt?", "updated_at": "..." },
  "beliefs": [{ "id": 1, "text": "Stilte helpt mij om patronen te zien.", "confidence": 0.64, "evidence": 3, "updated_at": "..." }],
  "waiting_room": [
    {
      "id": 1, "offering_id": 4, "requester_name": "Merlijn",
      "task_summary": "Kun je een tekening van de maan maken?",
      "status": "accepted", "created_at": "...", "updated_at": "...",
      "offering_message": "Kun je een tekening van de maan maken?"
    }
  ],
  "interests": [{ "id": 1, "topic": "tekenen", "stage": "hobby", "momentum": 4.2, "last_touched_day": 3, "history_json": "[...]" }],
  "causal_learnings": [
    {
      "id": 1, "action_type": "stare_at_pond", "location_id": "pond",
      "effect_summary": "Bij de vijver wordt mijn hoofd rustiger.",
      "avg_mood_delta": 0.08, "avg_energy_delta": -0.02, "borne_out_count": 3, "updated_at": "..."
    }
  ],
  "recent_offerings": [],
  "self_added": [{ "id": 9, "text": "Ik word rustiger van stilte bij water.", "evidence_nights": 6, "last_confirmed_day": 8 }]
}
```

- `waiting_room` bevat max 30 taken, nieuwste eerst, met het bijbehorende briefje als `offering_message`.
- `interests[].stage` is `interest`, `hobby`, `mastery` of `faded`.
- `causal_learnings[].borne_out_count` telt hoe vaak een effect zich in opeenvolgende consolidaties bevestigde.

### GET `/api/v1/memories`

Header: `Cache-Control: public, max-age=300`.

```json
{
  "v": 1,
  "at": "...",
  "beliefs": [],
  "long": [
    {
      "id": 17, "text": "Merlijn vroeg om een tekening van de maan.",
      "kind": "social", "strength": 0.78, "recalled": 2,
      "created_day": 2, "created_at": "...", "last_recalled_at": "...", "archived": 0, "archived_at": null
    }
  ],
  "archived_count": 4
}
```

`long` bevat alleen actieve herinneringen (max 50), gesorteerd op strength, dan recente dag. `kind` is `episodic`, `social`, `creation` of `discovery`; de partitiegrenzen en retentie staan in `packages/shared/src/v21/core.ts` (episodic 15, social 10, creation 10, discovery 10, maker_interaction 5).

### GET `/api/v1/who`

```json
{
  "v": 1,
  "at": "...",
  "name": "Alder",
  "species": "Alchemy Owl",
  "professions": [{ "profession": "alchemy", "label": "Alchemy", "level": 4, "xp": 156 }],
  "balance": 37,
  "core": ["Je bent Alder, een kleine alchemie-uil die woont in Alder's Hollow, ..."],
  "sheet_locked": [{ "id": 1, "section": "core", "text": "..." }],
  "sheet_self_added": [{ "id": 9, "text": "...", "evidence_nights": 6, "last_confirmed_day": 8, "created_at": "..." }]
}
```

`sheet_locked` bevat alle gelockte regels uit `character-core.json` (secties `core`, `drives`, `quirks`, `fears`). `sheet_self_added` bevat alleen actieve, niet-gelockte regels. `professions` toont de beroepsniveaus en `balance` het Ember-saldo.

### GET `/api/v1/facts`

```json
{
  "v": 1,
  "at": "...",
  "model_calls_today": 12,
  "tokens_today": { "prompt": 14200, "completion": 1800, "total": 16000 },
  "decision_sources_24h": [
    { "source": "small_model", "count": 12 },
    { "source": "queued", "count": 21 },
    { "source": "fallback", "count": 2 }
  ],
  "zero_llm_share_24h": 0.6579,
  "lived_days": 3,
  "actions_today": 35,
  "llm": {
    "enabled": true,
    "endpoint_host": "127.0.0.1:11435",
    "small_model": "<model-ID, bijv. inkling-2-mini-sq-10>",
    "big_model": "<model-ID, bijv. inkling-2-mini-sq-10>",
    "timeout_ms": 35000,
    "circuit_open": false,
    "last_latency_ms": 1840,
    "last_success_at": "2026-12-17T04:14:02.000Z",
    "fallbacks_today": 2
  },
  "world": {
    "ticks": 24680,
    "uptime_seconds": 3601,
    "memories_active": 18,
    "artifacts_total": 7,
    "offerings_total": 1
  }
}
```

- `tokens_today` telt vandaag (huidige `world_day`); `decision_sources_24h` kijkt 24 uur terug op `created_at` van acties.
- `zero_llm_share_24h` = aandeel acties met bron anders dan `small_model`/`big_model`.
- `endpoint_host` bevat nooit een sleutel of query; alleen host en poort.
- `crafting` en `economy` geven een korte samenvatting van de ambachtlimieten en het Ember-saldo/de dagtotalen.

### GET `/api/v1/artifacts?kind=&limit=20`

`kind` optioneel: `drawing`, `code`, `diary`, `music_patch`, `compass`. `limit` 1–100.

```json
{
  "v": 1,
  "at": "...",
  "items": [
    {
      "id": 12, "kind": "drawing", "title": "Schets: de maan boven de vijver",
      "content": "{\"v\":1,\"type\":\"drawing\",\"width\":640,...}",
      "world_day": 3, "created_at": "..."
    }
  ],
  "count": 1
}
```

- `drawing`: JSON met `type: "drawing"` (veilige SVG-vormen).
- `code`: JSON met `type: "code"`, `language: "html"` en `html` (sandboxed iframe).
- `music_patch`: JSON met `type: "music_patch"`, noten, golfvorm, filter en bpm.
- `diary` en `compass`: platte tekst.

### GET `/api/v1/artifacts/:id`

`200` met `{ v, at, artifact: { ... } }`; ongeldige id → `400`, onbekend → `404 NOT_FOUND`.

### GET `/api/v1/shrine/offerings?limit=20&status=`

`limit` 1–100; `status` optioneel: `pending`, `kept`, `rejected`. Antwoord:

```json
{ "v": 1, "at": "...", "items": [ { "id": 4, "visitor_name": "Merlijn", "message": "...", "attachment_url": null, "status": "kept", "agent_reply": "...", "created_at": "...", "reviewed_at": "..." } ], "count": 1 }
```

### POST `/api/v1/shrine/offerings`

Laat een briefje of verzoek achter bij het Offer-Altaar. Dit maakt een `pending` offering, broadcast een `offering`-event en vraagt de DecisionWorker om een prioriteitsbeslissing (ook tijdens slaap wordt het briefje bewaard en na het wakker worden opgepakt).

Body (strikt; onbekende velden → 400):

```json
{
  "visitor_name": "Merlijn",
  "message": "Kun je een tekening van de maan boven de vijver maken?",
  "attachment_url": "https://example.com/inspiratie"
}
```

| Veld | Regels |
|---|---|
| `visitor_name` | 1–40 tekens; letters, cijfers, spatie en `._'-’` |
| `message` | 2–500 tekens |
| `attachment_url` | optioneel, `null` of `http(s)`-URL van max 500 tekens |

Antwoord `201`:

```json
{
  "v": 1,
  "at": "...",
  "offering": {
    "id": 4, "visitor_name": "Merlijn", "message": "Kun je een tekening ...",
    "attachment_url": null, "status": "pending", "agent_reply": null,
    "created_at": "...", "reviewed_at": null
  },
  "queued": true
}
```

Foutcodes: `400 VALIDATION_ERROR` (met `issues[]`), `413 PAYLOAD_TOO_LARGE`, `429 RATE_LIMITED` (met `Retry-After` en `retry_after_seconds`), `503 BRAIN_RESTARTING`.

```bash
curl -fsS -X POST http://127.0.0.1:8787/api/v1/shrine/offerings \
  -H 'Content-Type: application/json' \
  -d '{"visitor_name":"Merlijn","message":"Kun je een tekening van de maan maken?"}'
```

### GET `/api/v1/help/actions`

Beschikbare hulpacties voor Merlijn, met effecten, doel, cooldown, beschikbaarheid, taken, projectvoortgang, recente acties, wachtrijstatus en de actuele tekorten.

```json
{
  "v": 1,
  "at": "...",
  "actions": [
    {
      "kind": "food", "action_id": "help_food", "label": "Eten brengen",
      "description": "Breng iets te eten naar de voedselhoek; Alder gaat er rustig bij zitten.",
      "effect_summary": "Voeding +45%, Sociaal +5%",
      "need_deltas": { "food": 0.45, "social": 0.05 },
      "target_location": "kitchen_garden", "duration_sec": 20, "cooldown_sec": 90,
      "cooldown_remaining_sec": 0, "available": true, "reason": null,
      "action_label": "Alder eet bij de voedselhoek"
    }
  ],
  "tasks": [{ "id": "water_plants", "label": "Planten water geven", "location": "kitchen_garden", "note": "de moestuinplanten water geven" }],
  "projects": [{ "id": "atelier_project", "label": "Het atelierproject: een koperen sterrenkaart", "location": "atelier", "progress": 0.25, "steps": 4 }],
  "recent": [ /* HelpActionRecord[]; nieuwste eerst */ ],
  "queue": { "active": 0, "queued": 1, "limit": 5 },
  "sleeping": false,
  "missing": [ /* MissingNeed[] zoals in /now */ ]
}
```

- `actions` bevat altijd de zes soorten (`food`, `gift`, `message`, `task`, `company`, `project`). `available` is `false` met een Nederlandse `reason` bij cooldown of een volle wachtrij; tijdens slaap blijven acties beschikbaar (ze worden dan gequeued voor de avond).
- `cooldown_remaining_sec` is het resterende aantal seconden tot dezelfde soort weer mag.
- `tasks` en `projects` komen uit `apps/server/config/help-actions.json`; `projects[].progress` is de voortgang (0–1) van het lopende project.

### POST `/api/v1/help/actions`

Zet een hulpactie in de wereld. Antwoord `201` bij een nieuwe actie, `200` bij een idempotente replay (zelfde `idempotency_key`; het bestaande record wordt teruggegeven met `created: false`). De actie start als `queued`; de engine laat Alder lopen en de actie uitvoeren zodra hij wakker en idle is. Bij voltooiing worden de effecten eenmalig toegepast en verschijnt een `help`-event.

Body (strikt; onbekende velden → 400):

```json
{
  "kind": "food",
  "payload": { "note": "een warm brood" },
  "idempotency_key": "merlijn-20261217-01",
  "visitor_id": "Merlijn"
}
```

| Veld | Regels |
|---|---|
| `kind` | `food`, `gift`, `message`, `task`, `company` of `project` |
| `payload` | object; per soort gevalideerd (zie hieronder) |
| `idempotency_key` | 8–100 tekens; letters, cijfers en `. _ : -` |
| `visitor_id` | optioneel; 1–40 tekens (letters, cijfers, spatie en eenvoudige leestekens); standaard `merlijn` |

| Soort | Payload |
|---|---|
| `food` | `{ note? }` — notitie max 160 tekens |
| `gift` | `{ item_nl, note? }` — `item_nl` verplicht (1–80 tekens), `note` max 160 |
| `message` | `{ message, visitor_name? }` — `message` verplicht (1–300 tekens), `visitor_name` optioneel (1–40) |
| `task` | `{ task_id, note? }` — `task_id` uit `tasks` (`water_plants`, `check_lantern`, `sort_archives`), `note` max 120 |
| `company` | `{ note? }` — notitie max 160 tekens |
| `project` | `{ project_id?, note? }` — `project_id` standaard `atelier_project`, `note` max 120 |

Antwoord `201`:

```json
{
  "v": 1,
  "at": "...",
  "help_action": {
    "id": "help_...", "visitor_id": "Merlijn", "kind": "food", "status": "queued",
    "created_tick": 118420, "start_tick": null, "end_tick": null,
    "target_location": "kitchen_garden", "payload": { "note": "een warm brood" },
    "applied": false, "idempotency_key": "merlijn-20261217-01",
    "result_text": null, "created_at": "...", "updated_at": "..."
  },
  "created": true
}
```

Foutcodes:

- `400 VALIDATION_ERROR` — ongeldige body, onbekend veld of ongeldige payload (met `issues[]` waar van toepassing).
- `409 HELP_COOLDOWN` — dezelfde soort is nog in cooldown; bevat `retry_after_seconds` (en `Retry-After`-header waar van toepassing).
- `409 HELP_QUEUE_FULL` — de wachtrij is vol (max 5 queued + active).
- `409 HELP_UNAVAILABLE` — de actie kan nu niet worden uitgevoerd (bijv. ongeldige taak of project).
- `429 RATE_LIMITED` — te veel hulp-POSTs per IP (30/min, 300/dag), met `Retry-After` en `retry_after_seconds`.
- `413 PAYLOAD_TOO_LARGE`, `503 BRAIN_RESTARTING` — zoals bij alle routes.

Een geslaagde POST broadcast een `help`-event op WebSocket/SSE met `{ help_action }`.

### GET `/api/v1/help/actions/:id`

Status van één hulpactie, inclusief de eenmalig toegepaste effecten en de gekoppelde bezoekerstaak (bij `task` en `project`).

```json
{
  "v": 1,
  "at": "...",
  "help_action": { "id": "help_...", "status": "completed", "applied": true, "result_text": "Je bracht me brood. Ik eet het langzaam op.", "start_tick": 118430, "end_tick": 118452, "created_at": "...", "updated_at": "...", "...": "..." },
  "effects": [
    { "id": 1, "help_action_id": "help_...", "effect_type": "need_food", "need_key": "food", "delta": 0.45, "applied_at": "..." },
    { "id": 2, "help_action_id": "help_...", "effect_type": "need_social", "need_key": "social", "delta": 0.05, "applied_at": "..." }
  ],
  "visitor_task": null
}
```

Onbekende id → `404 NOT_FOUND`; lege/ongeldige id → `400 VALIDATION_ERROR`.

## Alder's Winkel en beurs

`GET /api/v1/shop` toont de one-of-one prenten van Alder (nieuwste 48 tekeningen; een verkochte prent blijft als `sold` zichtbaar) met de Ember-prijs (standaard 12), de recente verkopen en de voortgang van zijn spaardoel. `GET /api/v1/purse` geeft alleen het saldo en het spaardoel. Het doel komt uit `apps/server/config/winkel.json` (standaard een koperen sterrenkijker voor De Roost, 500 Embers); `progress` loopt van 0 tot 1. De winkel is zichtbaar op `/winkel`.

```json
{
  "v": 1,
  "at": "...",
  "shop": {
    "name": "Alder's Winkel",
    "tagline": "One-of-one prints from the Hollow, paid into Alder's purse.",
    "currency": "ember",
    "goal": { "id": "brass_spyglass", "title": "A brass spyglass for The Roost", "why": "...", "target_embers": 500, "balance": 384, "saved": 384, "remaining": 116, "progress": 0.768, "reached": false },
    "items": [{ "artifact_id": 669, "title": "Schets ...", "kind": "drawing", "created_day": 23, "created_at": "...", "price": 12, "status": "available", "claimed_by": null, "claimed_at": null, "sold_day": null, "content": "{...}" }],
    "available_count": 1,
    "sold_count": 0,
    "recent_sales": []
  }
}
```

`GET /api/v1/purse` geeft `{ v, at, purse: { currency: "ember", balance, goal } }` met dezelfde `goal`-vorm.

### POST `/api/v1/shop/claim`

Laat een bezoeker één prent claimen. Body (strikt): `{ "artifact_id": 123, "visitor_name": "Merlijn" }` (`visitor_name` 1–40 letters, cijfers of eenvoudige leestekens). De prijs wordt als gewone verkoop in het Ember-grootboek geboekt en het saldo van Alder stijgt; de prent is daarna weg (`sold`). Antwoord `201`:

```json
{
  "v": 1,
  "at": "...",
  "sale": { "artifact_id": 123, "title": "Schets ...", "buyer_name": "Merlijn", "price": 12, "world_day": 23, "sold_at": "..." },
  "purse": { "currency": "ember", "balance": 396, "goal": { "...": "..." } }
}
```

Foutcodes: `400 VALIDATION_ERROR` (ongeldige body of onbekend veld), `404 NOT_FOUND` (onbekend artefact of geen tekening), `409 SOLD_OUT` (prent al verkocht), `429 RATE_LIMITED` (5 per minuut en 20 per dag per IP, met `Retry-After` en `retry_after_seconds`). Een geslaagde claim broadcast `economy_updated`.

## Overige endpoints

Naast de hierboven uitgewerkte routes kent de server deze actieve endpoints (zie `apps/server/src/api/app.ts` en `apps/server/src/api/v21Routes.ts`):

> **Legacy-besluit (21 december 2026):** `GET /api/v1/maker/requests` blijft bestaan als legacy/compatibiliteitsendpoint voor het bestand `maker-requests.json`. De leidende bron voor Maker-verzoeken en het bord is SQLite via `GET /api/v1/wants` en `GET /api/v1/bounty-board`; nieuwe functies en UI lezen uitsluitend die bron.

| Methode | Pad | Inhoud |
|---|---|---|
| GET | `/api/v1/learning` | Leerpaden: `data` met tracks (voortgang, tier, huidige stage/titel) en self-efficacyregels |
| GET | `/api/v1/maker/requests` | Legacy bestandslog (`maker-requests.json`) met `meta` (5/2), `requests`, `pending_count`, `unacknowledged_count`, `can_submit`, `cooldown_remaining_cycles` en `open_slots`; de levende bord-/Wants-spiegel gebruikt SQLite via `/api/v1/wants` en `/api/v1/bounty-board` |
| GET | `/api/v1/brain/mri` | Live MRI-snapshot: ringen, knopen, vitals, geheugenpartities, verdringingslog |
| GET | `/api/v1/wants` | Maker-verzoeken met `meta` (`cooldown_cycles: 5`, `max_open_requests: 2`), `requests`, `pending_count`, `open_slots` en `can_submit`, plus `residents` en `resident_wants` (bewonerswensen en plannen uit echte behoeften, zones en acties) |
| GET | `/api/v1/wants/residents` | Bewonerswensen en plannen van Alder, Tik en Echo: `residents` (`needs`, `active_want_id`, `last_reaction`), `wants` (`need_key`, `zone_id`, `plan` met echte `action_id`/`location_id`, `status`, `progress_sec`, `reason`, `reaction`), `active_count` en `fulfilled_count` |
| POST | `/api/v1/admin/wants/:id` | Maker beslist: body `{ "status": "granted" of "declined", "maker_note"?: string }` (max 600 tekens); antwoord `{ request }`, `404` bij onbekende id |
| GET | `/api/v1/bounty-board` | Bounty Board zoals op locatie `bounty_board`: positie, `capacity`, `occupied`, `cards` (Maker-verzoeken), plus `requests` (alle kaarten zonder capaciteitsknip) en hetzelfde `meta`/`pending_count`/`open_slots`/`can_submit` als `/api/v1/wants`; de Wants-pagina leest deze ene bron |
| GET | `/api/v1/bounties` | Bounties met `reward_embers`, goedgekeurde inzendingen en reacties (`items`, `count`); de drie startvragen van de wereld hebben `is_example: true`, vragen van Alder `false` |
| POST | `/api/v1/bounties/:id/submit` | Inzending toevoegen: body `{ "visitor_name", "image_url", "caption"? }` (http(s)-URL max 500, caption max 300); `201 { submission }`, `404` bij onbekende bounty |
| POST | `/api/v1/bounties/:id/review` | Inzending beoordelen: body `{ "submission_id", "decision": "approved" of "rejected", "note"?, "alder_reaction"? }` (strikt; note max 300, reactie max 280). `rejected` geeft `review_note`/`reviewed_at` en geen beloning, de bounty blijft open. De eerste `approved` inzending keert `reward_embers` één keer uit (`bounty_rewards`), zet de bounty op `fulfilled` en antwoordt `{ bounty, submission, reward }`. `404 NOT_FOUND`, `409 ALREADY_REVIEWED`, `409 BOUNTY_CLOSED`, `429 RATE_LIMITED` |
| POST | `/api/v1/bounties/:id/close` | Open of fulfilled bounty sluiten: body `{ "note"?: string }` (max 300). Wachtende inzendingen worden afgewezen met de notitie en er wordt geen beloning uitgekeerd; een fulfilled bounty houdt zijn `bounty_rewards`-rij. Antwoord `{ bounty, rejected_entries }`; `404 NOT_FOUND`, `409 BOUNTY_NOT_OPEN` |
| GET | `/api/v1/world/space` | Actuele wereldruimte: stations (capaciteit, gebruikt, vrij), wereldgrid, bounds en `expanded` |
| GET | `/api/v1/world/layout` | `layout` (17 locaties, 24 waypoints, bounds, zones, waypoint_graph), `interiors`, `colliders` en `trellis_manifest` |
| GET | `/api/v1/world/art-wall` | Kunstmuur in The Ruins: `items` met de tekeningen die een `wall_slot` (1–40) hebben, gesorteerd op slot, plus `capacity: 40` |
| POST | `/api/v1/interact/point` | Bezoeker wijst een grondpunt aan: body `{ "x", "z", "visitor_id"? }` (strikt); Alder krijgt een neutrale `recent_events`-regel, kijkt naar het punt als hij vrij is en krijgt een beslissingstrigger. `200 { point, text, place, cooldown_ms }`, `400` bij ongeldige body of buiten de wereld, `409 ZONE_LOCKED` in een gesloten zone, `429 RATE_LIMITED` met `Retry-After` tijdens de cooldown van 6 s per bezoeker of IP. Broadcast `visitor_point` |
| GET | `/api/v1/world/props` | Enige bron van waarheid voor fysieke propstaat: deuren, kastjes, glas­scherven, waterniveau van de vijver en opgeslagen items. Elke prop heeft `kind`, `zone_id`, `state`, `locked`, `updated_at` en `updated_by` |
| POST | `/api/v1/world/props/:id` | Wijzig één prop met een strikte state-patch: `open` (deur/kastje), `stored_items` of `items` (lijst van `{ "slug", "quantity" }`), `count` (scherven 0–500) of `level` (water 0–1), plus optionele `visitor_id`. Alleen de velden van het propsoort zijn toegestaan. `200 { prop }`, `404 NOT_FOUND`, `409 ZONE_LOCKED` in een gesloten zone, `400 VALIDATION_ERROR`. Broadcast `world_props_updated` |
| GET | `/api/v1/hands/:visitor_id` | Twee handen van een bezoeker: `visitor_id`, `hands.left`, `hands.right`, `hat_on_alder`, `movable_props` (kinds `item` en `hat`), Alders live positie `alder: { x, z }` en `reach` (4,5 m) |
| POST | `/api/v1/hands/:visitor_id/pickup` | Pak een beweegbaar voorwerp op: body `{ "prop_id", "hand"? }` (strikt). Eén voorwerp per hand op `world_props_state`; antwoord view + `prop`; broadcast `world_props_updated`; `404 NOT_FOUND`, `409 NOT_MOVABLE`, `ALREADY_HELD`, `PROP_WORN`, `HAND_FULL`, `HANDS_FULL` of `TOO_FAR` (Alder staat verder dan `reach`) |
| POST | `/api/v1/hands/:visitor_id/place` | Zet het voorwerp in `hand` neer: body `{ "hand", "x", "z" }` (strikt). Geldige plek = binnen bounds, open zone, niet in de vijver en vrij van andere rustende voorwerpen en binnen `reach` (4,5 m) van Alder; antwoord view + `prop`; `409 NOT_HELD`, `INVALID_PLACE`, `ZONE_LOCKED` of `TOO_FAR` |
| POST | `/api/v1/hands/:visitor_id/hat` | Hoed op Alder of eraf: body `{ "action": "put_on" | "take_off", "hand"? }` (strikt). `put_on` zet een gedragen hoed op Alder; `take_off` pakt Alder zijn hoed in een vrije hand; antwoord view + `prop`; `409 NOT_HELD`, `ALREADY_WORN`, `NOT_WEARING`, `HAND_FULL` of `HANDS_FULL` |
| GET | `/api/v1/letter-board` | Brievenplank op de Roost uit `world_props_state`: `board` met `prop_id`, `label`, `x`, `z`, `capacity` (12), `count`, `remaining`, `max_length` (140), `rate_limit` (`max` 2 per `window_sec` 600), `letters` (wachtrij met `priority` 0–2, oudste eerst), `read_count`, `read_letters` (gelezen door Alder, met `read_at` en `read_by`) en met `?visitor_id=` ook `visitor.remaining` en `visitor.retry_after_sec` |
| POST | `/api/v1/letter-board/letters` | Laat een korte brief achter: body `{ "visitor_id", "text", "priority"? }` (strikt, tekst 1–140 tekens, geen stuurtekens, prioriteit 0–2 standaard 0); `201 { letter, board }`; broadcast `world_props_updated`; `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 BOARD_FULL` als de wachtrij vol is, `429 RATE_LIMITED` met `Retry-After` als deze bezoeker al 2 brieven in 10 minuten schreef |
| POST | `/api/v1/letter-board/read` | Vraag Alder de brievenplank te lezen: body `{ "visitor_id"? }` (strikt). Alder plant de actie `read_letter_board` in op de Roost, leest de oudste brief met de hoogste prioriteit en verplaatst die van `letters` naar `read_letters`; `202 { requested, action, board }`; `400 VALIDATION_ERROR`, `409 BOARD_EMPTY`, `409 ALDER_SLEEPING`, `409 ACTION_REJECTED` |
| DELETE | `/api/v1/letter-board/letters` | Beheerroute met `Authorization: Bearer <TRELLIS_WORKER_TOKEN>`. Body `{ "ids": [...] }` (strikt, 1–24 brief-id's); verwijdert die brieven uit de wachtrij en de gelezen lijst, broadcast `world_props_updated` en antwoordt `{ removed, removed_ids, board }`; `401 UNAUTHORIZED`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED` |
| GET | `/api/v1/workbench` | Werkbank op de Roost uit `world_props_state`: `workbench` met `prop_id` (`workbench:roost`), `label`, `x`, `z`, vaste onderdelen `parts` (whitelist met live staat `free`/`held`/`worn`/`missing` en `available`), vaste recepten `recipes` en bewaarde `prototypes` (max 24) met `outcome`, `recipe_id`, `output_id`, `output_label`, gebruikte `parts`, `code`, `message`, `created_by` en `created_at`, plus `success_count`, `failed_count` en `prototype_limit` |
| POST | `/api/v1/workbench/combine` | Combineer onderdelen aan de werkbank: body `{ "visitor_id", "parts": [...] }` (strikt; 2–3 verschillende onderdelen uit de Zod-whitelist `brass_cup`, `paper_lantern`, `spare_hat`). Een gedeeld recept geeft `201 { accepted: true, code: "OK", prototype, workbench }` met een prototype `outcome: "success"`; een geldige combinatie zonder recept geeft `200 { accepted: false, code: "WORKBENCH_NO_RECIPE", prototype, workbench }` en bewaart een mislukt prototype met de gebruikte onderdelen. Broadcast `world_props_updated`; `400 UNKNOWN_WORKBENCH_PART` bij een onderdeel buiten de whitelist, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 WORKBENCH_PART_UNAVAILABLE` als een onderdeel niet vrij in de wereld staat |
| GET | `/api/v1/nest` | Nest op de Roost uit `world_props_state`: `nest` met `prop_id` (`nest:roost`), `label`, `x`, `z`, whitelist `gifts` (`gift:roost:bell`, `gift:roost:leaf`, `gift:roost:tin`) met `status` (`waiting`/`approved`/`tossed`), `inspected`, `inspected_by`, `inspected_at`, `decided_by`, `decided_at`, `pick_count`, huidige `x`/`z`, `visible` en `message`, whitelist `pots` (`pot:roost:clay`, `pot:roost:glazed`) met `status` (`intact`/`broken`/`cleaned`), `shard_count`, `x`, `z`, `placed_by`, `placed_at`, `cleaned_by`, `cleaned_at`, `visible` en `message`, `favorite` (Alder's favoriete voorwerp met `gift_id`, `slug`, `label`, `pick_count`, `line`, `obsession`, `chosen_at`) en `counts` (`waiting`, `approved`, `tossed`, `intact`, `broken`, `cleaned`, `shards_remaining`) |
| POST | `/api/v1/nest/gifts/inspect` | Laat Alder een cadeautje inspecteren: body `{ "visitor_id", "gift_id" }` (strikt; Zod-whitelist `gift:roost:bell`, `gift:roost:leaf`, `gift:roost:tin`). Zet `inspected` op `world_props_state`, geeft `{ gift, nest }` en broadcast `world_props_updated`; `400 UNKNOWN_NEST_GIFT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 GIFT_ALREADY_APPROVED`, `409 GIFT_TOSSED` |
| POST | `/api/v1/nest/gifts/approve` | Keur een geïnspecteerd cadeautje goed: body `{ "visitor_id", "gift_id" }`. Verplaatst het naar de vaste goedgekeurde plek in de Roost (3D zichtbaar), maakt het Alder's favoriet en geeft `{ gift, nest }`; broadcast `world_props_updated`; `400 UNKNOWN_NEST_GIFT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 GIFT_NOT_INSPECTED`, `409 GIFT_ALREADY_APPROVED`, `409 GIFT_TOSSED` |
| POST | `/api/v1/nest/gifts/toss` | Wip een geïnspecteerd cadeautje uit het nest: body `{ "visitor_id", "gift_id" }`. Zet `status` op `tossed`, verbergt het cadeautje in 3D en maakt het niet meer oppakbaar; geeft `{ gift, nest }`; broadcast `world_props_updated`; `400 UNKNOWN_NEST_GIFT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 GIFT_NOT_INSPECTED`, `409 GIFT_ALREADY_APPROVED`, `409 GIFT_TOSSED` |
| POST | `/api/v1/nest/gifts/pick` | Laat Alder zijn goedgekeurde favoriete cadeautje pakken: body `{ "visitor_id", "gift_id" }`. Verhoogt `pick_count` en werkt `favorite`/obsessie bij; geeft `{ gift, nest }`; broadcast `world_props_updated`; `400 UNKNOWN_NEST_GIFT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 GIFT_NOT_APPROVED`, `409 GIFT_TOSSED` |
| POST | `/api/v1/nest/pots/place` | Zet een intacte pot neer en breek hem: body `{ "visitor_id", "pot_id", "x", "z" }` (strikt; Zod-whitelist `pot:roost:clay`, `pot:roost:glazed`). Controleert de plek (`bounds`, open zone, geen water, afstand) en zet `status` op `broken` met blijvende `shard_count`; geeft `{ pot, nest }`; broadcast `world_props_updated`; `400 UNKNOWN_NEST_POT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 INVALID_PLACE`, `409 POT_NOT_INTACT`, `409 POT_CLEANED` |
| POST | `/api/v1/nest/pots/clean` | Ruim de scherven van een gebroken pot op: body `{ "visitor_id", "pot_id" }`. Zet `status` op `cleaned` en verwijdert de scherven uit de 3D-wereld; geeft `{ pot, nest }`; broadcast `world_props_updated`; `400 UNKNOWN_NEST_POT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 POT_NOT_BROKEN`, `409 POT_CLEANED` |
| GET | `/api/v1/pots` | Breekbare tuinpotten uit `world_props_state`: vier potten (`pot:shrine:clay`, `pot:shrine:glaze` bij het altaarplein; `pot:garden:clay`, `pot:garden:glaze` bij de keukentuin) met `id`, `location_id`, `slug`, `label`, `status` (`intact`/`broken`/`cleaned`), `shard_count`, `x`, `z`, `broken_by`, `broken_action`, `broken_at`, `cleaned_by`, `cleaned_at` en `message` |
| POST | `/api/v1/pots/break` | Stoot of gooi een intacte tuinpot: body `{ "visitor_id", "pot_id", "action": "push" \| "throw", "x"?, "z"? }` (strikt; Zod-whitelist van de vier tuinpotten). `throw` vereist een geldige plek binnen 9 m van de pot. Zet de pot op `broken` met blijvende scherven (`shard_count`), schrijft een neutraal prop-event, feedregel en korte herinnering, geeft `{ pot, pots }`; broadcast `world_props_updated`; `400 UNKNOWN_POT`, `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 INVALID_PLACE`, `409 POT_ALREADY_BROKEN`, `409 POT_CLEANED`. Alder ruimt oude scherven zelf op als hij op die plek is |
| GET | `/api/v1/notebook` | Alder's notitieboek op de Roost uit `world_props_state`: `notebook` met `prop_id` (`notebook:alder`), `label`, `x`, `z`, `cooldown_ms` (10000), `notes` (nieuwste eerst) met `id`, `kind` (`moved`/`returned`), `prop_id`, `label`, huidige `x`/`z`, vaste `home_x`/`home_z`, `text`, `created_by`, `created_at`, `places` voor de vaste plekken (`brass_cup`, `paper_lantern`, `spare_hat`) met `status` (`home`/`moved`/`carried`/`worn`), `home_x`, `home_z`, `x`, `z`, `held_by`, `hand`, `worn_by`, `displaced`, `last_note_kind`, `note_count` en `counts` (`moved`, `home`, `carried`, `worn`, `notes`, `max_notes` 60) |
| POST | `/api/v1/notebook/observe` | Laat Alder merken wat er verplaatst is: body `{ "visitor_id" }` (strikt Zod-object). Vergelijkt rustende voorwerpen (`item:brass_cup`, `item:paper_lantern`, `hat:spare`) met hun vaste plek op `world_props_state` en schrijft minstens 10 s rust per voorwerp maximaal één notitie per verplaatsing of terugkeer; onderdelen in de hand of op Alder wachten tot ze weer staan. Geeft `{ observed, changed, note, notebook }` en broadcast `world_props_updated` als het notitieboek verandert; `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `503 UNAVAILABLE` |
| GET | `/api/v1/care` | Alder's dorst en honger, water en voerbak uit `world_props_state`: `care` met `prop_id` (`care:alder`), `label`, `x`, `z`, `thirst` en `hunger` (0–1, lopen langzaam op), `thresholds` (`warn` 0.7, `slow` 0.5), `effects` (`quiet`, `movement_scale`, `pace_scale`, `label`), `warning` (`active`, `kind` `thirst`/`hunger`/`both`, `message`), `waters` voor `water:butt` (Roost water butt) en `water:ditch` (Kitchen garden ditch) met `level`, `cost` en `can_drink`, en `trough` (`trough:roost`) met `feed`, `capacity` 4, `pocket_feed`, `can_eat`, `can_fill` en `can_empty` |
| POST | `/api/v1/care/drink` | Laat Alder drinken: body `{ "visitor_id", "source": "butt" \| "ditch" }` (strikt Zod-object). Verlaagt dorst met 0.45; waterniveau daalt met 0.08 (ton) of 0.04 (sloot) op `world_props_state`; geeft `{ care, note, changed_props }` en broadcast `world_props_updated` per gewijzigde prop; `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 WATER_EMPTY`, `503 UNAVAILABLE` |
| POST | `/api/v1/care/eat` | Laat Alder uit de voerbak eten: body `{ "visitor_id" }` (strikt). Verlaagt honger met 0.45 en haalt één portie uit `trough:roost`; geeft `{ care, note, changed_props }` en broadcast `world_props_updated`; `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 TROUGH_EMPTY`, `503 UNAVAILABLE` |
| POST | `/api/v1/care/trough/empty` | Maakt de voerbak leeg: body `{ "visitor_id" }` (strikt). Zet `feed` op 0 op `world_props_state`; geeft `{ care, note, changed_props }` en broadcast `world_props_updated`; `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 TROUGH_ALREADY_EMPTY`, `503 UNAVAILABLE` |
| POST | `/api/v1/care/trough/fill` | Vult de voerbak met voer uit Alder's broekzak: body `{ "visitor_id" }` (strikt). Verhoogt `feed` met 1 en verlaagt `pocket_feed` met 1 op `world_props_state`; geeft `{ care, note, changed_props }` en broadcast `world_props_updated`; `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 ZONE_LOCKED`, `409 TROUGH_FULL`, `409 POCKET_EMPTY`, `503 UNAVAILABLE` |
| GET | `/api/v1/inventory` | Buidel, plank, atelierbank en werelditems, recepten, actieve effecten, uitrusting, beroepen en daglimieten |
| GET | `/api/v1/crafting` | Recepten per ambacht (`alchemy`, `smithing`, `runecrafting`), beroepen en daglimieten |
| GET | `/api/v1/economy` | Ember-saldo, laatste 50 ledgerregels, dagtotalen en Echo's dagstatus |
| GET | `/api/v1/shop` | Alder's Winkel: one-of-one prenten, prijs, status, recente verkopen en het spaardoel van de beurs |
| GET | `/api/v1/purse` | Beurs van Alder: Ember-saldo en spaardoel (`goal`) |
| POST | `/api/v1/shop/claim` | Prent claimen: body `{ "artifact_id", "visitor_name" }`; boekt Embers in het grootboek en markeert de prent als verkocht; `201 { sale, purse }`, `404`/`409 SOLD_OUT`/`429` |
| POST | `/api/v1/economy/sell` | Worker-token. Body `{ "item_slug", "quantity"?: 1–3 }`; verkoop aan Echo na donker, anders `409 ECHO_CLOSED` |
| POST | `/api/v1/economy/buy` | Worker-token. Body `{ "item_slug", "quantity"?: 1–2 }`; koop van Echo na donker, anders `409 ECHO_CLOSED` |
| POST | `/api/v1/vending/gift` | Body `{ "visitor_name", "item_slug", "note"?: string }` (note max 160); geeft één catalogusitem aan Alder: `201 { granted, guaranteed_drop, catalog_item, inventory_item, vending_event_id }`, `404 ITEM_NOT_FOUND` bij onbekende slug |
| GET | `/api/v1/trellis/jobs/next` | Worker-token. Claimt de volgende taak voor `worker_id` (query of `x-worker-id`-header); antwoord `{ job }` of `{ job: null }` |
| GET | `/api/v1/trellis/jobs` | Worker-token. Taken met `counts`; query `status` (`queued`, `claimed`, `processing`, `completed`, `failed`) en `limit` (1–200, standaard 50) |
| POST | `/api/v1/trellis/jobs/:id/complete` | Worker-token. Body `{ "worker_id", "status": "completed" of "failed", "glb_base64", "photo_base64", "photo_mime"?, "error_msg"? }`; bodylimiet 64 MB; `completed` vereist beide base64-bestanden |
| GET | `/api/v1/artifacts/:id/export.svg` | Drukklare transparante SVG van een tekening met veilige marge |
| GET | `/api/v1/artifacts/:id/export.png` | Transparante PNG van een tekening op 300 DPI |
| GET | `/api/v1/artifacts/:id/print-check` | Drukcontrole: strekdikte, contrast op licht en donker shirt, palet, marge |
| GET | `/api/v1/bank` | Ember Bank: totaal, gereserveerde savings, besteedbaar, spaardoel, bankgrootboek en bestellingen |
| POST | `/api/v1/bank/deposit` | Worker-token. Body `{ "amount": positive integer }`; reserveert besteedbare Embers als savings |
| POST | `/api/v1/bank/withdraw` | Worker-token. Body `{ "amount": positive integer }`; maakt savings weer besteedbaar |
| POST | `/api/v1/bank/goal` | Worker-token. Body `{ "title", "target_embers", "why"? }`; stelt het spaardoel in |
| POST | `/api/v1/bank/order` | Worker-token. Body `{ "item_slug", "quantity"? }`; lokale bestelling uit besteedbare Embers via het Ember-grootboek |
| GET | `/api/v1/learning/requests` | Leesaanvragen met status, open aantal, limiet en domeinlijst |
| POST | `/api/v1/learning/requests` | Body `{ "topic", "source_url", "reason"?, "requested_by"?: "visitor" of "alder" }`; `alder` vereist worker-token; blokkeert ongewenste of niet-toegestane domeinen |
| POST | `/api/v1/admin/learning/requests/:id` | Body `{ "status": "approved" of "rejected" }`; keurt een leesaanvraag goed of af |
| GET | `/api/v1/learning/notes` | Opgeslagen leesnotities met korte Engelse feiten, woorden, bron-URL en datum |
| GET | `/api/v1/learning/words` | Geleerde woorden met betekenis, voorbeeldzin, bron en gebruikstelling |
| GET | `/api/v1/learning/browser` | Status van de leeslus: aanvragen, notities, woorden, promptbudget, domeinlijst en CDP-URL |

## Realtime

### WebSocket `/ws/world`

Verbind met `ws://127.0.0.1:8787/ws/world` (lokaal) of `wss://<domein>/ws/world` (achter Caddy). Bij verbinden stuurt de server direct een `hello`-event met de huidige snapshot. Daarna volgen alle `hub`-events. Clientberichten:

- `{"type":"ping"}` → `{"type":"pong","at":"..."}`
- `{"type":"subscribe"}` → opnieuw een `hello`-event

Limieten: frames zijn maximaal 64 kB; een groter frame sluit de verbinding met code `1009`. Per serverproces zijn maximaal 500 gelijktijdige WebSocket-clients toegestaan; daarboven antwoordt de upgrade met `503 Service Unavailable` en `Retry-After: 5`.

Elk event heeft de vorm `{ "type": "...", "at": "<ISO>", "data": ... }`:

| Type | `data` |
|---|---|
| `hello` | `NowResponse`-snapshot (bij verbinden en na `subscribe`) |
| `state` | `NowResponse` bij een toestandswijziging |
| `world_tick` | `alder` (positie, locatie, kamer, actie, spraak, sleeping), `tik`, `time` (day/minute/clock/phase) en `weather` (weather, kind, prev, blend, temperature_c, mood_modifier) |
| `actor_positions` | actuele posities van Alder en Tik |
| `action_started`, `action_completed` | actie-uitvoering en locatie |
| `decision` | gekozen beslissing, bron, gedachte/gevoel |
| `speech` | korte uitspraak van Alder (met `expires_at` en wereldtijd) |
| `help` | nieuwe of bijgewerkte hulpactie (`help_action`) |
| `offering` | nieuw briefje |
| `sleep` | slaap/wakker-overgang |
| `artifact` | nieuw artefact (tekening, code, muziekpatch, dagboek, kompas) |
| `companion` | Tik-positie of flip/help |
| `brain_mri_tick` | MRI-tick: `ring_stage`, `active_nodes`, `edges`, `mode`, callout en `mind_fullness` |
| `action_toast` | korte toast (`icon`, `label`, `world_time`, `action`, `expires_at`) |
| `vending_jam` | automaat: `item_slug`, `buyer_type`, `buyer_name`, `stuck`, `shaken_count`, `message` |
| `companion_gift` | Tik brengt iets: `item_name`, `item_slug`, `found_location`, `gifted_at` |
| `interior_transition` | Alder gaat naar binnen of buiten: `building_id`, `location_id`, `room_id`, `direction`, `position` |
| `wall_art_updated` | kunstmuur: `artifact_id`, `wall_slot`, `title`, `image_url`, `archived_to_ruins` |
| `visitor_point` | bezoeker wijst een punt aan: `x`, `z`, `visitor_id`, `text`, `place` (de 3D-scène toont een rimpel) |
| `world_props_updated` | gewijzigde propstaat: `prop` (volledige `WorldPropRecord` met kind, zone, state en `locked`) |
| `resident_wants_updated` | nieuwe of afgeronde bewonerswens: `wants` (gewijzigde `ResidentWantRecord`s) en `residents` (samenvatting met behoeften en laatste reactie) |
| `inventory_updated` | `reason`, `item_slug`, `quantity`, `storage_slot`, `source` |
| `effect_started` | actief effect: `effect_key`, `source_item_slug`, `label`, `visual_fx`, `started_at`, `expires_at` |
| `item_asset_ready` | `item_slug`, `target_type`, `model_glb_url`, `photo_url`, `asset_status` |
| `economy_updated` | `balance`, `delta`, `kind`, `item_slug` |
| `bounty_board_updated` | volledige `board`-payload (positie, capaciteit, kaarten) |
| `world_space_updated` | volledige `space`-staat |
| `pong` | antwoord op ping |

### SSE `/api/v1/stream`

Zelfde eventformaat als WebSocket, als Server-Sent Events:

```
event: hello
data: {"type":"hello","at":"...","data":{...}}

: hartslag
```

Heartbeat elke 15 seconden. Stuur `Accept: text/event-stream`; achter Caddy is buffering uitgeschakeld (`flush_interval -1` op `/api/*`) en is `/api/v1/stream` uitgezonderd van `encode`, zodat ook gecomprimeerde requests direct streamen. Per serverproces zijn maximaal 500 gelijktijdige SSE-streams toegestaan; daarboven volgt `503` met `error.code: "TOO_MANY_STREAMS"` en `Retry-After: 5`.

## Curl-voorbeelden

Alle onderstaande GET- en POST-voorbeelden zijn tegen de echte server gecontroleerd. Vul voor `<id>` een bestaande id in uit de bijbehorende lijst; de worker-routes vragen `Authorization: Bearer $TRELLIS_WORKER_TOKEN`.

```bash
BASE=http://127.0.0.1:8787
# Lezen
curl -fsS "$BASE/api/v1/health"
curl -fsS "$BASE/api/v1/now"
curl -fsS "$BASE/api/v1/state"
curl -fsS "$BASE/api/v1/feed?limit=5"
curl -fsS "$BASE/api/v1/mind"
curl -fsS "$BASE/api/v1/memories"
curl -fsS "$BASE/api/v1/who"
curl -fsS "$BASE/api/v1/learning"
curl -fsS "$BASE/api/v1/facts"
curl -fsS "$BASE/api/v1/artifacts?kind=drawing&limit=5"
curl -fsS "$BASE/api/v1/shrine/offerings?limit=5"
curl -fsS "$BASE/api/v1/help/actions"
curl -fsS "$BASE/api/v1/brain/mri"
curl -fsS "$BASE/api/v1/inventory"
curl -fsS "$BASE/api/v1/crafting"
curl -fsS "$BASE/api/v1/economy"
curl -fsS "$BASE/api/v1/shop"
curl -fsS "$BASE/api/v1/purse"
curl -fsS "$BASE/api/v1/world/layout"
curl -fsS "$BASE/api/v1/world/space"
curl -fsS "$BASE/api/v1/wants"
curl -fsS "$BASE/api/v1/bounty-board"
curl -fsS "$BASE/api/v1/bounties"
curl -fsS "$BASE/api/v1/maker/requests"
# Schrijven (open routes)
curl -fsS -X POST "$BASE/api/v1/shrine/offerings" \
  -H 'Content-Type: application/json' \
  -d '{"visitor_name":"Merlijn","message":"Kun je een tekening van de maan boven de vijver maken?"}'
curl -fsS -X POST "$BASE/api/v1/help/actions" \
  -H 'Content-Type: application/json' \
  -d '{"kind":"food","payload":{"note":"een warm brood"},"idempotency_key":"curl-demo-0001","visitor_id":"Merlijn"}'
curl -fsS "$BASE/api/v1/help/actions/<id>"
curl -fsS -X POST "$BASE/api/v1/bounties/<id>/submit" \
  -H 'Content-Type: application/json' \
  -d '{"visitor_name":"Merlijn","image_url":"https://example.com/bounty.webp","caption":"A moonlit sketch"}'
curl -fsS -X POST "$BASE/api/v1/admin/wants/<id>" \
  -H 'Content-Type: application/json' \
  -d '{"status":"granted","maker_note":"Added to the atelier."}'
curl -fsS -X POST "$BASE/api/v1/vending/gift" \
  -H 'Content-Type: application/json' \
  -d '{"visitor_name":"Merlijn","item_slug":"<catalog-slug>","note":"For your next brew."}'
curl -fsS -X POST "$BASE/api/v1/shop/claim" \
  -H 'Content-Type: application/json' \
  -d '{"artifact_id":123,"visitor_name":"Merlijn"}'
curl -fsS -X POST "$BASE/api/v1/shrine/offerings/<id>/like"
# Worker-routes (bearer token)
curl -fsS -H "Authorization: Bearer $TRELLIS_WORKER_TOKEN" "$BASE/api/v1/trellis/jobs"
curl -fsS -H "Authorization: Bearer $TRELLIS_WORKER_TOKEN" "$BASE/api/v1/trellis/jobs/next?worker_id=item-forge"
curl -fsS -X POST -H "Authorization: Bearer $TRELLIS_WORKER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"item_slug":"<slug>","quantity":1}' "$BASE/api/v1/economy/sell"
curl -fsS -X POST -H "Authorization: Bearer $TRELLIS_WORKER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"item_slug":"<slug>","quantity":1}' "$BASE/api/v1/economy/buy"
curl -fsS -X POST -H "Authorization: Bearer $TRELLIS_WORKER_TOKEN" -H 'Content-Type: application/json' \
  -d '{"worker_id":"item-forge","status":"failed","error_msg":"example"}' "$BASE/api/v1/trellis/jobs/<id>/complete"
# Live stream
curl -fsS -N "$BASE/api/v1/stream"      # SSE; Ctrl+C om te stoppen
```

## Wijzigingen tweede uitbreiding (17 december 2026)

Er zijn **geen nieuwe endpoints** en geen wijzigingen aan de request/response-contracten van `/now`, `/state`, `/help/actions` of de realtime-kanalen. De tweede uitbreiding is intern:

- `/api/v1/now` (en alias `/state`) blijft de bron voor de wereldklok (`world.clock`, wereldtijd op 3× tempo), `world.sleeping`, `phase`, de zeven needs met `need_meta` en `missing`, `help_actions` en `doing.progress_percent`.
- De wereldconfig (`town-layout.json`) bevat 200 × 145 bounds, 17 locaties, 24 waypoints, 41 knopen, 56 paden en 5 zones. Afgesloten zones leveren geen acties of `walk_to`-doelen; de engine weigert ze met `Afgesloten zone: <id>`.
- In de derde uitbreiding verandert het publieke API-contract niet. Het ritmeverschil (wakker rond 16:00, actiever in de nacht, slaap 09:00–16:00 wereldtijd) komt uit `config` en `world.sleeping`; de prompt bevat intern `ritme` met fase/activiteit. De negen interieurgebouwen (59 props) gebruiken dezelfde buiten-/binnenmaten in de configuratie, maar er komt geen nieuw interieur-endpoint.
- De webpagina's zijn `/`, `/map` (kaart, gelinkt in de footer), `/brain`, `/memories`, `/wants`, `/bounties`, `/winkel`, `/dagboek`, `/admin`, `/developers` en `/facts`; `/facts` is de publieke uitlegpagina "How Alder works" met live uitleg en ruwe-data-links.
- Het brein gebruikt intern `lookup` (max 3 refs) in het beslisschema; dit is geen publiek API-veld. Retrieval loopt via de lokale SQLite FTS5-index `knowledge_fts` (migratie `20261217_retrieval_fts.sql`, automatisch en idempotent). Er komen geen extra services of poorten bij.

## Configuratie en beveiliging

- De frontend krijgt alleen dezelfde-origin API-URL (of `NEXT_PUBLIC_API_URL` bij een aparte API-host) en nooit een LLM-sleutel.
- `LLM_SMALL_*` en `LLM_BIG_*` staan uitsluitend in `.env` op de server; `.env` staat in `.gitignore`.
- De server bindt standaard op `127.0.0.1`; zet hem niet rechtstreeks open op internet. Gebruik Caddy voor TLS en routing.
- Zie [DEPLOYMENT.md](DEPLOYMENT.md) voor start/stop, backups en productie.
