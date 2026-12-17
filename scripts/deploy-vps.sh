#!/usr/bin/env bash
# Alder's Hollow - VPS-deployhulp (standaard DRY-RUN; doet niets zonder --apply).
#
# Voorbeeld:
#   DEPLOY_HOST=tovie.it.com DEPLOY_DIR=/opt/alders-hollow SERVICE_USER=tovieit \
#     ./scripts/deploy-vps.sh              # toont alleen wat er zou gebeuren
#   DEPLOY_HOST=tovie.it.com DEPLOY_DIR=/opt/alders-hollow SERVICE_USER=tovieit \
#     ./scripts/deploy-vps.sh --apply      # vereist SSH-toegang + sudo op de VPS
#
# Wat het script doet bij --apply:
#   1. rsync't de repo (zonder node_modules/.next/dist/.env/data/backups) naar DEPLOY_DIR.
#   2. Maakt daar .env aan vanuit .env.example als die nog ontbreekt (vul daarna geheimen in).
#   3. Roept systemd/install.sh aan: pnpm install/build, systemd-units, services aan.
# Wat het NIET doet: Caddyfile of DNS aanpassen. Voeg het siteblok uit deploy/Caddyfile.example
# handmatig toe, test met 'caddy validate' en herlaad Caddy. Zet in .env op de VPS:
#   WEB_ORIGIN=https://<jouw-domein>  en  HOST=127.0.0.1
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="dry-run"
if [[ "${1:-}" == "--apply" ]]; then
  MODE="apply"
elif [[ "${1:-}" == "--dry-run" || -z "${1:-}" ]]; then
  MODE="dry-run"
elif [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'
  exit 0
else
  echo "Onbekende optie: $1 (gebruik --dry-run of --apply)" >&2
  exit 2
fi

DEPLOY_HOST="${DEPLOY_HOST:-}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/alders-hollow}"
SERVICE_USER="${SERVICE_USER:-tovieit}"

if [[ -z "$DEPLOY_HOST" ]]; then
  echo "Fout: zet DEPLOY_HOST (bijv. DEPLOY_HOST=tovie.it.com). Zie --help." >&2
  exit 2
fi
case "$DEPLOY_DIR" in
  ""|"/"|"/ "*) echo "Fout: onveilige DEPLOY_DIR: '$DEPLOY_DIR'." >&2; exit 2 ;;
esac
if ! command -v rsync >/dev/null 2>&1; then
  echo "Fout: rsync niet gevonden." >&2
  exit 1
fi

echo "Alder's Hollow VPS-deploy"
echo "  modus:       $MODE"
echo "  host:        $DEPLOY_HOST"
echo "  map op host: $DEPLOY_DIR"
echo "  gebruiker:   $SERVICE_USER"
echo "  lokaal:      $ROOT_DIR"
echo ""

RSYNC_OPTS=(
  -az
  --delete
  --exclude node_modules
  --exclude .next
  --exclude dist
  --exclude coverage
  --exclude .git
  --exclude .env
  --exclude data
  --exclude backups
  --exclude logs
  --exclude '.swarm'
  --exclude 'BLUEPRINT.md'
)

echo "[1/3] Bestanden synchroniseren..."
if [[ "$MODE" == "dry-run" ]]; then
  rsync "${RSYNC_OPTS[@]}" --dry-run --itemize-changes "$ROOT_DIR/" "$DEPLOY_HOST:$DEPLOY_DIR/" | head -40
  echo "      (dry-run: er is niets geschreven)"
else
  rsync "${RSYNC_OPTS[@]}" "$ROOT_DIR/" "$DEPLOY_HOST:$DEPLOY_DIR/"
  echo "      bestanden gesynchroniseerd."
fi

REMOTE_STEPS=$(cat <<'REMOTE'
set -euo pipefail
APP_DIR="$1"
RUN_USER="$2"
cd "$APP_DIR"
sudo env APP_DIR="$APP_DIR" RUN_USER="$RUN_USER" bash "$APP_DIR/systemd/install.sh" --app-dir "$APP_DIR" --user "$RUN_USER"
REMOTE
)

echo "[2/3] Installeren en services starten op $DEPLOY_HOST..."
if [[ "$MODE" == "dry-run" ]]; then
  echo "      Zou uitvoeren via ssh $DEPLOY_HOST:"
  printf '%s\n' "$REMOTE_STEPS" | sed 's/^/        /'
else
  ssh "$DEPLOY_HOST" bash -s -- "$DEPLOY_DIR" "$SERVICE_USER" <<< "$REMOTE_STEPS"
fi

echo ""
echo "[3/3] Env en Caddy (handmatig op de VPS):"
echo "      - Pas /etc/alders-hollow/alders-hollow.env aan: WEB_ORIGIN=https://<domein>, HOST=127.0.0.1 en de juiste LLM_*-waarden."
echo "      - Herstart daarna: sudo systemctl restart alders-hollow-server alders-hollow-web"
echo "      - Voeg het siteblok uit deploy/Caddyfile.example toe aan je Caddyfile."
echo "      - Test en herlaad: caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy"
echo "      - Controleer daarna: curl -fsS https://<domein>/api/v1/health"
if [[ "$MODE" == "dry-run" ]]; then
  echo ""
  echo "Dit was een dry-run. Gebruik --apply om echt te deployen (alleen na controle van DEPLOY_HOST en DEPLOY_DIR)."
fi
