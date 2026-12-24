# Remotion × Telegram Bot

Bot Telegram berbasis Node.js yang terhubung langsung ke **Remotion v4** (`github.com/remotion-dev/remotion`). Kirim kode animasi React/TSX langsung di chat Telegram → validasi keamanan otomatis → bundle & render ke MP4 (H.264 `yuv420p`) → kirim video hasilnya kembali ke chat Telegram → hapus file sementara otomatis.

## Alur Kerja
1. Pengguna mengirim blok kode TSX (teks / ```tsx ... ``` / file `.tsx`) ke bot Telegram.
2. `validator.mjs` memeriksa import (hanya izinkan `react` dan `remotion`), memblokir API berbahaya (`fs`, `child_process`, `process`, `eval`, `fetch`, dll.), dan membatasi resolusi/durasi.
3. `renderer.mjs` membuat direktori job terisolasi di `jobs/<uuid>/`, lalu memanggil API resmi Remotion v4: `bundle()` → `selectComposition()` → `renderMedia()`.
4. Progres render diperbarui langsung di pesan Telegram.
5. File `output.mp4` dikirim ke chat Telegram via `sendVideo()`, lalu folder job sementara langsung dihapus.

## Menjalankan di VPS Ubuntu/Debian
```bash
chmod +x setup_vps.sh && ./setup_vps.sh
nano /opt/remotion-telegram-bot/.env
cd /opt/remotion-telegram-bot
npm start
```

Atau jalankan 24/7 dengan PM2:
```bash
cd /opt/remotion-telegram-bot
pm2 start ecosystem.config.cjs
pm2 save
pm2 logs remotion-telegram-bot
```

## Perintah Telegram
- `/start` — Panduan & spesifikasi aktif
- `/template` — Contoh kode Remotion siap edit
- `/spec 1080 1920 30 150` — Atur ukuran, FPS, dan durasi frame
- `/status` — Cek antrian render & worker
- `/myid` — Lihat ID Telegram untuk dimasukkan ke `ALLOWED_ADMIN_IDS`

## Catatan Keamanan
- Selalu isi `ALLOWED_ADMIN_IDS` agar hanya akun Telegram Anda yang bisa mengirim kode render.
- Untuk deployment publik/multi-user, jalankan worker Remotion di dalam container Docker terisolasi tanpa akses ke secret host atau jaringan internal.
