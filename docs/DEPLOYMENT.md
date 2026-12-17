# Alder's Hollow — deployment en 24/7-beheer

Deze gids beschrijft hoe je Alder's Hollow lokaal op Windows, op een Raspberry Pi/Linux-server met systemd, met Docker Compose of achter de bestaande VPS/Caddy draait. Geheimen horen alleen in een lokale `.env` of in `/etc/alders-hollow/alders-hollow.env` op de server — nooit in git, docs of de frontend.

## 0. Stand van de AI-node (Pi)

Het standaard LLM-endpoint is de LAN-Pi `http://aipi:11434/v1` (Ollama, OpenAI-compatibel). Tijdens de bouwronde op 16–17 december 2026 was `aipi` vanaf de ontwikkel-pc niet bereikbaar: geen DNS-resolutie, geen SSH-poort op de LAN-hosts en in Tailscale stond `aipi` al lang offline. De app blijft daarom werken met de deterministische fallback; `/facts` toont `fallback`-aantallen en de circuit breaker.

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
#   WEB_ORIGIN=https://alders.tovie.it.com     (jouw publieke domein)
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
curl -fsS https://alders.tovie.it.com/api/v1/health
```

Caddy routeert `/api/*` en `/ws/*` naar `127.0.0.1:8787` en de rest naar `127.0.0.1:3000`. Zet in `.env` `WEB_ORIGIN=https://<domein>` en `HOST=127.0.0.1`. Open poorten 8787 en 3000 niet in de firewall; alleen 80/443 horen publiek open te staan.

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

Alder's Hollow draait 24/7 op de VPS `tovie.it.com` (host `tovieserver`, gebruiker `tovieit`) op **<https://alders-hollow.185.228.82.238.nip.io>**.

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
| LLM | `http://aipi:11434/v1`, model-placeholder `qwen2.5:7b-instruct`; de Pi is niet bereikbaar vanaf de VPS, dus deterministische fallback |

Waarom `nip.io`: voor `alders.tovie.it.com` (en varianten) bestaan geen DNS-records en `alder.socialrejects.xyz` wijst publiek nog naar parkeer-IP's in plaats van naar de VPS. `alders-hollow.185.228.82.238.nip.io` resolvet publiek naar `185.228.82.238` (het VPS-IP) en Caddy haalt daarvoor automatisch een Let's Encrypt-certificaat.

### Domeinwissel naar `alder.socialrejects.xyz` (geblokkeerd op DNS)

Op 17 december 2026 (01:12 UTC) is gecontroleerd dat `alder.socialrejects.xyz` nog niet naar de VPS wijst:

- Nameservers: `ns1.lander.d.parity.domains` en `ns2.lander.d.parity.domains`.
- A-records: `203.161.32.252` en `104.219.250.37` (parkeer-IP's; bevestigd via 1.1.1.1 en 8.8.8.8).
- Daardoor faalt HTTPS op `alder.socialrejects.xyz` in de TLS-handshake en is er nog geen Caddy-siteblok voor dit domein opgenomen.

Wat Merlijn bij de DNS-provider/registrar moet doen:

1. Zorg dat de zone van `socialrejects.xyz` de juiste nameservers gebruikt (of beheer de zone waar die nu staat).
2. Verwijder de parkeer-A-records voor `alder` en zet één A-record: `alder.socialrejects.xyz -> 185.228.82.238` (geen AAAA tenzij de VPS IPv6 heeft; geen proxy/parking).
3. Controleer met `nslookup alder.socialrejects.xyz 1.1.1.1` dat `185.228.82.238` verschijnt.

Daarna op de VPS (zonder root):

```bash
# 1. Vervang in /home/tovieit/apps/caddy/Caddyfile het nip.io-siteblok door:
alder.socialrejects.xyz {
	import ai_policy
	import tovieit_security_headers
	@compressible not path /api/v1/stream
	encode @compressible zstd gzip
	request_body {
		max_size 64KB
	}
	handle /api/* {
		reverse_proxy 127.0.0.1:8787 {
			flush_interval -1
		}
	}
	handle /ws/* {
		reverse_proxy 127.0.0.1:8787
	}
	handle {
		reverse_proxy 127.0.0.1:3030
	}
}
# 2. Valideer en herlaad Caddy:
caddy validate --config /home/tovieit/apps/caddy/Caddyfile --adapter caddyfile
caddy reload --config /home/tovieit/apps/caddy/Caddyfile --adapter caddyfile --address 127.0.0.1:2019
# 3. Zet in /home/tovieit/sites/alders-hollow/.env: WEB_ORIGIN=https://alder.socialrejects.xyz
# 4. Herstart server + web:
export XDG_RUNTIME_DIR=/run/user/$(id -u)
export DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus
systemctl --user restart alders-hollow-server alders-hollow-web
# 5. Test:
curl -fsS https://alder.socialrejects.xyz/api/v1/health
curl -sSN --compressed https://alder.socialrejects.xyz/api/v1/stream | head -4
```

Caddy vraagt automatisch een Let's Encrypt-certificaat aan zodra DNS naar de VPS wijst. Houd het nip.io-blok eventueel als redirect naar het nieuwe domein.

### Desktop-GPU-fallback

LM Studio staat op de ontwikkel-pc (AMD Radeon RX 7900 XT), maar de LM Studio-server staat uit en de desktop is niet vanaf de VPS bereikbaar (geen Tailscale op de desktop). De Pi (`http://aipi:11434/v1`) blijft daarom de standaard en de simulatie draait op de deterministische fallback. Voor een latere GPU-fallback kan `LLM_SMALL_BASE_URL` naar een bereikbaar OpenAI-compatibel endpoint wijzen; de Pi-configuratie blijft dan de standaard tot die tijd.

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
curl -fsS https://alders-hollow.185.228.82.238.nip.io/api/v1/health
curl -fsS https://alders-hollow.185.228.82.238.nip.io/api/v1/now
# WebSocket: wss://alders-hollow.185.228.82.238.nip.io/ws/world (Caddy proxyt /ws/* naar 8787)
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
   `HOST=127.0.0.1`, `PORT=8787`, `WEB_ORIGIN=https://alders.tovie.it.com` en de juiste `LLM_*`-waarden, en herstart daarna met `sudo systemctl restart alders-hollow-server alders-hollow-web`.
   Let op: als het LLM op de Pi draait en de VPS niet bij de Pi kan, gebruik dan een bereikbaar OpenAI-compatibel endpoint of laat `LLM_ENABLED=true` met fallback werken. Zet nooit sleutels in git.
2. Voeg het siteblok uit `deploy/Caddyfile.example` toe aan de Caddyfile (op deze VPS: `/home/tovieit/apps/caddy/Caddyfile`), met het juiste subdomein.
3. Test en herlaad Caddy:
   ```bash
   caddy validate --config /home/tovieit/apps/caddy/Caddyfile
   sudo systemctl reload caddy    # of: caddy reload --config ... --address 127.0.0.1:2019
   ```
4. Controleer:
   ```bash
   curl -fsS https://alders.tovie.it.com/api/v1/health
   curl -fsS https://alders.tovie.it.com/api/v1/now | head -c 400
   ```
   Test de WebSocket daarna in de browser op `wss://alders.tovie.it.com/ws/world` (of laat de frontend automatisch terugvallen op SSE).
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
- **LLM-capaciteit:** draai op de Pi één model dat past bij het geheugen; gebruik `LLM_SMALL_TIMEOUT_MS` realistisch (standaard 35 s) en test met `pnpm pi:health`. De single-concurrency wachtrij voorkomt dat meerdere LLM-calls tegelijk de Pi belasten.
- **Logs:** systemd → `journalctl -u ...`; Docker → `docker compose logs` (json-file met rotatie 10 MB × 3); lokaal → `logs\*.log`.
- **Tijdzone:** wereldtijd is onafhankelijk van de systeemklok; timestamps in de API zijn UTC. De backuptimer gebruikt de lokale systeemtijd van de server.
- **Updates:** eerst lokaal `pnpm test` en `pnpm -r build` groen, daarna deployen; geen geheimen of `.env` meenemen in rsync/git.

## 7. Probleemoplossing

| Symptoom | Oorzaak / oplossing |
|---|---|
| `/api/v1/*` geeft `503 BRAIN_RESTARTING` | Server start nog op of herstart. Wacht 2 s; controleer `journalctl -u alders-hollow-server` of `logs\server.err.log`. `/health` blijft bereikbaar. |
| Veel `fallback` in `/facts`, geen LLM-calls | Pi/LLM niet bereikbaar of model onbekend. Test `pnpm pi:health`, controleer `LLM_SMALL_BASE_URL`/`LLM_SMALL_MODEL`; de simulatie blijft draaien. |
| `aipi` lost niet op | De Pi is uit of niet op het netwerk. Gebruik het LAN-IP of Tailscale-naam en zet die tijdelijk in `.env` (`LLM_SMALL_BASE_URL=http://<ip>:11434/v1`), of herstel DNS/mDNS. |
| WebSocket verbindt niet achter Caddy | Controleer dat `handle /ws/*` naar de server wijst en dat de site via HTTPS/WSS wordt geopend. SSE `/api/v1/stream` is de terugval van de frontend. |
| Poort 3000 of 8787 bezet | `status-local.ps1`; stop het andere proces. Voor structureel andere poorten pas je `PORT`, de build-time `API_PROXY_TARGET` van de webapp en Caddy aan. `-ServerPort`/`-WebPort` zijn alleen voor geïsoleerde tests. |
| `better-sqlite3` laadt niet | Op Linux bouwtools installeren (`python3 make g++`) en `pnpm rebuild better-sqlite3`; op Windows `pnpm install` opnieuw en controleer of de prebuilt binary is uitgepakt. |
| Next.js start niet | `.next/BUILD_ID` ontbreekt: `pnpm -r build` draaien. Op de Pi via systemd: `journalctl -u alders-hollow-web`. |
| `EACCES` op `data/` of `backups/` | Map en bestanden moeten eigendom zijn van de `User=` uit de systemd-unit: `sudo chown -R <gebruiker> data backups logs`. |
| Backup-script zegt database niet gevonden | Start eerst de server (die maakt de DB aan) of geef `--db` / zet `DB_PATH` in `.env`. |
| Restore geweigerd | Server draait nog of `--yes` ontbreekt. Stop eerst de server; de huidige DB wordt apart bewaard. |
| CORS-fout in de browser | Zet `WEB_ORIGIN` gelijk aan je publieke origin (komma-gescheiden voor meerdere) in `/etc/alders-hollow/alders-hollow.env` (systemd) of `.env` (lokaal) en herstart de server. |

## 8. Beveiligingschecklist vóór publieke livegang

- [ ] `.env` staat in `.gitignore` en is nooit gecommit (`git log --all -- .env`).
- [ ] Geen wachtwoorden, API-sleutels of privé-URL's in README, docs, frontend of `NEXT_PUBLIC_*`.
- [ ] Server en web luisteren op `127.0.0.1`; alleen Caddy luistert op 80/443.
- [ ] `WEB_ORIGIN` staat op het publieke HTTPS-domein.
- [ ] `caddy validate` is groen en Caddy heeft een geldig TLS-certificaat.
- [ ] `/api/v1/health` en `/api/v1/now` werken via HTTPS; WebSocket/WSS werkt in de browser en de console heeft 0 fouten.
- [ ] `POST /api/v1/shrine/offerings` geeft nette validatiefouten en rate-limit (429) bij veel posten.
- [ ] Backup-timer of geplande taak is actief en een testbackup is met `integrity_check=ok` gemaakt.
- [ ] Herstarttest: `sudo reboot` of `systemctl restart` laat de site zonder handwerk terugkomen.
