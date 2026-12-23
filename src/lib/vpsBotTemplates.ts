import botPy from '../../vps-bot/bot.py?raw';
import configPy from '../../vps-bot/config.py?raw';
import igPy from '../../vps-bot/instagram_uploader.py?raw';
import requirementsTxt from '../../vps-bot/requirements.txt?raw';
import setupShTemplate from '../../vps-bot/setup_vps.sh?raw';
import storagePy from '../../vps-bot/storage.py?raw';
import tiktokPy from '../../vps-bot/tiktok_service.py?raw';
import systemdTemplate from '../../vps-bot/tt2ig-bot.service?raw';
import vncManagerPy from '../../vps-bot/vnc_manager.py?raw';
import setupVncSh from '../../vps-bot/setup_vnc.sh?raw';
import downloaderPy from '../../vps-bot/downloader.py?raw';
import uploaderPy from '../../vps-bot/uploader.py?raw';
import mainPy from '../../vps-bot/main.py?raw';
import ecosystemCjs from '../../vps-bot/ecosystem.config.cjs?raw';
import { BotConfig, GeneratedFile } from '../types/bot';

function sanitizePosixPath(input: string): string {
  const cleaned = input.trim().replace(/[^A-Za-z0-9/_-]/g, '');
  if (!cleaned.startsWith('/')) {
    return '/opt/tikgram-bot';
  }
  return cleaned.replace(/\/+$/, '') || '/opt/tikgram-bot';
}

function escapeEnvValue(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/"/g, '\\"');
}

export function buildEnvContent(config: BotConfig, includeToken: boolean): string {
  const safeToken = includeToken ? escapeEnvValue(config.telegramBotToken.trim()) : '';
  const safeAdmins = escapeEnvValue(
    config.adminUserIds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s))
      .join(',')
  );
  const safeProfile = escapeEnvValue(config.tiktokProfileUrl.trim());
  const safeCaption = escapeEnvValue(config.caption.trim() || '#fyp #viral #hijab');
  const safeWatermark = escapeEnvValue(config.watermarkText.trim());
  const safeOpacity = Math.max(0.05, Math.min(1, Number(config.watermarkOpacity) || 0.3)).toFixed(2);
  const safeUserAgent = escapeEnvValue(
    config.userAgent.trim() ||
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  );

  return `# Konfigurasi TikGram VPS Bot
# Jangan pernah commit file .env asli ke Git atau membagikannya ke orang lain.

# Token dari @BotFather
TELEGRAM_BOT_TOKEN="${safeToken}"

# ID angka Telegram yang diizinkan mengontrol bot (pisahkan dengan koma jika lebih dari 1)
# Cara cek ID: kirim /myid ke bot atau gunakan @userinfobot
ALLOWED_ADMIN_IDS="${safeAdmins}"

# Link profile TikTok default (bisa diubah kapan saja lewat Telegram /setprofile)
TIKTOK_PROFILE_URL="${safeProfile}"

# Caption Instagram default (bisa diubah lewat Telegram /setcaption)
DEFAULT_CAPTION="${safeCaption}"

# Daftar profil TikTok untuk pipeline multi-profil (pisahkan dengan koma)
TIKTOK_PROFILE_URLS="https://www.tiktok.com/@vidio_tobrut,https://www.tiktok.com/@pesonatobruthyper206,https://www.tiktok.com/@rennwkwk2"

# Downloader & Processing FFmpeg
DOWNLOAD_BACKEND="yt_dlp"
MAX_SCAN_PER_PROFILE="30"
FFMPEG_NORMALIZE_9_16="false"

# Watermark tengah video (FFmpeg drawtext, default 30% transparan)
WATERMARK_ENABLED="${config.watermarkEnabled ? 'true' : 'false'}"
WATERMARK_TEXT="${safeWatermark}"
WATERMARK_OPACITY="${safeOpacity}"

# Pengaturan loop & penyimpanan VPS
DELAY_SECONDS="${Math.max(5, Math.min(3600, Math.floor(config.delaySeconds || 20)))}"
PIPELINE_POLL_INTERVAL="900"
MAX_RETRIES="${Math.max(1, Math.min(6, Math.floor(config.maxRetries || 3)))}"
RETRY_BACKOFF_BASE="5"
MAX_VIDEOS_PER_RUN="${Math.max(0, Math.min(1000, Math.floor(config.maxVideosPerRun || 0)))}"
HEADLESS="${config.headless ? 'true' : 'false'}"
USE_PERSISTENT_PROFILE="true"
AUTO_DELETE_AFTER_UPLOAD="${config.autoDelete ? 'true' : 'false'}"
UPLOAD_BACKEND="auto"
UPLOAD_MODE="${config.uploadMode === 'post_only' ? 'post_only' : 'reels_or_post'}"
IG_GRAPH_API_VERSION="v21.0"
IG_GRAPH_BASE_URL="https://graph.facebook.com"
IG_GRAPH_ACCESS_TOKEN=""
IG_USER_ID=""
PUBLIC_VIDEO_BASE_URL=""
SEND_ERROR_SCREENSHOT="${config.includeErrorScreenshot ? 'true' : 'false'}"
SKIP_EXISTING="${config.skipExisting ? 'true' : 'false'}"

# noVNC browser login (/vnc)
VNC_BIND_HOST="0.0.0.0"
VNC_PUBLIC_HOST=""
VNC_PORT="6080"
VNC_IDLE_TIMEOUT="900"
VNC_MOBILE_MODE="true"

# User-Agent browser Chromium
USER_AGENT="${safeUserAgent}"
`;
}

