#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/tikgram-bot"
echo "=== Setup TikGram VPS Bot di ${APP_DIR} ==="

sudo apt-get update -y
sudo apt-get install -y python3 python3-venv python3-pip ffmpeg fonts-dejavu-core curl xvfb x11vnc novnc websockify fluxbox

mkdir -p "${APP_DIR}"
cp -r ./* "${APP_DIR}/"
[ -f .env.example ] && cp -n .env.example "${APP_DIR}/.env.example" || true
cd "${APP_DIR}"

python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

playwright install chromium
playwright install-deps chromium

mkdir -p data temp_videos logs
chmod 700 data logs

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  echo ""
  echo "PENTING: Edit file ${APP_DIR}/.env dan isi TELEGRAM_BOT_TOKEN serta ALLOWED_ADMIN_IDS:"
  echo "  nano ${APP_DIR}/.env"
fi

echo ""
echo "Instalasi selesai. Jalankan sebagai service 24 jam:"
echo "  sudo cp ${APP_DIR}/tt2ig-bot.service /etc/systemd/system/tt2ig-bot.service"
echo "  sudo systemctl daemon-reload"
echo "  sudo systemctl enable --now tt2ig-bot"
echo "  sudo journalctl -u tt2ig-bot -f"
