#!/usr/bin/env bash
set -euo pipefail

echo "=== Install paket noVNC browser login untuk TikGram VPS Bot ==="
sudo apt-get update -y
sudo apt-get install -y xvfb x11vnc novnc websockify fluxbox

# Buka port 6080 hanya jika firewall ufw aktif (bisa dibatasi via /stopvnc kapan saja)
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 6080/tcp || true
fi

echo ""
echo "Selesai! Paket noVNC siap dipakai."
echo "Salin file terbaru ke /opt/tikgram-bot/ lalu restart service:"
echo "  cp vps-bot/*.py /opt/tikgram-bot/ && sudo systemctl restart tt2ig-bot"
echo "Setelah itu kirim /vnc (atau tekan tombol Buka VNC) di Telegram."
