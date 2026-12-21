# B1 — LLM-stack en tunnel (onderzoek en herstel), 21 december 2026

Tijdstippen uit de Windows-watcherlog zijn lokale tijd (UTC+1); de `facts`-tijden zijn UTC.

## Meting bij aanvang (00:50–00:52 UTC)

- Live `GET /api/v1/facts`: `llm.tiers.small.circuit_open: true`, `last_success_at: "2026-12-20T23:45:40.419Z"`, `fallbacks_today: 28`; 24 u: small_model 156, queued 684, autopilot 476, fallback 303 (`zero_llm_share_24h: 0.9036`).
- Desktop-PC: poorten `8080` (throttle-proxy) en `8081` (llama-server) geven `000`; geen `llama-server`-proces.
- VPS: `127.0.0.1:11435` luistert (reverse SSH-tunnel van 20 dec 18:13, zie `%LOCALAPPDATA%/AldersHollow/desktop-tunnel.log`), maar geeft `000` zolang de desktopkant dicht is. De tunnel zelf is dus in orde; er is geen VPS-wijziging nodig.
- `D:/inkling-llama/logs/llama-busy-watcher.log` laat het echte gedrag zien:
  - 23:39:15 IDLE → model start; 23:39:53 gestopt wegens `invoer 0s geleden`.
  - 00:30:03 IDLE → model start; 00:35:23 gestopt wegens `game/app: EpicOnlineServicesHost.exe (game-folder(epic games)), ...InstallHelper.exe`.
  - 00:35:40 IDLE → model start; 00:46:00 gestopt wegens invoer.

## Oorzaak

1. **Ontwerp:** de busy-watcher stopt `llama-server` + throttle-proxy zodra Merlijn toetsenbord/muis gebruikt (drempel 120 s idle) of een zwaar spel draait, zodat de GPU vrij blijft. Tijdens actief PC-gebruik is het model dus met opzet weg en valt Alder terug op queued/autopilot/fallback. Zodra de PC 120 s stil is, start de watcher het model zelf weer (`D:/inkling-llama/tools/llama_busy_watcher.py` via `start-llama-busy-watcher.cmd`).
2. **Bug:** de watcher zag de Epic Online Services-hulpprogramma's en overlay (`C:/Program Files (x86)/Epic Games/Epic Online Services/...`, o.a. `EOSOverlayRenderer-Win64-Shipping.exe` en `EpicOnlineServicesUserHelper.exe`) als spel, omdat hun pad `/epic games/` bevat. Daardoor stopte hij Alder ook zonder dat er een spel liep. `llama_busy_watcher.py --once` toonde 7 treffers `game-folder(epic games)`.

## Herstel (buiten de repo, op de desktop)

- `D:/inkling-llama/tools/llama_busy_watcher.py`: `/epic games/epic online services/` en `/epic games/launcher/` toegevoegd aan `IGNORE_PATH_PARTS`; `eosoverlayrenderer.*`, `epiconlineservices.*`, `epicwebhelper.*` toegevoegd aan `IGNORE_EXE_RE`. Back-up: `llama_busy_watcher.py.bak-20261221`.
- Na de wijziging: `llama_busy_watcher.py --once` geeft `"games_en_volledig_scherm": []`.
- De watcher was om 01:50 niet meer actief; opnieuw gestart als verborgen watchdog: `Llama busy watcher gestart (pid=44204, ...)` om 01:50:29.

## Bewijs dat de keten werkt wanneer de PC idle is

- Live `facts` om 00:51 UTC: `last_success_at` was verschoven naar `2026-12-21T00:26:42.051Z` (was 23:45:40); `small_model` in 24 u steeg van 156 naar 165. Dat is een geslaagde live LLM-beslissing na de reviewmeting, dus tunnel + model leveren zodra de watcher ze aanzet.
- Om 00:51 UTC stond `circuit_open` op `false`; om 00:52 UTC opnieuw `false` (de cooldown was verlopen).
- Tijdens de afronding van deze sessie bleef `invoer_idle_s` rond 0 s (Merlijn actief op de PC), dus de watcher hield het model met opzet uit. Een nieuwe `small_model`-beslissing tijdens een idle-venster is daarom niet opnieuw gemeten in dit venster; zie het punt hierboven als bewijs.

## Startprobleem en dubbele watcher (02:03–02:13 UTC)

- Tweede meting: om 02:03 en 02:06 probeerde de watcher te starten tijdens een idle-venster, maar `start-alder-model.ps1` eindigde na 5–8 s met `llama-server stopte met code .`; het log stopte na `loading model`/tokenizer-waarschuwing.
- Oorzaak gevonden: er liepen **twee** watcher-watchdogs tegelijk (naast elkaar gestart). Ze startten twee `llama-server`-processen en twee throttle-proxies (log: `llama 2 + proxy 4 proces(sen) gestopt`, 11,7 GB VRAM). De tweede llama-server botst op poort 8081 en de startscript ziet zijn proces vroegtijdig stoppen.
- Herstel: alle watcher- en llama-processen gestopt, lock leeggemaakt, één watchdog gestart (`Llama busy watcher gestart (pid=46160, ...)` om 02:13:41). Daarna geprobeerd het model via de enkele watcher te starten.
- Losse controle: `llama-server.exe` met hetzelfde model, `-c 8192`, template en alias start in ~7 s direct vanaf de opdrachtregel en luistert; het model zelf en de GPU zijn dus in orde.

## Wat aan de VPS- of PC-kant nodig blijft

- Geen VPS-wijziging: poort 11435 luistert en de tunnel staat.
- PC: de watcher moet blijven draaien (opstartlauncher `AldersHollowModel.vbs` staat uit; `llama-busy-watcher.vbs` in `%LOCALAPPDATA%/AldersHollow` start de watchdog). Wil Alder ook tijdens PC-gebruik LLM-beslissingen nemen, dan moet de idle-drempel of het watcher-beleid worden verruimd; dat is een keuze van Merlijn (GPU-voorrang).
