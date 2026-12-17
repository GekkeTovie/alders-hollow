#!/usr/bin/env bash
# Installeer Alder's Hollow als systemd-services (server, web, dagelijkse backup).
# Draai vanaf de Raspberry Pi / Linux-server vanuit de repo:
#   sudo ./systemd/install.sh
#   sudo ./systemd/install.sh --app-dir /opt/alders-hollow --user tovieit
#   sudo ./systemd/install.sh --no-build
# Geheimen horen alleen in /etc/alders-hollow/alders-hollow.env (0640, root) of lokaal .env.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"
RUN_USER="${RUN_USER:-${SUDO_USER:-tovieit}}"
DO_BUILD=1
ENV_DIR="/etc/alders-hollow"
ENV_FILE="$ENV_DIR/alders-hollow.env"
UNIT_TARGET="/etc/systemd/system"

usage() {
  cat <<'EOF'
Gebruik: sudo ./systemd/install.sh [--app-dir PAD] [--user GEBRUIKER] [--no-build]

  --app-dir PAD   Map van de Alder's Hollow-repo (standaard: deze repo).
  --user NAAM     Linux-gebruiker waaronder server/web/backup draaien (standaard: SUDO_USER of tovieit).
  --no-build      Sla pnpm install/build over (gebruik bestaande dist/.next-build).
  -h, --help      Toon deze hulp.

De omgevingsvariabelen worden niet in de repo gezet maar in /etc/alders-hollow/alders-hollow.env.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --app-dir)
      [[ $# -ge 2 ]] || { echo "Fout: --app-dir heeft een pad nodig." >&2; exit 2; }
      APP_DIR="$2"; shift 2 ;;
    --user)
      [[ $# -ge 2 ]] || { echo "Fout: --user heeft een gebruikersnaam nodig." >&2; exit 2; }
      RUN_USER="$2"; shift 2 ;;
    --no-build)
      DO_BUILD=0; shift ;;
    -h|--help)
      usage; exit 0 ;;
    *)
      echo "Onbekende optie: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Fout: draai dit script als root (bijv. sudo ./systemd/install.sh)." >&2
  exit 1
fi

if [[ ! -f "$APP_DIR/package.json" || ! -f "$APP_DIR/pnpm-workspace.yaml" ]]; then
  echo "Fout: $APP_DIR lijkt niet op de Alder's Hollow-repo (package.json/pnpm-workspace.yaml ontbreken)." >&2
  exit 1
fi
APP_DIR="$(cd "$APP_DIR" && pwd)"

if ! id "$RUN_USER" >/dev/null 2>&1; then
  echo "Fout: gebruiker '$RUN_USER' bestaat niet. Maak hem aan of geef --user op." >&2
  exit 1
fi

if ! command -v systemctl >/dev/null 2>&1; then
  echo "Fout: systemctl niet gevonden; dit script is voor een Linux-systeem met systemd." >&2
  exit 1
fi

NODE_BIN="$(command -v node || true)"
if [[ -z "$NODE_BIN" ]]; then
  echo "Fout: Node.js 22+ niet gevonden in PATH. Installeer Node 22 en draai opnieuw." >&2
  exit 1
fi
NODE_MAJOR="$("$NODE_BIN" -p "process.versions.node.split('.')[0]")"
if [[ "$NODE_MAJOR" -lt 22 ]]; then
  echo "Fout: Node.js $("$NODE_BIN" --version) gevonden, maar 22 of hoger is nodig." >&2
  exit 1
fi
NODE_BIN="$(readlink -f "$NODE_BIN" 2>/dev/null || echo "$NODE_BIN")"

echo "[install] app:        $APP_DIR"
echo "[install] gebruiker:  $RUN_USER"
echo "[install] node:       $NODE_BIN ($("$NODE_BIN" --version))"

