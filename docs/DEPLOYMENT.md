# Alder's Hollow — deployment en 24/7-beheer

Deze gids beschrijft hoe je Alder's Hollow lokaal op Windows, op een Raspberry Pi/Linux-server met systemd, met Docker Compose of achter de bestaande VPS/Caddy draait. Geheimen horen alleen in een lokale `.env` of in `/etc/alders-hollow/alders-hollow.env` op de server — nooit in git, docs of de frontend.

## 0. Stand van de AI-node (Pi)

In productie draait Alder's model op de **desktop-GPU** (RX 7900 XT, 20 GB) als **Inkling-2-Mini GGUF IQ2_XXS** via **llama.cpp** (mainline build b13369, ROCm/HIP) op `http://127.0.0.1:8080`, alias `inkling-2-mini-sq-10`. De VPS bereikt het model via een reverse SSH-tunnel op `http://127.0.0.1:11435/v1`; `.env` gebruikt `LLM_SMALL_MODEL=inkling-2-mini-sq-10`, `LLM_SMALL_TIMEOUT_MS=60000`, `LLM_MAX_TOKENS=350`, `LLM_REASONING_EFFORT=none` en laat `LLM_BIG_*`/`LLM_CREATIVE_*` leeg (die erven hetzelfde model). De tunnel-watchdog (`scripts\desktop-tunnel.ps1`, autostart via `scripts\install-desktop-tunnel-autostart.ps1`) houdt de verbinding open; het model start bij aanmelding automatisch via `AldersHollowModel.vbs` (`scripts\start-alder-model.ps1 -InstallAutostart`). Zie [MODEL-KEUZE.md](MODEL-KEUZE.md) voor het VRAM-budget naast TRELLIS.2 en de afwegingen. De Pi (`http://aipi:11434/v1`) is offline en alleen nog een oude code-fallback; zonder bereikbaar model werkt de app verder met de deterministische autopilot en toont `/facts` de fallbackteller en circuit breaker.

Zodra de Pi weer aan en bereikbaar is:

```bash
python scripts/pi-discovery.py                 # onderzoek SSH, Ollama, modellen en latency (schrijft rapport)
ssh aipi 'curl -fsS http://127.0.0.1:11434/api/tags'   # handmatige controle
# zet het gevonden model in .env: LLM_SMALL_MODEL=... (en eventueel LLM_BIG_MODEL=...)
pnpm pi:health                                 # echte healthcheck + latency, exit 1 bij falen
```

- `scripts/pi-discovery.py` gebruikt geen wachtwoorden uit de repo; SSH-toegang gebeurt via je eigen sleutel of lokaal invoeren.
- `LLM_ENABLED=false` forceert altijd fallback (handig voor tests).
- De DecisionWorker heeft een single-concurrency wachtrij: Shrine-briefjes en Tik-flips gaan vóór routinebeslissingen. Bij timeout of ongeldige JSON antwoordt de engine met de autopilot.

## 1. Lokaal op Windows

Vereisten: Node 22+, pnpm 10 (`npm install -g pnpm@10`), Git.

```powershell
cd C:\Users\TovieIT\Projects\alders-hollow
pnpm install
Copy-Item .env.example .env      # alleen lokaal; pas LLM- en eventueel poortinstellingen aan
pnpm -r build
powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\status-local.ps1
```

