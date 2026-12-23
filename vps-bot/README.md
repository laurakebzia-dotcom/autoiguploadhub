# TikGram VPS Pipeline & Bot (TikTok → Instagram Reels)

Pipeline otomatisasi end-to-end berbasis Python 3 (`asyncio` + SQLite + `logging`) untuk mengunduh video terbaru dari beberapa profil TikTok lalu mengunggahnya ke Instagram Reels tanpa konfirmasi manual per item. Login tetap mendukung **VNC browser mobile (`/vnc`)** serta kontrol & notifikasi lewat **Telegram Bot**.

## Struktur Folder
```text
vps-bot/
├── main.py               # Entry point CLI / --once / --loop / --status / --bot
├── downloader.py         # Scanner multi-profil TikTok, SQLite dedup, FFmpeg 9:16
├── uploader.py           # Prioritas Meta Graph API Reels (backoff retry) + fallback Playwright/VNC
├── config.py             # Loader .env & rotating logger (logs/bot.log, logs/errors.log)
├── bot.py                # Kontroler Telegram (/vnc, /stopvnc, /pipeline, /pstatus, /stop)
├── vnc_manager.py        # noVNC mobile browser login (mobile.html + toolbar ketik/tempel)
├── instagram_uploader.py # Session browser permanen data/ig_profile/ & uploader Playwright
├── tiktok_service.py     # Adapter yt-dlp & FFmpeg watermark tengah
├── storage.py            # State JSON, parser cookies, safe delete khusus TEMP_DIR
├── ecosystem.config.cjs  # Konfigurasi PM2
├── tt2ig-bot.service     # Service systemd Linux VPS
├── setup_vps.sh          # Installer VPS Ubuntu/Debian
├── setup_vnc.sh          # Installer paket VNC + cloudflared
├── requirements.txt      # Dependensi Python
└── .env.example          # Template variabel environment (tanpa secret)
```

## Jalankan via CLI
```bash
cd /opt/tikgram-bot
source .venv/bin/activate
pip install -r requirements.txt

# 1 siklus penuh (scan 3 profil -> download -> optional normalize 9:16 -> upload -> hapus jika sukses)
python main.py --once

# Loop otomatis terus menerus
python main.py --loop

# Cek status antrian SQLite (pending / downloaded / uploaded / failed)
python main.py --status

# Jalankan Telegram Bot (+ /vnc browser login & /pipeline)
python main.py --bot
```

## Jalankan via PM2
```bash
cd /opt/tikgram-bot
pm2 start ecosystem.config.cjs
pm2 save
pm2 logs tikgram-pipeline
```

## Jalankan via Cron (contoh tiap 15 menit)
```bash
crontab -e
*/15 * * * * cd /opt/tikgram-bot && /opt/tikgram-bot/.venv/bin/python main.py --once >> /opt/tikgram-bot/logs/cron.log 2>&1
```

## Jalankan via Systemd (untuk Telegram Bot + /vnc)
```bash
sudo systemctl restart tt2ig-bot
sudo journalctl -u tt2ig-bot -f
```

## Catatan Jalur Upload & Login
- **Meta Graph API** (otomatis diprioritaskan saat `IG_GRAPH_ACCESS_TOKEN` & `IG_USER_ID` diisi): mendukung **Resumable Upload** langsung dari file lokal atau `PUBLIC_VIDEO_BASE_URL`, lengkap dengan exponential backoff retry.
- **VNC Browser + Playwright** (otomatis dipakai bila Graph API belum diisi atau `UPLOAD_BACKEND="playwright"`): kirim `/vnc` di Telegram untuk login Instagram manual lewat browser mobile di HP, lalu `/stopvnc` agar sesi tersimpan permanen di `data/ig_profile/`.
- **Rate limit & cleanup**: jeda tepat `DELAY_SECONDS=20` detik antar upload. File lokal dihapus **hanya** setelah status upload terkonfirmasi sukses (HTTP 2xx + publish ID valid). Jika gagal, file **disimpan** dan ditandai `failed` di SQLite untuk retry otomatis pada siklus berikutnya.
