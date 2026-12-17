# Curiosity Engine & Maker Protocol

Alder valt minder snel terug in dezelfde patronen en kan in-character bij de Maker
(Merlijn) nieuwe tools, API's of gebouwen aanvragen.

## Bestanden

| Pad | Rol |
|---|---|
| `apps/server/config/character-core.json` | Nieuwe blokken `curiosity_engine` en `maker_protocol` (naast de bestaande eigenschappen). |
| `apps/server/config/maker-requests.json` | Centrale lijst met `meta` en `requests`; dit bestand beoordeelt de Maker. |
| `packages/shared/src/maker.ts` | Gedeelde types en Zod-schema's voor verzoeken en configblokken. |
| `apps/server/src/maker/CuriosityEngine.ts` | Verzadigingsmechanisme: herkent herhaalde media en patronen in de laatste 3 creaties/logs. |
| `apps/server/src/maker/MakerRequestStore.ts` | Indienen (cooldown + max open), uitlezen, beoordelen en acknowledgen van verzoeken. |
| `apps/server/src/maker/reactions.ts` | Droge Nederlandse reacties van Alder op een `granted`/`declined` antwoord. |
| `apps/web/src/components/MakerRequestsList.tsx` | Overzicht van Alder's verzoeken in het Offer-Altaar (Shrine-modal) en op `/admin`. |

## Curiosity Engine

- `curiosity_engine.anti_repetition.saturation_threshold` (3) is het venster: de laatste 3 creaties of creatieve logregels.
- Een **medium** is `tekening`, `code-brouwsel` of `klankpatch`.
- Een **patroon** is bijvoorbeeld `tekening:<motief>`, `code:sterren-chain`, `code:css-glow` of `klank:<root>-<scale>-<wave>-<bpm>`.
- Komt hetzelfde medium of patroon meer dan één keer voor in het venster, dan is de verzadiging bereikt (`saturated: true`). Alder krijgt dan `boredom_response` en de `latent_sparks` mee in de prompt en moet afwijken.
- `interest_evolution.discovery_rule` staat nieuwe interesses toe buiten `latent_sparks`.

## Maker Protocol

Verzoeken hebben de vorm:

```json
{
  "id": "req-001",
  "timestamp": "2026-12-17T23:14:00Z",
  "type": "building | tool | api_ingredient",
  "title": "De Glazen Kas",
  "channel": "offer_altaar | telefooncel",
  "reason_boredom": "wat voelt nu te beperkt?",
  "first_experiment": "wat ga je er als allereerste mee doen?",
  "world_fit": "waar in town-layout.json past dit?",
  "status": "pending | granted | declined",
  "maker_note": "",
  "acknowledged_by_alder": false
}
```

### Status-flow

1. `pending`: Alder dient een verzoek in via `MakerRequestStore.submitRequest(draft, cycle)`.
   De opslag weigert een verzoek bij meer dan `max_open_requests` (2) openstaande `pending`
   verzoeken of zolang `cooldown_cycles` (5) sinds de laatste indiening nog niet verstreken is.
   De teller `meta.last_request_cycle` wordt bijgewerkt. Bij het eerste verzoek (teller 0) geldt nog geen cooldown.
2. `granted` / `declined`: de Maker beoordeelt het verzoek in `maker-requests.json`
   (status en `maker_note` aanpassen, of `MakerRequestStore.reviewRequest` gebruiken).
3. Aan het begin van de volgende besliscyclus leest Alder onbeantwoorde antwoorden
   (`acknowledged_by_alder: false`), formuleert een droge reactie, zet de vlag op `true`
   en gebruikt zijn `first_experiment` in de eerstvolgende keuze.

### API

- `GET /api/v1/maker/requests` geeft `{ v, at, meta, requests, pending_count, unacknowledged_count, can_submit, cooldown_remaining_cycles, open_slots }` (read-only, `Cache-Control: no-store`).
- Er is geen publieke schrijf-route voor beoordelen: alleen de Maker beoordeelt het bestand op de server.

### Prompt

De systeemprompt bevat het blok **Reflectie voor actie (Anti-Herhaling)** uit de specificatie:
eerst openstaande Maker-antwoorden verwerken, laatste 3 creaties controleren, bij herhaling
afwijken via een nieuw concept uit `latent_sparks` of via een concreet Maker-verzoek als
`max_open_requests` en `cooldown_cycles` dat toestaan. Het model levert een optioneel
`maker_request`-object in zijn JSON-beslissing; de worker valideert en schrijft het weg.
