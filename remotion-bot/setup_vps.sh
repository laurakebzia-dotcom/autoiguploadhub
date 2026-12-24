#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/remotion-telegram-bot"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== Setup Remotion v4 × Telegram Bot (Ubuntu/Debian) ==="
sudo apt-get update -y
sudo apt-get install -y \
  curl ca-certificates ffmpeg \
  libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
  libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
  libgbm1 libasound2t64 libpango-1.0-0 libcairo2 || \
sudo apt-get install -y \
  curl ca-certificates ffmpeg \
  libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 \
  libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
  libgbm1 libasound2 libpango-1.0-0 libcairo2

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 18 ]; then
  echo "Memasang Node.js 20 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

sudo mkdir -p "$APP_DIR"
sudo chown -R "$USER:$USER" "$APP_DIR"
cp -r "$SCRIPT_DIR/." "$APP_DIR/"
cd "$APP_DIR"

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  chmod 600 .env
fi

npm install
npx remotion browser ensure

echo ""
echo "Selesai! Langkah berikutnya:"
echo "1. nano $APP_DIR/.env  (isi TELEGRAM_BOT_TOKEN & ALLOWED_ADMIN_IDS)"
echo "2. cd $APP_DIR && npm start  (atau: pm2 start ecosystem.config.cjs && pm2 save)"
