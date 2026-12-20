# LLM-herstel tijdens de nachtronde (20 december 2026, UTC)

## Wat er mis was

- Vanaf 2026-12-19 20:00 UTC (en al met tussenpozen vanaf 15:00 UTC) was elke LLM-call van de live server een `network_error` na ongeveer 2,06 s. De laatste geslaagde call was 2026-12-19 17:04 UTC (`accepted`, `inkling-2-mini-sq-10`). Daardoor koos het brein sinds die tijd niets meer; alle acties kwamen van de autopiloot/fallback.
- Oorzaak: het model draait op de desktop-GPU achter de reverse tunnel (VPS `127.0.0.1:11435` → desktop `127.0.0.1:8080`). De `llama_busy_watcher` stopt het model zodra ComfyUI op poort 8188 luistert (`comfy_active()`), ook als ComfyUI weinig VRAM gebruikt. De TRELLIS-sessie startte ComfyUI om 02:54 UTC en hield die de hele nacht open; de watcher logde om 02:55:00 UTC: `llama-server gestopt (ComfyUI actief (TRELLIS); Alder wijkt)`. Desktoppoorten 8080/8081 waren daarna dicht; de VPS-tunnel gaf `Connection reset by peer`.
- Meting van het ComfyUI-VRAM tijdens een lopende TRELLIS-opdracht (04:06–04:10 UTC): vrij 14.380–19.697 MB van 20.464 MB, dus ComfyUI gebruikte op zijn piek ongeveer 6 GB. Het Alder-model gebruikt ongeveer 9 GB VRAM. Samen past dat ruim binnen 20,4 GB.

## Wat is aangepast

- `D:/inkling-llama/tools/llama_busy_watcher.py` (Alder-modelinfrastructuur, niet `D:/trellis2`):
  - Nieuwe functies `comfy_vram_free_mb()` en `comfy_pressure()`: ComfyUI laat Alder alleen wijken als er na het laden van het model minder dan 3.500 MB VRAM vrij zou zijn (`LLAMA_GUARD_COMFY_HEADROOM_MB`, standaard 3500; `LLAMA_GUARD_COMFY_COEXIST=0` zet het oude gedrag terug; `LLAMA_GUARD_LLAMA_VRAM_MB`, standaard 9000).
  - `/system_stats` wordt zonder proxy-env gelezen met 5 s time-out; bij een gemiste meting geldt de laatste waarde tot 20 s oud; anders wijkt Alder conservatief.
  - Backup van het oude bestand: `llama_busy_watcher.py.bak-20261220`.
- Oude dubbele watcher-processen en watchdogs gestopt; één nieuwe verborgen watchdogloop gestart. Lockbestand is leeggemaakt.
- Om 04:15:52 UTC: `llama-server klaar: proxy poort 8080 + llama poort 8081 luisteren, health ok, prioriteit BelowNormal, model inkling-2-mini-sq-10; kaart bezet 16707 MB van ~20464 MB`.
- Om 04:15–04:16 UTC gaven desktop 8080/8081 en VPS 11435 HTTP 200.

## Effect

- `llm_calls` 2604/2605 (04:21:24 UTC): `invalid_output` en `repair_failed` — het model antwoordde weer, maar de eerste twee antwoorden waren ongeldig.
- `llm_calls` 2606/2607 (04:26:44 UTC): `lookup_requested` + `accepted` (14,6 s, 2.897 prompttokens, 217 completiontokens).
- `llm_calls` 2608/2609 (04:27:35 UTC): `lookup_requested` + `accepted` (8,5 s, 2.912 prompttokens, 209 completiontokens).
- `action_log` 4499 (04:27:35 UTC) en 4500 (04:27:59 UTC): bron `small_model`, `walk_to sound_corner` ("rest and company need") en `walk_to pond` ("curiosity, quiet water watch"). Het brein kiest dus weer zelf.
- `llm_calls` 2610/2611 (04:30:30 UTC) en 2612/2613 (04:31:47 UTC): `lookup_requested` + `accepted`.
- `action_log` 4503 (04:30:30 UTC): bron `small_model`, `study_interest` bij `vending_contraption` met reden "I chose to look closer at weaving." — eerste live bewijs dat Alder zelf een onderwerp uit de nieuwe bibliotheek koos; `interest_library.reads` ging van 0 naar 1.
