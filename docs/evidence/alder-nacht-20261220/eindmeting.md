# Eindmeting Alder — nachtronde 20 december 2026 (tussenstand 05:02 UTC)

Live: `https://alder.tovie.it.com`. Alle tijden UTC. Vergelijk met `nulmeting.md` (24 uur tot 20 december 02:03 UTC). Dit is een tussenstand; de harde stop is 10:00 CET (09:00 UTC) en de meting loopt daarna door.

## 1. Brein weer online (oorzaak en herstel)

Zie `llm-herstel.md`. Kort: de LLM-endpoint was vanaf 19 december 20:00 UTC onbereikbaar (`network_error` na ~2 s) omdat de busy-watcher het model stopte zodra ComfyUI (TRELLIS) luisterde. Om 04:15:52 UTC is de watcher aangepast naar VRAM-bewuste coexistentie en startte het model weer (proxy 8080, llama 8081, VPS-tunnel 11435 HTTP 200). Eerste geldige beslissingen weer om 04:26:44 UTC.

## 2. Wie kiest de acties

| Venster | small_model | queued | autopilot | fallback | totaal |
|---|---|---|---|---|---|
| 24 uur tot 02:03 UTC (nulmeting) | 288 (15,3%) | 663 (35,3%) | 596 (31,8%) | 330 (17,6%) | 1.877 |
| 04:01–05:02 UTC (na ontwaken) | 26 (29,9%) | 36 (41,4%) | 19 (21,8%) | 6 (6,9%) | 87 |
| 04:26–05:02 UTC (na LLM-herstel) | 26 (48,1%) | 18 (33,3%) | 8 (14,8%) | 2 (3,7%) | 54 |

- Na herstel komen 26 van de 54 acties direct uit een eigen keuze van het brein; de rest is het eigen meerstappenplan (`queued`) en de autopiloot als rust- of vangnetactie.
- Actietypen na herstel: `walk_to` small_model 20, `walk_to` queued 14, `idle_micro` autopilot 8, `study_interest` small_model 5, `rest_at_roost` small_model 1, en vier losse fallback/queued-acties.
- LLM-calls na herstel (id ≥ 2606): accepted 19, lookup_requested 23, invalid_output 4, repair_failed 2, no_valid_moves 2, timeout 1. Gemiddelde latency 7,4–9,6 s (throttle 50% deelt de GPU met TRELLIS).

## 3. Bibliotheek en interesses (live bewijs)

Acht nieuwe Engelse onderwerpen zijn geopload via `lookup i:<id>` en hebben `reads = 1`:

| Onderwerp | Bibliotheek-id | Eerste read | Interesse-momentum |
|---|---|---|---|
| weaving | weaving_looms | 04:30:40 | 0,60 (interest) |
| glassblowing | glassblowing | 04:35:51 | 0,60 (interest) |
| magnetism | magnetism_compasses | 04:39:50 | 0,60 (interest) |
| levers and pulleys | levers_pulleys | 04:41:04 | 0,40 (interest) |
| salt crystals | salt_crystals | 04:53:21 | 0,40 (interest) |
| yeast and bread | yeast_bread | 04:54:43 | 0,40 (interest) |
| air pressure and wind | air_pressure_wind | 04:54:50 | 0,60 (interest) |
| fingerprints | fingerprints | 04:55:26 | 0,60 (interest) |

Vijf keer koos Alder het onderwerp zelf met een `study_interest`-actie, bron `small_model`:

| Actie-id | Tijd | Plek | Reden | Payload |
|---|---|---|---|---|
| 4503 | 04:30:30 | vending_contraption | I chose to look closer at weaving. | `{"kind":"interest_choice","interest_id":"weaving_looms","topic":"weaving","source":"library"}` |
| 4510 | 04:35:36 | smithy | I chose to look closer at glassblowing. | `{"kind":"interest_choice","interest_id":"glassblowing","topic":"glassblowing","source":"library"}` |
| 4514 | 04:39:39 | roost | I chose to look closer at magnetism. | `{"kind":"interest_choice","interest_id":"magnetism_compasses","topic":"magnetism","source":"library"}` |
| 4537 | 04:54:38 | the_edge | I chose to look closer at air pressure and wind. | `{"kind":"interest_choice","interest_id":"air_pressure_wind","topic":"air pressure and wind","source":"library"}` |
| 4539 | 04:55:13 | terminal_cafe | I chose to look closer at fingerprints. | `{"kind":"interest_choice","interest_id":"fingerprints","topic":"fingerprints","source":"library"}` |

- `interests`: interest 61 (was 32), faded 30 (was 39), hobby 6, mastery 4. Tien eerder uitgedoofde onderwerpen (waaronder small drawings, live-coded music, bookbinding, tea and infusions) kregen weer momentum met bron `library`.
- Voorbeeld `weaving`: `reads=1`, `last_read_at=2026-12-20T04:30:40.947Z`, `facts_json` bevat de 7 feiten (eerste: "Weaving crosses two sets of threads to make cloth.").

## 4. Tekenen en muziek

- Nog geen live bewijs dat Alder zelf een tekening met de nieuwe stempels/penselen of een muziekstuk met de nieuwe parameters/duet koos. Wel koos hij om 04:59:22 UTC `walk_to sound_corner` met reden "a tune needs a room, not a grove".
- Artefact 300 (`Schets: de vijver met riet`, 04:14:32 UTC) is gemaakt tijdens de LLM-storing door een terugvalactie, niet door een eigen breinbeslissing; de titel is Nederlands en het is het bestaande tekenformaat.
- Dit is open voor de volgende golf: blijven meten bij muziek- en tekenplekken en zo nodig een kleine promptcorrectie doen.

## 5. Status lokaal en live

- Lokaal groen: shared 47/47, web 181/181, server 406/406 in 60 bestanden, typecheck 0, build 0; na golf 2a opnieuw server `tsc` 0 en `decision.test.ts` 19/19.
- Live: deploy golf 1 (03:00 UTC) en golf 2a (03:09–03:13 UTC) met backups; health `ok:true, ready:true, world_day:10`; livecheck 44/44 (`livecheck-golf2.txt`).
- Live trace: `trace.jsonl`, 182 regels tot 05:02 UTC.