- Web: <http://127.0.0.1:3000> · API: <http://127.0.0.1:8787> · Health: <http://127.0.0.1:8787/api/v1/health>.
- Stoppen: `powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1` (web eerst, daarna server; `-WebOnly` of `-ServerOnly` kan ook).
- `start-local.ps1` bouwt automatisch als `dist/` of `.next/BUILD_ID` ontbreken; met `-SkipBuild` sla je dat over. `-ServerPort` en `-WebPort` zijn voor geïsoleerde tests; de Next.js-API-proxy is op build-tijd op `http://127.0.0.1:8787` gericht en de lokale WebSocket-URL op poort 8787. Gebruik voor normaal gebruik de standaardpoorten 8787 en 3000.
- Logs en PID-bestanden staan in `logs\` (`server.out.log`, `server.err.log`, `web.out.log`, `web.err.log`, `server.pid`, `web.pid`).
- De scripts controleren bij het stoppen of de command line van het PID nog bij Alder's Hollow hoort, zodat een hergebruikt PID niet per ongeluk een ander proces stopt.

Voor ontwikkeling:

```powershell
pnpm --filter @alders-hollow/server dev
pnpm --filter @alders-hollow/web dev
```

Let op: de webapp proxyt `/api/v1/*` via Next.js naar `http://127.0.0.1:8787` (`API_PROXY_TARGET`). De WebSocket gaat lokaal naar poort 8787 en achter Caddy via dezelfde origin.

### 24/7 op de Windows-pc

De PowerShell-scripts starten achtergrondprocessen maar herstarten na een crash niet automatisch. Voor onbeheerde 24/7-start op Windows gebruik je Taakplanner (taak bij aanmelden/opstarten: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\Users\TovieIT\Projects\alders-hollow\scripts\start-local.ps1`) of Docker Desktop met Docker Compose. Voor een echte always-on-server heeft de Pi of de VPS met systemd de voorkeur.

## 2. Raspberry Pi of Linux-server met systemd

Vereisten op de Pi/Linux:

- Node.js 22+ (bijvoorbeeld via NodeSource of nvm; het pad naar `node` moet vindbaar zijn tijdens `install.sh`).
- pnpm 10 (`sudo npm install -g pnpm@10`).
- `python3`, `make`, `g++` als `better-sqlite3` niet als prebuilt voor de architectuur beschikbaar is (`sudo apt install -y python3 make g++`).
- Een gebruiker waaronder de app draait (bijvoorbeeld `tovieit`, of `pi`). Deze gebruiker moet schrijfrechten hebben op de app-map.
- Optioneel: Ollama op dezelfde Pi (`http://127.0.0.1:11434/v1` als `LLM_SMALL_BASE_URL` op de Pi) of op een andere LAN-machine (`http://aipi:11434/v1`).

### Stappen

```bash
# 1. Repo op de Pi zetten (bijv. /opt/alders-hollow of ~/alders-hollow)
sudo mkdir -p /opt/alders-hollow
sudo chown "$USER":"$USER" /opt/alders-hollow
rsync -az --delete --exclude node_modules --exclude .next --exclude dist --exclude .env \
  --exclude data --exclude backups --exclude logs --exclude .git \
  ./ "$USER@aipi:/opt/alders-hollow/"
ssh aipi
cd /opt/alders-hollow

# 2. Installeren als systemd-services (installeert, bouwt en start)
sudo ./systemd/install.sh --app-dir /opt/alders-hollow --user "$USER"

# 3. Productie-env aanpassen en herstarten (nooit committen)
sudo nano /etc/alders-hollow/alders-hollow.env
#   HOST=127.0.0.1
#   PORT=8787
#   WEB_ORIGIN=https://alder.tovie.it.com     (jouw publieke domein)
#   LLM_SMALL_BASE_URL=http://127.0.0.1:11434/v1  (Ollama op de Pi zelf) of http://aipi:11434/v1
#   LLM_SMALL_MODEL=<model dat lokaal in Ollama staat>
#   LLM_BIG_MODEL=<zwaarder model of leeg>
sudo systemctl restart alders-hollow-server alders-hollow-web
```

`systemd/install.sh` doet het volgende:

1. Controleert root, gebruiker, Node ≥ 22, pnpm, repo en systeem met `systemctl`.
2. Draait `pnpm install --frozen-lockfile` en `pnpm -r build` als de opgegeven gebruiker (tenzij `--no-build`).
3. Maakt `data/`, `backups/` en `logs/` schrijfbaar voor die gebruiker.
4. Maakt `/etc/alders-hollow/alders-hollow.env` (0640, root) aan als die nog niet bestaat: vanuit een lokaal `.env` in de app-map als dat er is, anders vanuit `.env.example`. Dit is het enige env-bestand dat de systemd-services lezen. Pas het aan met productie-instellingen en herstart daarna de services; een los `.env` in de app-map wordt dan niet gebruikt. Systemd leest dit bestand als root voordat het naar de gebruikersrechten wisselt.
5. Vult de sjablonen in `systemd/` in (`__APP_DIR__`, `__RUN_USER__`, `__NODE_BIN__`) en plaatst ze in `/etc/systemd/system/`:
   - `alders-hollow-server.service` — Fastify + simulatie + brein op `127.0.0.1:8787`, `Restart=always`.
   - `alders-hollow-web.service` — Next.js op `127.0.0.1:3000`, `Restart=always`.
   - `alders-hollow-backup.service` + `alders-hollow-backup.timer` — dagelijks om 04:15 (met jitter), `Persistent=true`.
6. Draait `systemctl daemon-reload` en `systemctl enable --now` voor server, web en de backuptimer.

### Beheren

```bash
systemctl status alders-hollow-server alders-hollow-web alders-hollow-backup.timer
journalctl -u alders-hollow-server -f
journalctl -u alders-hollow-web -f
sudo systemctl restart alders-hollow-server alders-hollow-web
sudo systemctl stop alders-hollow-web alders-hollow-server
sudo systemctl start alders-hollow-web alders-hollow-server

# Handmatige backup en timer controleren
sudo systemctl start alders-hollow-backup.service
journalctl -u alders-hollow-backup.service -n 30
ls -lh /opt/alders-hollow/backups
systemctl list-timers | grep alders
```

Updates:

```bash
cd /opt/alders-hollow
git pull --ff-only        # of rsync vanaf de ontwikkel-pc
sudo ./systemd/install.sh --app-dir /opt/alders-hollow --user "$USER"
# (het script bouwt opnieuw en start/ververst de services; eventueel daarna expliciet:)
sudo systemctl restart alders-hollow-server alders-hollow-web
```

### Caddy op dezelfde machine

Kopieer het siteblok uit `deploy/Caddyfile.example` naar je Caddyfile, vervang het domein en herlaad Caddy:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://alder.tovie.it.com/api/v1/health
```

Caddy routeert `/api/*` en `/ws/*` naar `127.0.0.1:8787` en de rest naar `127.0.0.1:3000`. Zet in `.env` `WEB_ORIGIN=https://<domein>` en `HOST=127.0.0.1`. Open poorten 8787 en 3000 niet in de firewall; alleen 80/443 horen publiek open te staan.

De body-limiet staat per `handle`: 64 KB voor `/api/*` en de webapp, en 64 MB voor `handle /api/v1/trellis/*`. De TRELLIS item-forge worker post het GLB en de preview als base64 (samen vaak 0,5–2 MB) naar `POST /api/v1/trellis/jobs/:id/complete`. Zet geen site-brede `request_body max_size 64KB`: die draait in Caddy vóór de `handle`-blokken en geeft dan een 502 of verbroken verbinding bij de upload.

## 3. Docker Compose

Werkt op elke machine met Docker Engine/Desktop en Compose v2 (ook op een 64-bit Pi met Docker).

```bash
cp .env.example .env      # pas LLM-instellingen aan
docker compose up -d --build
docker compose ps
docker compose logs -f server web
curl -fsS http://127.0.0.1:8787/api/v1/health
```

- De `server`-service bouwt `apps/server` en `apps/web` in een multi-stage `Dockerfile`, draait als niet-root gebruiker `node` en publiceert alleen `127.0.0.1:8787:8787`.
- De `web`-service draait Next.js op `127.0.0.1:3000:3000` en proxyt `/api/v1/*` naar `http://server:8787`.
- Volume `hollow-data` bevat de SQLite-database (`/app/data`); volume `hollow-backups` bevat backups (`/app/backups`). De server-container heeft `restart: unless-stopped` en een healthcheck op `/api/v1/health`.
- Backup maken in de draaiende container:
  ```bash
  docker compose exec server node scripts/backup-sqlite.mjs
  docker compose cp server:/app/backups ./backups-docker
  ```
- Backup terugzetten (eerst de server stoppen):
  ```bash
  docker compose stop server
  docker compose run --rm --no-deps server node scripts/restore-sqlite.mjs /app/backups/<bestand>.db --yes
  docker compose start server
  ```
- Stoppen: `docker compose down` (volumes blijven bestaan). Verwijderen inclusief data: `docker compose down -v` (let op: data weg).
- Publieke toegang: zet Caddy op de host met `deploy/Caddyfile.example` (upstreams `127.0.0.1:8787` en `127.0.0.1:3000`), of voeg Caddy aan hetzelfde Compose-netwerk toe en gebruik upstreams `server:8787` en `web:3000`.
- Op Windows is `http://localhost:3000` lokaal bruikbaar; de WebSocket-hook kiest daar poort 8787. Voor toegang vanaf andere toestellen gebruik je altijd Caddy/HTTPS, niet de losse poorten.

## 4. Bestaande VPS/Caddy

### Actuele livegang (17 december 2026)

Alder's Hollow draait 24/7 op de VPS `tovie.it.com` (host `tovieserver`, gebruiker `tovieit`) op **<https://alder.tovie.it.com>**.

| Onderdeel | Locatie / instelling |
|---|---|
| App-map | `/home/tovieit/sites/alders-hollow` (bron + build; geen `.env` uit git) |
| `.env` | `/home/tovieit/sites/alders-hollow/.env` (mode `600`) |
| Server | `127.0.0.1:8787` (Fastify + simulatie + brein) |
| Web | `127.0.0.1:3030` (Next.js; poort 3000 is op deze VPS door een andere site bezet) |
| Database | `/home/tovieit/sites/alders-hollow/data/alders-hollow.db` (SQLite WAL) |
| Backups | `/home/tovieit/sites/alders-hollow/backups`; timer dagelijks 04:15 (`RandomizedDelaySec=15m`) |
| Services | user-systemd in `/home/tovieit/.config/systemd/user/`: `alders-hollow-server`, `alders-hollow-web`, `alders-hollow-backup.timer`; `Linger=yes`, dus ze starten ook na herstart zonder login |
| Caddy | actieve config `/home/tovieit/apps/caddy/Caddyfile` (niet `/etc/caddy/Caddyfile`); reload via admin-API op `127.0.0.1:2019` |
| LLM | Desktop-GPU via reverse SSH-tunnel: VPS `http://127.0.0.1:11435/v1` → desktop `127.0.0.1:8080`; model `inkling-2-mini-sq-10` (Inkling-2-Mini GGUF IQ2_XXS via llama.cpp build b13369, ROCm), `LLM_MAX_TOKENS=350`, `LLM_REASONING_EFFORT=none`, timeout 60 s; live bron `small_model` in `/facts` en `/feed` |

### Domeinwissel naar `alder.tovie.it.com` (afgerond 17 december 2026)

Op 17 december 2026 is de livegang verhuisd van de tijdelijke nip.io-naam naar `alder.tovie.it.com`:

- **DNS:** `alder.tovie.it.com` heeft een A-record naar `185.228.82.238` (gecontroleerd via 1.1.1.1).
- **Caddy:** `/home/tovieit/apps/caddy/Caddyfile` heeft een siteblok voor `alder.tovie.it.com` met dezelfde instellingen als het oude blok: `import ai_policy`, `import tovieit_security_headers`, `/api/v1/stream` buiten `encode`, `flush_interval -1` op `/api/*` naar `127.0.0.1:8787`, `/ws/*` naar `127.0.0.1:8787` en de rest naar `127.0.0.1:3030`. Back-up: `Caddyfile.bak-alders-domain-*`.
- **Oude namen:** het nip.io-blok is vervangen door een redirect (`301`) naar `https://alder.tovie.it.com{uri}`. `alder.socialrejects.xyz` is vervallen en heeft geen Caddy-blok.
- **TLS:** Caddy is gevalideerd en herladen; Let's Encrypt heeft een certificaat uitgegeven voor `alder.tovie.it.com` (geldig tot 17 maart 2027).
- **Env en services:** in `/home/tovieit/sites/alders-hollow/.env` staat `WEB_ORIGIN=https://alder.tovie.it.com` (back-up `.env.bak-domain-*`); `alders-hollow-server` en `alders-hollow-web` zijn herstart.
- **Live gecontroleerd:** `https://alder.tovie.it.com/` geeft 200, `/api/v1/health` geeft `ok:true`, `/api/v1/stream` geeft direct `hello` en `state` (ook met `--compressed`), CORS staat alleen `https://alder.tovie.it.com` toe en WebSocket `/ws/world` geeft `hello` voor die Origin en `403` voor een vreemde Origin.

Voor een nieuwe host of omgeving: neem het siteblok uit `deploy/Caddyfile.example` over (domein `alder.tovie.it.com`) en zet `WEB_ORIGIN=https://alder.tovie.it.com` in `.env`.

### Desktop-GPU (Inkling-2-Mini via llama.cpp + tunnel)

De desktop (Windows 11, RX 7900 XT) draait het model op `127.0.0.1:8080` met **llama.cpp** (mainline build b13369, ROCm/HIP): `D:\inkling-llama\engine\llama-b13369\llama-server.exe` met het GGUF `D:\inkling-llama\models\Inkling-2-Mini-UD-IQ2_XXS.gguf` (8,49 GB), alias `inkling-2-mini-sq-10`, context 8192, 1 slot, 8 threads. De chat-template `D:\inkling-llama\templates\inkling-json.jinja` opent het antwoordblok direct (0 denktokens) en vraagt om korte velden; 26 `--logit-bias`-vlaggen blokkeren de denk-token (200008) en 25 newline-tokens. Starten/stoppen: `scripts\start-alder-model.ps1` (en `-Stop`); autostart `AldersHollowModel.vbs` in de Startup-map (`-InstallAutostart`). De VPS bereikt het via de reverse SSH-tunnel: `ssh -N -T -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -R 127.0.0.1:11435:127.0.0.1:8080 tovie.it.com` (watchdog `scripts\desktop-tunnel.ps1`, autostart `AldersHollowTunnel.vbs`). Op de VPS staat `.env` met `LLM_SMALL_BASE_URL=http://127.0.0.1:11435/v1`, `LLM_SMALL_MODEL=inkling-2-mini-sq-10`, `LLM_SMALL_TIMEOUT_MS=60000`, `LLM_REASONING_EFFORT=none`, `LLM_MAX_TOKENS=350`, `LLM_TEMPERATURE=0.8`, `LLM_JSON_MODE=true`; back-up `.env.bak-20261218-llamacpp`. Test: `ssh tovie.it.com 'curl -sS http://127.0.0.1:11435/health'` en `/api/v1/facts` (`endpoint_host: 127.0.0.1:11435`, `small_model: inkling-2-mini-sq-10`). Zonder model of tunnel valt de server terug op de deterministische autopilot.

TRELLIS.2 draait tegelijk op dezelfde kaart via ComfyUI op `127.0.0.1:8188`; de item-forge worker (`scripts\trellis\start-item-forge-worker.cmd`, een watchdog-lus die `D:\trellis2\venv\Scripts\python.exe scripts\trellis\item-forge-worker.py --poll 5 --pause-file D:\trellis2\logs\comfyui-pause.flag --status-file D:\trellis2\logs\item-forge-status.json --lock-file D:\trellis2\logs\item-forge-worker.lock` draait) start bij aanmelding via `AldersHollowItemForge.vbs` in de Startup-map en logt naar `%LOCALAPPDATA%\AldersHollow\item-forge-worker.log`. ComfyUI heeft geen eigen autostart: de WacOS-telemetriedienst (`%LOCALAPPDATA%\Programs\WacOS\bin\wacos-telemetrie.py`) draait `D:\trellis2\tools\game_watcher.py` in-process en start ComfyUI alleen als Merlijn afwezig is (geen game, idle ≥ 120 s) via `trellis.py server`; de losse taak `AldersHollow-TrellisPresenceWatcher` staat uit. De watcher stopt ComfyUI bij een game en laat llama-server staan. `scripts\trellis\trellis-health.py --guard` (taak `AldersHollow-TrellisHealth`, elke 15 min, launcher `scripts\trellis\trellis-health-guard.vbs`) controleert worker, watcher, ComfyUI, pauze-vlag, queue en de HTTP-status van de laatst geleverde GLB/preview, en herstart de worker of WacOS-telemetrie als die weg zijn; status in `%LOCALAPPDATA%\AldersHollow\trellis-health.json`. Gemeten VRAM tijdens de eerste TRELLIS-job: adapter 15,55–16,07 GB tijdens het SDXL-laden, 17,36 GB tijdens de SDXL-generatie en 19,32–19,46 GB tijdens de TRELLIS-3D-fase (llama-server 8,79 GB, ComfyUI 5,28–9,52 GB) → ±1,0 GB vrij; Alder antwoordde tijdens de 3D-fase in 5,2 s en de 3D-job was bij afronden nog bezig. Houd TRELLIS.2 op 512/1024 en stop Alder desnoods tijdelijk met `scripts\start-alder-model.ps1 -Stop`. Details, varianten en testcijfers: [MODEL-KEUZE.md](MODEL-KEUZE.md).

Beheren op de VPS (zonder root):

```bash
ssh tovie.it.com
export XDG_RUNTIME_DIR=/run/user/$(id -u)
export DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus
systemctl --user status alders-hollow-server alders-hollow-web alders-hollow-backup.timer
systemctl --user restart alders-hollow-server alders-hollow-web
systemctl --user stop alders-hollow-server alders-hollow-web
systemctl --user start alders-hollow-server alders-hollow-web
systemctl --user start alders-hollow-backup.service      # handmatige backup
journalctl --user -u alders-hollow-server -f
tail -f /home/tovieit/sites/alders-hollow/logs/server.log
caddy validate --config /home/tovieit/apps/caddy/Caddyfile --adapter caddyfile
caddy reload --config /home/tovieit/apps/caddy/Caddyfile --adapter caddyfile --address 127.0.0.1:2019
```

Lokale checks tegen de publieke URL:

```bash
curl -fsS https://alder.tovie.it.com/api/v1/health
curl -fsS https://alder.tovie.it.com/api/v1/now
# WebSocket: wss://alder.tovie.it.com/ws/world (Caddy proxyt /ws/* naar 8787)
```

Let op: de Caddyfile is eigendom van `tovieit` en de Caddy-service draait met een drop-in als `tovieit`. Bewerk altijd `/home/tovieit/apps/caddy/Caddyfile`; `/etc/caddy/Caddyfile` is op deze host niet actief. Er zijn back-ups van de Caddyfile gemaakt vóór de wijzigingen (`Caddyfile.bak-alders-*`). Het siteblok gebruikt `flush_interval -1` op `/api/*` en sluit `/api/v1/stream` uit van `encode`; daardoor blijven SSE-events ook bij gzip/zstd direct stromen.

### Alternatieve deployroute (`scripts/deploy-vps.sh`)

`scripts/deploy-vps.sh` is bedoeld voor een host met vrije poort 3000 en system-systemd (het roept `systemd/install.sh` met `sudo` aan). Die route is voorbereid en lokaal alleen syntax-gecontroleerd; voor de huidige VPS is hij **niet** gebruikt, omdat poort 3000 bezet is, pnpm niet globaal is geïnstalleerd en de livegang zonder root is uitgevoerd via user-systemd. Gebruik hem alleen op een nieuwe host of als alternatief:

`scripts/deploy-vps.sh` is een **dry-run** tenzij je `--apply` meegeeft:

```bash
# 1. Eenmalig op de VPS: map voor de app aanmaken (eigen gebruiker, bijv. tovieit)
ssh tovie.it.com 'sudo mkdir -p /opt/alders-hollow && sudo chown tovieit:tovieit /opt/alders-hollow'

# 2. Lokaal: bekijk eerst wat er zou gebeuren (schrijft niets)
DEPLOY_HOST=tovie.it.com DEPLOY_DIR=/opt/alders-hollow SERVICE_USER=tovieit ./scripts/deploy-vps.sh

# 3. Als de dry-run klopt: echt deployen (rsync + systemd/install.sh op de VPS)
DEPLOY_HOST=tovie.it.com DEPLOY_DIR=/opt/alders-hollow SERVICE_USER=tovieit ./scripts/deploy-vps.sh --apply
```

Het script doet **geen** Caddy- of DNS-wijzigingen. Daarna handmatig op de VPS:

1. Zet in `/etc/alders-hollow/alders-hollow.env` (het enige env-bestand van de systemd-services; `deploy-vps.sh` laat `systemd/install.sh` dit aanmaken):
   `HOST=127.0.0.1`, `PORT=8787`, `WEB_ORIGIN=https://alder.tovie.it.com` en de juiste `LLM_*`-waarden, en herstart daarna met `sudo systemctl restart alders-hollow-server alders-hollow-web`.
   Let op: als het LLM op de Pi draait en de VPS niet bij de Pi kan, gebruik dan een bereikbaar OpenAI-compatibel endpoint of laat `LLM_ENABLED=true` met fallback werken. Zet nooit sleutels in git.
2. Voeg het siteblok uit `deploy/Caddyfile.example` toe aan de Caddyfile (op deze VPS: `/home/tovieit/apps/caddy/Caddyfile`), met het juiste subdomein.
3. Test en herlaad Caddy:
   ```bash
   caddy validate --config /home/tovieit/apps/caddy/Caddyfile
   sudo systemctl reload caddy    # of: caddy reload --config ... --address 127.0.0.1:2019
   ```
4. Controleer:
   ```bash
   curl -fsS https://alder.tovie.it.com/api/v1/health
   curl -fsS https://alder.tovie.it.com/api/v1/now | head -c 400
   ```
   Test de WebSocket daarna in de browser op `wss://alder.tovie.it.com/ws/world` (of laat de frontend automatisch terugvallen op SSE).
5. Herstart na env-wijzigingen: `sudo systemctl restart alders-hollow-server alders-hollow-web`.

De `deploy-vps.sh --apply`-route is voorbereid en lokaal alleen syntax-gecontroleerd; de actuele livegang is hierboven beschreven en geverifieerd (HTTPS, SSE, WebSocket en Shrine). Zet geen publieke URL live als `/api/v1/health` of de WebSocket niet werken.

## 5. Backups en herstel

### Online backup

```bash
node scripts/backup-sqlite.mjs
# of:
node scripts/backup-sqlite.mjs --db ./data/alders-hollow.db --out ./backups --retention-days 14
```

- Gebruikt `better-sqlite3`'s online `backup()`-API; de server hoeft niet te stoppen en WAL-schrijvers blijven werken.
- Schrijft `backups/alders-hollow-YYYYMMDD-HHmmss.db` (UTC; bij een botsing met dezelfde seconde komt `-1`, `-2`, ...).
- Controleert de kopie met `PRAGMA integrity_check` en faalt met exitcode 1 als die niet `ok` is.
- Ruimt oude `alders-hollow-*.db`-bestanden ouder dan `BACKUP_RETENTION_DAYS` op (standaard 14; `0` of `--no-prune` schakelt opruimen uit).
- Automatisch op de Pi: `alders-hollow-backup.timer` (dagelijks 04:15 + jitter, `Persistent=true`).

### Herstellen

Stop altijd eerst de server zodat er geen schrijvers of WAL-bestanden actief zijn:

```bash
# Pi / systemd
sudo systemctl stop alders-hollow-web alders-hollow-server
cd /opt/alders-hollow
node scripts/restore-sqlite.mjs backups/alders-hollow-YYYYMMDD-HHmmss.db --yes
sudo systemctl start alders-hollow-server alders-hollow-web

# Lokaal Windows
powershell -ExecutionPolicy Bypass -File .\scripts\stop-local.ps1 -ServerOnly
node scripts\restore-sqlite.mjs backups\alders-hollow-YYYYMMDD-HHmmss.db --yes
powershell -ExecutionPolicy Bypass -File .\scripts\start-local.ps1
```

- Zonder `--yes` weigert het script een bestaande database te overschrijven.
- De huidige database wordt hernoemd naar `<db>.before-restore-<UTC-stempel>.bak`; daarna worden `-wal`/`-shm` van het doel verwijderd en wordt de backup gevalideerd en gekopieerd.
- Handmatig alternatief (alleen na stoppen): backupbestand naar `data/alders-hollow.db` kopiëren en `-wal`/`-shm` verwijderen.

## 6. 24/7-tips en controlelijst

- **Procesbewaking:** systemd `Restart=always` of Docker `restart: unless-stopped`; beide herstarten na crash of reboot (systemd na `enable`, Docker bij herstart van de daemon).
- **Healthcheck:** `curl -fsS http://127.0.0.1:8787/api/v1/health` (lokaal) of `https://<domein>/api/v1/health` (publiek). Gebruik dit ook in een externe uptime-monitor.
- **Schijfruimte:** SQLite WAL groeit beperkt; backups hebben retentie. Controleer af en toe `df -h` en de map `backups/`.
- **LLM-capaciteit:** in productie draait Inkling-2-Mini SQ-10 op de desktop-GPU naast TRELLIS.2; gebruik `LLM_SMALL_TIMEOUT_MS=60000` (live beslissingen 9–12 s, piek 31 s onder TRELLIS.2-druk) en test met `pnpm pi:health`. De single-concurrency wachtrij voorkomt meerdere gelijktijdige LLM-calls. Houd TRELLIS.2 op 512/1024 en stop Alder tijdelijk bij een zware 1536-run; zie [MODEL-KEUZE.md](MODEL-KEUZE.md).
- **Logs:** systemd → `journalctl -u ...`; Docker → `docker compose logs` (json-file met rotatie 10 MB × 3); lokaal → `logs\*.log`.
- **Tijdzone:** wereldtijd is onafhankelijk van de systeemklok; timestamps in de API zijn UTC. De backuptimer gebruikt de lokale systeemtijd van de server.
- **Updates:** eerst lokaal `pnpm test` en `pnpm -r build` groen, daarna deployen; geen geheimen of `.env` meenemen in rsync/git.

## 7. Probleemoplossing

| Symptoom | Oorzaak / oplossing |
|---|---|
| `/api/v1/*` geeft `503 BRAIN_RESTARTING` | Server start nog op of herstart. Wacht 2 s; controleer `journalctl -u alders-hollow-server` of `logs\server.err.log`. `/health` blijft bereikbaar. |
| Veel `fallback` in `/facts`, geen LLM-calls | Desktop-model of tunnel niet bereikbaar, of model onbekend. Test `curl http://127.0.0.1:8080/health` (desktop) en `ssh tovie.it.com 'curl -sS http://127.0.0.1:11435/health'`; controleer `LLM_SMALL_BASE_URL`/`LLM_SMALL_MODEL` en of `llama-server` draait (`scripts\start-alder-model.ps1`); `pnpm pi:health` test het ingestelde endpoint. De simulatie blijft draaien. |
| `aipi` lost niet op | De Pi is uit of niet op het netwerk. In productie is de desktop-tunnel het endpoint (`127.0.0.1:11435`); controleer of `llama-server` (via `scripts\start-alder-model.ps1`) en `desktop-tunnel.ps1` lopen. Voor de oude Pi-route: gebruik het LAN-IP of Tailscale-naam en zet die tijdelijk in `.env` (`LLM_SMALL_BASE_URL=http://<ip>:11434/v1`), of herstel DNS/mDNS. |
| WebSocket verbindt niet achter Caddy | Controleer dat `handle /ws/*` naar de server wijst en dat de site via HTTPS/WSS wordt geopend. SSE `/api/v1/stream` is de terugval van de frontend. |
| Poort 3000 of 8787 bezet | `status-local.ps1`; stop het andere proces. Voor structureel andere poorten pas je `PORT`, de build-time `API_PROXY_TARGET` van de webapp en Caddy aan. `-ServerPort`/`-WebPort` zijn alleen voor geïsoleerde tests. |
| `better-sqlite3` laadt niet | Op Linux bouwtools installeren (`python3 make g++`) en `pnpm rebuild better-sqlite3`; op Windows `pnpm install` opnieuw en controleer of de prebuilt binary is uitgepakt. |
| Next.js start niet | `.next/BUILD_ID` ontbreekt: `pnpm -r build` draaien. Op de Pi via systemd: `journalctl -u alders-hollow-web`. |
| `EACCES` op `data/` of `backups/` | Map en bestanden moeten eigendom zijn van de `User=` uit de systemd-unit: `sudo chown -R <gebruiker> data backups logs`. |
| Backup-script zegt database niet gevonden | Start eerst de server (die maakt de DB aan) of geef `--db` / zet `DB_PATH` in `.env`. |
| Restore geweigerd | Server draait nog of `--yes` ontbreekt. Stop eerst de server; de huidige DB wordt apart bewaard. |
| CORS-fout in de browser | Zet `WEB_ORIGIN` gelijk aan je publieke origin (komma-gescheiden voor meerdere) in `/etc/alders-hollow/alders-hollow.env` (systemd) of `.env` (lokaal) en herstart de server. |

## 8. Uitbreiding 2026-12-17: deploy en nacontrole

De uitbreiding (grotere wereld, zeven needs, hulpacties, first person/spel-UI, admin-pagina, wereldklok op 3× tempo) gebruikt **geen nieuwe env-variabelen of services**. De bestaande VPS-services (`alders-hollow-server`, `alders-hollow-web`) volstaan; het model en de tunnel blijven zoals in sectie 4 (Desktop-GPU) en `docs/MODEL-KEUZE.md`.

- **Database-migratie:** bij de eerste start voegt de server automatisch de nieuwe kolommen (`need_food`, `need_stimulation`, `speech_expires_at`, `memories.meta_json`) en tabellen (`help_actions`, `help_effects`, `visitor_tasks`) toe via `apps/server/src/db/migrations/20261217_help_and_needs.sql` en `Database.ts`. De vijf oude need-waarden worden eenmalig omgeklapt (`1 − waarde`) onder de vlag `kv.needs_semantics_v2`; de migratie is idempotent. Maak vóór de deploy een backup (`node scripts/backup-sqlite.mjs` of de bestaande backuptimer).
- **Klok:** de wereldklok loopt 3× (`day_length_sec: 28800`, 8 echte uren per werelddag) en is een eigen wereldtijd, niet gelijk aan de lokale tijd in Europe/Amsterdam. De engine hervat na een herstart op de bewaarde dag en minuut. Tijdens de slaap (09:00–16:00 wereldtijd) blijven hulpacties in de wachtrij staan tot 16:00; dat is verwacht gedrag. Controleer na deploy: `GET /api/v1/now` → `world.time_scale: 3`, `world.clock` als wereldtijd en `world.sleeping` passend bij `world.minute` (slaap 09:00–16:00).
- **Routes:** de home `/` is de full-viewport world game-shell; `/brain`, `/memories`, `/wants`, `/bounties`, `/admin` en `/developers` zijn pagina's met header en footer, `/map` staat in de footer; alleen `/facts` redirect naar `/`. De webapp moet dus opnieuw gebouwd en gedeployed worden (`pnpm -r build`), net als de server.
- **TRELLIS-assets:** `apps/web/public/assets/trellis/` is exclusief eigendom van de TRELLIS-sessie. De app leest daar alleen `manifest.json` en GLB's en valt stil terug op placeholders als ze ontbreken; neem de map niet ongevraagd leeg of overschrijf hem niet bij een deploy.
- **Nacontrole na herstart:**
  ```bash
  BASE=https://alder.tovie.it.com
  curl -fsS "$BASE/api/v1/health"
  curl -fsS "$BASE/api/v1/now"        # world.clock = wereldtijd, world.time_scale = 3; 7 needs; need_meta; missing
  curl -fsS "$BASE/api/v1/help/actions"
  curl -fsS "$BASE/api/v1/state"       # alias van /now
  # hulpactie plaatsen (idempotent testen met dezelfde idempotency_key):
  curl -fsS -X POST "$BASE/api/v1/help/actions" -H 'Content-Type: application/json' \
    -d '{"kind":"food","payload":{"note":"brood"},"idempotency_key":"deploy-check-20261217","visitor_id":"Merlijn"}'
  ```
  Controleer ook `/admin` en de home op desktop en 390 px (geen horizontale scroll; needs in twee kolommen; hulp-sectie bruikbaar; geen consolefouten).
- **Bij problemen:** bekijk `logs/server.log` en `logs/web.log`; een vastgelopen migratie is te herstellen door de server te herstarten (de migratie is idempotent). Voor een volledige rollback: zet de vorige code terug en herstel de backup van vóór de deploy.

## 10. Tweede uitbreiding 2026-12-17: vrij lopen, zones, FTS5-retrieval

Deze ronde (toen 80 × 58, 19 waypoints, 5 zones en 80 + 6 acties; inmiddels 200 × 145 met 17 locaties, 24 waypoints, 41 knopen, 56 paden en 109 + 6 acties, plus vrije loop, `lookup` en FTS5-retrieval) gebruikt **geen nieuwe env-variabelen, poorten of services**. De modelconfiguratie en het llama.cpp-endpoint zijn niet gewijzigd.

- **Database:** `AppDatabase` maakt bij de eerste start automatisch de FTS5-tabel `knowledge_fts` aan (in `schema.sql` en `migrations/20261217_retrieval_fts.sql`) en vult die eenmalig vanuit bestaande herinneringen, karakterregels, overtuigingen en causale lessen (vlag `kv.knowledge_fts_version`). Daarna blijft de index synchroon bij mutaties; gearchiveerde herinneringen verdwijnen eruit. Geen handmatige stap nodig. Maak vóór de deploy een backup van `data/*.db*`.
- **Deploy:** dezelfde tar-over-ssh-methode als sectie 8, maar sluit nu ook `apps/web/public/assets/trellis` uit als de TRELLIS-sessie die map beheert (of laat de bestaande map op de VPS ongemoeid). De voorbeeldcommando's in sectie 8 bouwen remote met `npx --yes pnpm@10.34.10 -r build` en herstarten daarna `systemctl --user restart alders-hollow-server alders-hollow-web`.
- **Nacontrole:** `GET /api/v1/now` → `world.time_scale: 3`, `world.clock` als wereldtijd, `world.sleeping` passend bij 09:00–16:00 (wereldtijd), 7 needs, `help_actions`; `GET /api/v1/help/actions` → 6 acties; home + `/admin` 200; `journalctl --user -u alders-hollow-server -n 80` zonder migratie- of FTS-fouten. Op de home toont de scèneklok dezelfde tijd als `/now` (niet de oude terugval `Dag 1 · 18:00`). Zones zijn dicht (4 afgesloten zones, 37 open knopen van de 41).
- **Terugrollen:** zet de vorige code terug en herstel de backup. De FTS5-tabel is additief en onschadelijk voor oudere code.

## 11. Derde uitbreiding 2026-12-17: ritme, licht en interieurschaal

Deze ronde gebruikt geen nieuwe env-variabelen, poorten of services en verandert de modelconfiguratie of het llama.cpp-endpoint niet. Deploy met `git archive --format=tar.gz <commit>` uit een schone commit; de TRELLIS-map van de andere sessie hoort niet in dat archief. Maak vóór uitpakken opnieuw een backup van `data/*.db*`.

- **Nieuwe controle:** de wereld is 200 × 145, met 17 locaties, 24 waypoints, 41 knopen, 56 paden en 5 zones. `/api/v1/now` moet wakker zijn vanaf ongeveer 16:00 en slapen 09:00–16:00 (wereldtijd); de wereldklok loopt 3× (`world.time_scale: 3`) en is niet gelijk aan de klok in Europe/Amsterdam.
- **Interieurs:** de acht footprints (54 props) volgen exact `room_bounds`. Deurhoogte is 2,25; de buiten- en binnentrigger hebben straal 0,85. Oude opgeslagen posities worden bij de herstart op de nieuwe Roost-positie (0, −30) gezet; hulp/needs blijven behouden.
- **Licht en prestaties:** de scène gebruikt emissive markers en poelen; er zijn maximaal 3 echte point lights dicht bij de camera. De procedurele terugval blijft werken wanneer TRELLIS-assets nog ontbreken.

## 9. Beveiligingschecklist vóór publieke livegang

- [ ] `.env` staat in `.gitignore` en is nooit gecommit (`git log --all -- .env`).
- [ ] Geen wachtwoorden, API-sleutels of privé-URL's in README, docs, frontend of `NEXT_PUBLIC_*`.
- [ ] Server en web luisteren op `127.0.0.1`; alleen Caddy luistert op 80/443.
- [ ] `WEB_ORIGIN` staat op het publieke HTTPS-domein.
- [ ] `caddy validate` is groen en Caddy heeft een geldig TLS-certificaat.
- [ ] `/api/v1/health` en `/api/v1/now` werken via HTTPS; WebSocket/WSS werkt in de browser en de console heeft 0 fouten.
- [ ] `POST /api/v1/shrine/offerings` geeft nette validatiefouten en rate-limit (429) bij veel posten.
- [ ] Backup-timer of geplande taak is actief en een testbackup is met `integrity_check=ok` gemaakt.
- [ ] Herstarttest: `sudo reboot` of `systemctl restart` laat de site zonder handwerk terugkomen.
