#!/usr/bin/env bash
set -euo pipefail

echo "=== Install paket noVNC + Cloudflare HTTPS Tunnel untuk TikGram VPS Bot ==="
sudo apt-get update -y
sudo apt-get install -y xvfb x11vnc novnc websockify fluxbox curl

# Install cloudflared (membuat link HTTPS otomatis tanpa buka port firewall / tanpa SSH tunnel)
if ! command -v cloudflared >/dev/null 2>&1; then
  ARCH="$(dpkg --print-architecture)"
  case "${ARCH}" in
    amd64) CF_URL="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb" ;;
    arm64) CF_URL="https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64.deb" ;;
    *) CF_URL="" ;;
  esac
  if [ -n "${CF_URL}" ]; then
    echo "Mengunduh cloudflared (${ARCH})..."
    curl -fsSL "${CF_URL}" -o /tmp/cloudflared.deb
    sudo dpkg -i /tmp/cloudflared.deb || sudo apt-get install -f -y
    rm -f /tmp/cloudflared.deb
  fi
fi

echo ""
echo "Selesai! Paket noVNC + cloudflared siap dipakai."
echo "Salin file terbaru ke /opt/tikgram-bot/ lalu restart service:"
echo "  cp vps-bot/*.py /opt/tikgram-bot/ && sudo systemctl restart tt2ig-bot"
echo "Setelah itu kirim /vnc (atau tekan tombol Buka VNC Browser) di Telegram."
