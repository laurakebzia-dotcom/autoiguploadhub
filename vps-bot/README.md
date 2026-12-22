# TikGram VPS Bot (TikTok → Instagram via Playwright)

Jalankan instalasi langsung di Ubuntu/Debian VPS:

```bash
chmod +x setup_vps.sh
./setup_vps.sh
```

Lalu edit `.env`:
```bash
nano /opt/tikgram-bot/.env
chmod 600 /opt/tikgram-bot/.env
```

Aktifkan service 24 jam:
```bash
sudo cp /opt/tikgram-bot/tt2ig-bot.service /etc/systemd/system/tt2ig-bot.service
sudo systemctl daemon-reload
sudo systemctl enable --now tt2ig-bot
sudo journalctl -u tt2ig-bot -f
```
