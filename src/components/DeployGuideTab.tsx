import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { BotConfig } from '../types/bot';

interface DeployGuideTabProps {
  config: BotConfig;
}

function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="bg-[#0F172A] text-slate-100 rounded-lg px-4 py-3 flex items-start justify-between gap-3">
      <pre className="text-xs font-mono leading-relaxed overflow-x-auto flex-1 whitespace-pre">
        <code>{command}</code>
      </pre>
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white shrink-0 cursor-pointer"
      >
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
        {copied ? 'Disalin' : 'Salin'}
      </button>
    </div>
  );
}

export function DeployGuideTab({ config }: DeployGuideTabProps) {
  const installDir = (config.vpsInstallPath || '/opt/tikgram-bot').replace(/[^A-Za-z0-9/_-]/g, '') || '/opt/tikgram-bot';

  const steps = [
    {
      num: '01',
      title: 'Siapkan VPS & Spesifikasi Minimum',
      body: 'Gunakan Ubuntu 22.04 atau 24.04 dengan RAM minimal 2 GB (atau 1 GB + swap 2 GB) karena Chromium Playwright membutuhkan memori saat membuka Instagram Web.',
      command: `sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`,
    },
    {
      num: '02',
      title: 'Upload & Ekstrak Paket ZIP di VPS',
      body: 'Unduh file tikgram-vps-bot.zip dari menu File & Export, unggah ke VPS (via SCP/SFTP), lalu ekstrak.',
      command: `mkdir -p ~/tikgram-src && unzip tikgram-vps-bot.zip -d ~/tikgram-src && cd ~/tikgram-src`,
    },
    {
      num: '03',
      title: 'Jalankan Installer Otomatis',
      body: 'Script setup_vps.sh memasang Python venv, dependensi, Chromium headless, system libraries Playwright, dan ffmpeg.',
      command: `chmod +x setup_vps.sh && ./setup_vps.sh`,
    },
    {
      num: '04',
      title: 'Isi Token Bot & ID Admin di .env',
      body: 'Atur TELEGRAM_BOT_TOKEN dari @BotFather dan ALLOWED_ADMIN_IDS (angka ID akun Telegram kamu). Jika token pernah terbagikan di chat, regenerate lewat @BotFather (/revoke).',
      command: `nano ${installDir}/.env && chmod 600 ${installDir}/.env`,
    },
    {
      num: '05',
      title: 'Aktifkan Service 24/7 (Systemd)',
      body: 'Bot akan berjalan di background, otomatis restart jika crash atau VPS reboot.',
      command: `sudo cp ${installDir}/tt2ig-bot.service /etc/systemd/system/tt2ig-bot.service\nsudo systemctl daemon-reload\nsudo systemctl enable --now tt2ig-bot\nsudo journalctl -u tt2ig-bot -f`,
    },
    {
      num: '06',
      title: 'Export Cookies Login Instagram',
      body: 'Login ke instagram.com di browser Chrome/Edge laptop, gunakan ekstensi Cookie-Editor atau EditThisCookie untuk Export sebagai JSON. Lalu buka bot Telegram kamu, tekan Input Cookies (/setcookies), dan tempel JSON atau kirim file .json.',
      command: null,
    },
  ];

  const troubleshooting = [
    {
      problem: 'Error "Cookies Instagram tidak valid atau terkena checkpoint"',
      solution:
        'Instagram mendeteksi IP VPS baru atau sesi kedaluwarsa. Login ulang di browser, selesaikan verifikasi, lalu kirim cookies JSON terbaru lewat /setcookies di Telegram.',
    },
    {
      problem: 'Tombol "Next" atau "Share" tidak ditemukan',
      solution:
        'Instagram sesekali mengubah label UI Web. Periksa screenshot error yang otomatis dikirim bot ke perintah /errors untuk melihat posisi layar terakhir.',
    },
    {
      problem: 'yt-dlp gagal membaca daftar video TikTok',
      solution:
        'Pastikan akun TikTok bersifat publik dan perbarui yt-dlp secara berkala dengan perintah: ' +
        `${installDir}/.venv/bin/pip install -U yt-dlp`,
    },
    {
      problem: 'RAM VPS penuh saat upload video besar',
      solution:
        'Pastikan swap 2 GB aktif dan jangan jalankan dua proses upload bersamaan (bot.py sudah mengunci satu worker loop).',
    },
  ];

  return (
    <div className="space-y-8">
      <section className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        <div className="p-6">
          <h2 className="text-lg font-semibold text-slate-900">
            Panduan Deploy ke VPS Ubuntu / Debian
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Ikuti urutan ini dari awal sampai bot aktif menerima perintah di Telegram.
          </p>
        </div>

        {steps.map((step) => (
          <div key={step.num} className="p-6 space-y-3">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">
                {step.num}
              </span>
              <h3 className="text-[15px] font-semibold text-slate-900">
                {step.title}
              </h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed pl-7 max-w-3xl">
              {step.body}
            </p>
            {step.command && (
              <div className="pl-7">
                <CommandBlock command={step.command} />
              </div>
            )}
          </div>
        ))}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Pemecahan Masalah Umum (Troubleshooting)
          </h3>
        </div>
        <div className="divide-y divide-slate-100">
          {troubleshooting.map((item) => (
            <div key={item.problem} className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-6">
              <p className="lg:col-span-5 text-sm font-medium text-slate-900">
                {item.problem}
              </p>
              <p className="lg:col-span-7 text-sm text-slate-600 leading-relaxed">
                {item.solution}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
