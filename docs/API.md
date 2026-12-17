# Alder's Hollow — API v1

De server draait standaard op `http://127.0.0.1:8787`. De browser praat via Next.js/Caddy met dezelfde origin; de server is de enige die het LLM-endpoint benadert (op de VPS: het lokale model op de desktop-GPU via de reverse SSH-tunnel op `127.0.0.1:11435`).

## Conventies

- **Envelope:** elk JSON-antwoord bevat `"v": 1` en `"at": "<ISO-8601 UTC>"`, plus de velden hieronder.
- **Fouten:** `{ "v": 1, "at": "...", "error": { "code": "...", "message": "...", "issues"?: [...] } }`.
- **CORS:** alleen geconfigureerde `WEB_ORIGIN`-origin(s) (komma-gescheiden) en `http://localhost:3000` / `http://127.0.0.1:3000`.
- **Bodylimiet:** 32 kB. `Content-Type: application/json` voor POST.
- **Rate limit POST:** 5 briefjes per minuut en 20 per dag per IP. Bij overschrijding: `429 RATE_LIMITED` met `Retry-After` (seconden).
- **Herstartmodus:** als het brein start op of herstart, geven alle `/api/v1/*`-routes behalve `/api/v1/health` tijdelijk `503 BRAIN_RESTARTING` met `Retry-After: 2`. Als Alder slaapt is dat géén 503: `/now` geeft dan `world.sleeping: true`.
- **Schrijfacties:** alleen `POST /api/v1/shrine/offerings`. Alle andere routes zijn read-only.
- **Tijd:** wereldtijd is `world.day` (vanaf 1) en `world.minute` (0–1440, 1080 = 18:00). `clock` is `UU:MM`. Beide tijdsschalen staan op 1,0: één werelddag duurt 24 echte uren (1 wereldminuut = 1 echte minuut); Alder is actief van 18:00 tot 08:00 en slaapt van 08:00 tot 18:00.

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

### GET `/api/v1/now`

Huidige toestand van Alder. Antwoord header: `Cache-Control: public, max-age=15`.

```json
{
  "v": 1,
  "at": "2026-12-17T04:15:00.000Z",
  "doing": {
    "action": "draw_in_atelier",
    "label": "Een alchemie-schets of tekening maken",
    "location": "atelier",
    "started_at": "2026-12-17T04:14:20.000Z",
    "ends_at": "2026-12-17T04:15:50.000Z",
    "progress": 0.44
  },
  "thought": "De lijnen willen nog niet sluiten.",
  "speech": null,
  "feeling": { "mood": 0.31, "energy": 0.62, "words": "rustig en nog wat onvoldaan" },
  "needs": { "rest": 0.38, "curiosity": 0.52, "social": 0.30, "expression": 0.18, "quiet": 0.22 },
  "world": {
    "day": 3, "minute": 1335, "clock": "22:15", "phase": "active",
    "weather": "mist", "sleeping": false, "time_scale": 1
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

- `doing.progress` is `null` als er geen eindtijd is.
- `companion.mode` is `roaming` of `flipped`.
- `needs` liggen tussen 0 en 1; hoger betekent meer onvervulde behoefte. `feeling.mood` en `feeling.energy` liggen tussen -1 en 1.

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

`long` bevat alleen actieve herinneringen (max 50), gesorteerd op strength, dan recente dag. `kind` is `episodic`, `social`, `creation` of `discovery`.

### GET `/api/v1/who`

```json
{
  "v": 1,
  "at": "...",
  "name": "Alder",
  "species": "Alchemie-Uil",
  "core": ["Je bent Alder, een kleine alchemie-uil die woont in Alder's Hollow, ..."],
  "sheet_locked": [{ "id": 1, "section": "core", "text": "..." }],
  "sheet_self_added": [{ "id": 9, "text": "...", "evidence_nights": 6, "last_confirmed_day": 8, "created_at": "..." }]
}
```

`sheet_locked` bevat alle gelockte regels uit `character-core.json` (secties `core`, `drives`, `quirks`, `fears`). `sheet_self_added` bevat alleen actieve, niet-gelockte regels.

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
    "small_model": "<model-ID uit Strata>",
    "big_model": "<model-ID uit Strata>",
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

## Realtime

### WebSocket `/ws/world`

Verbind met `ws://127.0.0.1:8787/ws/world` (lokaal) of `wss://<domein>/ws/world` (achter Caddy). Bij verbinden stuurt de server direct een `hello`-event met de huidige snapshot. Daarna volgen alle `hub`-events. Clientberichten:

- `{"type":"ping"}` → `{"type":"pong","at":"..."}`
- `{"type":"subscribe"}` → opnieuw een `hello`-event

Limieten: frames zijn maximaal 64 kB; een groter frame sluit de verbinding met code `1009`. Per serverproces zijn maximaal 500 gelijktijdige WebSocket-clients toegestaan; daarboven antwoordt de upgrade met `503 Service Unavailable` en `Retry-After: 5`.

Elk event heeft de vorm `{ "type": "...", "at": "<ISO>", "data": ... }`:

| Type | `data` |
|---|---|
| `hello` | `NowResponse`-snapshot |
| `state` | `NowResponse` (elke simulatetick / toestandswijziging) |
| `action_started`, `action_completed` | actie-uitvoering en locatie |
| `decision` | gekozen beslissing, bron, gedachte/gevoel |
| `speech` | korte uitspraak van Alder |
| `offering` | nieuw briefje |
| `sleep` | slaap/wakker-overgang |
| `artifact` | nieuw artefact (tekening, code, muziekpatch, dagboek, kompas) |
| `companion` | Tik-positie of flip/help |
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

```bash
BASE=http://127.0.0.1:8787
curl -fsS "$BASE/api/v1/health"
curl -fsS "$BASE/api/v1/now"
curl -fsS "$BASE/api/v1/feed?limit=5"
curl -fsS "$BASE/api/v1/mind"
curl -fsS "$BASE/api/v1/facts"
curl -fsS "$BASE/api/v1/who"
curl -fsS "$BASE/api/v1/artifacts?kind=drawing&limit=5"
curl -fsS "$BASE/api/v1/memories"
curl -fsS -N "$BASE/api/v1/stream"      # SSE; Ctrl+C om te stoppen
```

## Configuratie en beveiliging

- De frontend krijgt alleen dezelfde-origin API-URL (of `NEXT_PUBLIC_API_URL` bij een aparte API-host) en nooit een LLM-sleutel.
- `LLM_SMALL_*` en `LLM_BIG_*` staan uitsluitend in `.env` op de server; `.env` staat in `.gitignore`.
- De server bindt standaard op `127.0.0.1`; zet hem niet rechtstreeks open op internet. Gebruik Caddy voor TLS en routing.
- Zie [DEPLOYMENT.md](DEPLOYMENT.md) voor start/stop, backups en productie.