export function generateVpsBotFiles(config: BotConfig): GeneratedFile[] {
  const installDir = sanitizePosixPath(config.vpsInstallPath);
  const setupSh = setupShTemplate.replaceAll('/opt/tikgram-bot', installDir);
  const systemdUnit = systemdTemplate.replaceAll('/opt/tikgram-bot', installDir);
  const envExample = buildEnvContent(config, false);

  const readmeMd = `# TikGram VPS Bot (TikTok → Instagram via Playwright)

Bot VPS otomatis berbasis Python untuk:
1. Scan link profile TikTok dan menghitung jumlah seluruh video.
2. Download **1 video** per siklus agar hemat disk VPS.
3. Tambah watermark transparan di tengah video (default: \`${config.watermarkText || 'tele@cari_pcr_online'}\`, opasitas ${Math.round((config.watermarkOpacity || 0.3) * 100)}%).
4. Upload ke Instagram menggunakan **Chromium Playwright** dan **login cookies**.
5. Caption otomatis (default: \`${config.caption || '#fyp #viral #hijab'}\`).
6. Menghapus file video dari penyimpanan VPS setelah berhasil terupload.
7. Loop terus sampai semua video terupload dengan kontrol penuh lewat **Bot Telegram**.

## Daftar File
- \`bot.py\` — Kontroler Telegram Bot & loop otomatis (termasuk \`/setwatermark\`)
- \`instagram_uploader.py\` — Upload video ke Instagram (Playwright Chromium, support UI Creator 2026)
- \`tiktok_service.py\` — Scan profile, download 1 video (yt-dlp), & watermark tengah (FFmpeg)
- \`storage.py\` — Penyimpanan state anti-duplikat, validasi cookies, auto-hapus aman
- \`config.py\` — Pembaca \`.env\` dan konfigurasi log berputar (\`logs/bot.log\`, \`logs/errors.log\`)
- \`requirements.txt\` — Dependensi Python
- \`setup_vps.sh\` — Script instalasi otomatis Ubuntu/Debian VPS (termasuk \`ffmpeg\` & \`fonts-dejavu-core\`)
- \`tt2ig-bot.service\` — Service systemd agar bot jalan 24 jam & auto-restart
- \`.env.example\` — Template konfigurasi rahasia

## Cara Deploy di VPS Ubuntu/Debian

\`\`\`bash
chmod +x setup_vps.sh && ./setup_vps.sh
nano ${installDir}/.env && chmod 600 ${installDir}/.env
sudo cp ${installDir}/tt2ig-bot.service /etc/systemd/system/tt2ig-bot.service
sudo systemctl daemon-reload
sudo systemctl enable --now tt2ig-bot
sudo journalctl -u tt2ig-bot -f
\`\`\`
`;

  return [
    {
      path: 'main.py',
      language: 'python',
      title: 'Pipeline End-to-End Runner',
      description: 'Orkestrasi scan multi-profil, SQLite dedup, jeda tepat 20 detik, safe delete, CLI/loop/status/bot.',
      content: mainPy,
    },
    {
      path: 'downloader.py',
      language: 'python',
      title: 'Multi-Profile Downloader & SQLite',
      description: 'Simpan metadata (id, author, caption, url, path) ke SQLite dan normalisasi FFmpeg 9:16 opsional.',
      content: downloaderPy,
    },
    {
      path: 'uploader.py',
      language: 'python',
      title: 'Reels Uploader (Graph API + VNC)',
      description: 'Prioritaskan Meta Graph API (resumable/URL + backoff retry) dengan fallback sesi VNC Playwright.',
      content: uploaderPy,
    },
    {
      path: 'ecosystem.config.cjs',
      language: 'text',
      title: 'Konfigurasi PM2',
      description: 'Menjalankan pipeline --loop dan bot Telegram via PM2.',
      content: ecosystemCjs,
    },
    {
      path: 'bot.py',
      language: 'python',
      title: 'Telegram Bot & Loop Controller',
      description: 'Mengatur perintah Telegram (/vnc, /stopvnc, /pipeline, /pstatus), cookies, scan, watermark, dan logs.',
      content: botPy,
    },
    {
      path: 'instagram_uploader.py',
      language: 'python',
      title: 'Playwright Chromium Uploader',
      description: 'Support UI Instagram Web 2026 (Creator/Personal), isi caption, konfirmasi upload, dan screenshot error.',
      content: igPy,
    },
    {
      path: 'vnc_manager.py',
      language: 'python',
      title: 'noVNC Browser Controller',
      description: 'Membuka Chromium asli di atas Xvfb + x11vnc + noVNC web link dengan password sekali pakai.',
      content: vncManagerPy,
    },
    {
      path: 'setup_vnc.sh',
      language: 'bash',
      title: 'Installer Paket VNC',
      description: 'Memasang xvfb, x11vnc, novnc, websockify, dan fluxbox di VPS Ubuntu/Debian.',
      content: setupVncSh,
    },
    {
      path: 'tiktok_service.py',
      language: 'python',
      title: 'TikTok Downloader & Watermark',
      description: 'Scan profil, download 1 MP4 via yt-dlp, dan tambah watermark transparan di tengah via FFmpeg.',
      content: tiktokPy,
    },
    {
      path: 'storage.py',
      language: 'python',
      title: 'State, Cookies & Safe Auto-Delete',
      description: 'Simpan riwayat upload anti-duplikat, validasi cookies JSON/Netscape, dan hapus file video aman.',
      content: storagePy,
    },
    {
      path: 'config.py',
      language: 'python',
      title: 'Konfigurasi & Rotating Logger',
      description: 'Memuat variabel .env termasuk pengaturan watermark dan log aktivitas.',
      content: configPy,
    },
    {
      path: 'requirements.txt',
      language: 'text',
      title: 'Dependensi Python',
      description: 'Daftar package Python yang dibutuhkan di VPS.',
      content: requirementsTxt,
    },
    {
      path: 'setup_vps.sh',
      language: 'bash',
      title: 'Script Installer VPS',
      description: 'Instalasi otomatis Python venv, Playwright Chromium, ffmpeg, fonts-dejavu-core, dan folder runtime.',
      content: setupSh,
    },
    {
      path: 'tt2ig-bot.service',
      language: 'ini',
      title: 'Systemd Service',
      description: 'Menjalankan bot 24/7 di background dengan auto-restart dan batas memori.',
      content: systemdUnit,
    },
    {
      path: '.env.example',
      language: 'text',
      title: 'Template Environment (.env)',
      description: 'Placeholder aman tanpa token hardcoded untuk diedit di VPS.',
      content: envExample,
    },
    {
      path: 'README.md',
      language: 'markdown',
      title: 'Panduan Deploy',
      description: 'Dokumentasi instalasi VPS dan perintah bot Telegram.',
      content: readmeMd,
    },
  ];
}