# Bouwstap als de gebruiker (pnpm strict workspace).
if [[ "$DO_BUILD" -eq 1 ]]; then
  PNPM_BIN="$(command -v pnpm || true)"
  if [[ -z "$PNPM_BIN" ]]; then
    echo "Fout: pnpm niet gevonden. Installeer pnpm 10 (bijv. 'sudo npm install -g pnpm@10') of gebruik --no-build." >&2
    exit 1
  fi
  echo "[install] pnpm install --frozen-lockfile en pnpm -r build als $RUN_USER..."
  if ! runuser -u "$RUN_USER" -- env PATH="$PATH" "$PNPM_BIN" install --dir "$APP_DIR" --frozen-lockfile; then
    echo "Fout: pnpm install mislukt. Controleer schrijfrechten op $APP_DIR." >&2
    exit 1
  fi
  if ! runuser -u "$RUN_USER" -- env PATH="$PATH" "$PNPM_BIN" --dir "$APP_DIR" -r build; then
    echo "Fout: pnpm -r build mislukt." >&2
    exit 1
  fi
fi

if [[ ! -f "$APP_DIR/apps/server/dist/index.js" || ! -f "$APP_DIR/apps/web/.next/BUILD_ID" ]]; then
  echo "Fout: build ontbreekt (apps/server/dist/index.js of apps/web/.next/BUILD_ID). Draai zonder --no-build." >&2
  exit 1
fi

install -d -o "$RUN_USER" "$APP_DIR/data" "$APP_DIR/backups" "$APP_DIR/logs"
chown -R "$RUN_USER" "$APP_DIR/data" "$APP_DIR/backups" "$APP_DIR/logs"

install -d -m 0750 "$ENV_DIR"
if [[ ! -f "$ENV_FILE" ]]; then
  if [[ -f "$APP_DIR/.env" ]]; then
    install -m 0640 "$APP_DIR/.env" "$ENV_FILE"
    echo "[install] $ENV_FILE aangemaakt vanuit $APP_DIR/.env."
  else
    install -m 0640 "$APP_DIR/.env.example" "$ENV_FILE"
    echo "[install] $ENV_FILE aangemaakt vanuit .env.example. Pas daar LLM- en serverinstellingen aan."
  fi
fi
echo "[install] Systemd leest uitsluitend $ENV_FILE; pas dat bestand aan en herstart de services."

for unit in alders-hollow-server.service alders-hollow-web.service alders-hollow-backup.service alders-hollow-backup.timer; do
  src="$SCRIPT_DIR/$unit"
  if [[ ! -f "$src" ]]; then
    echo "Fout: unit-sjabloon ontbreekt: $src" >&2
    exit 1
  fi
  sed \
    -e "s|__APP_DIR__|$APP_DIR|g" \
    -e "s|__RUN_USER__|$RUN_USER|g" \
    -e "s|__NODE_BIN__|$NODE_BIN|g" \
    "$src" > "$UNIT_TARGET/$unit"
  chmod 0644 "$UNIT_TARGET/$unit"
  echo "[install] geplaatst: $UNIT_TARGET/$unit"
done

systemctl daemon-reload
systemctl enable --now alders-hollow-server.service alders-hollow-web.service alders-hollow-backup.timer

echo ""
echo "[install] Klaar. Services zijn gestart en blijven draaien na herstart."
echo "  Status:   systemctl status alders-hollow-server alders-hollow-web alders-hollow-backup.timer"
echo "  Logs:     journalctl -u alders-hollow-server -f"
echo "  Health:   curl -fsS http://127.0.0.1:8787/api/v1/health"
echo "  Backup:   systemctl start alders-hollow-backup.service && ls -lh $APP_DIR/backups"
echo "  Env:      $ENV_FILE (pas aan en daarna: systemctl restart alders-hollow-server alders-hollow-web)"
echo "  Caddy:    zet een siteblok uit deploy/Caddyfile.example in je Caddyfile en herlaad Caddy."
