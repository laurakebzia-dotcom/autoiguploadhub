import React from 'react';
import { ExternalLink } from 'lucide-react';

const STEPS = [
  {
    num: '01',
    title: 'Kirim Kode di Telegram',
    body: 'Tulis atau tempel komponen React/TSX Remotion langsung di chat bot (teks biasa, blok kode ```tsx, atau upload file .tsx). Gunakan /spec untuk mengatur ukuran, FPS, dan jumlah frame.',
  },
  {
    num: '02',
    title: 'Validasi Keamanan Otomatis',
    body: 'validator.mjs memeriksa kode sebelum menyentuh proses bundling. Hanya import "react" dan "remotion" yang diizinkan; akses fs, child_process, process, eval, dan request jaringan diblokir otomatis.',
  },
  {
    num: '03',
    title: 'Bundle & Render di Remotion v4',
    body: 'renderer.mjs membuat folder kerja terisolasi jobs/<uuid>/, lalu menjalankan API resmi Remotion v4: bundle() → selectComposition() → renderMedia() ke format MP4 H.264 (yuv420p).',
  },
  {
    num: '04',
    title: 'Kirim Video & Cleanup',
    body: 'Progres persentase diperbarui di pesan Telegram. Begitu selesai, video dikirim lewat replyWithVideo() dan folder sementara langsung dihapus untuk menjaga ruang disk VPS.',
  },
];

export const GuideTab: React.FC = () => {
  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Arsitektur &amp; Panduan Deploy
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Alur lengkap menghubungkan bot Telegram ke repositori resmi Remotion v4 di VPS Linux Ubuntu/Debian.
          </p>
        </div>
        <a
          href="https://github.com/remotion-dev/remotion"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0B84F3] hover:underline whitespace-nowrap shrink-0"
        >
          github.com/remotion-dev/remotion
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* 4-Step Pipeline */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {STEPS.map((step) => (
          <div key={step.num} className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
            <div className="text-xs font-mono font-semibold text-[#0B84F3] tabular-nums">
              {step.num}.
            </div>
            <h2 className="text-sm font-semibold text-slate-900">{step.title}</h2>
            <p className="text-xs text-slate-600 leading-relaxed">{step.body}</p>
          </div>
        ))}
      </div>

      {/* Install & Run Commands */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Pasang &amp; Jalankan di VPS</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Unduh paket dari tab <strong>Paket VPS</strong>, ekstrak ke VPS Ubuntu/Debian Anda, lalu jalankan perintah berikut:
          </p>
          <pre className="p-4 rounded-lg bg-[#0F172A] text-slate-100 font-mono text-xs leading-relaxed overflow-x-auto code-scroll">
{`unzip remotion-telegram-bot.zip
cd remotion-telegram-bot
chmod +x setup_vps.sh && ./setup_vps.sh

# Isi TELEGRAM_BOT_TOKEN dan ALLOWED_ADMIN_IDS
nano /opt/remotion-telegram-bot/.env

# Jalankan 24/7 dengan PM2
cd /opt/remotion-telegram-bot
pm2 start ecosystem.config.cjs
pm2 save
pm2 logs remotion-telegram-bot`}
          </pre>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Kebutuhan VPS &amp; Perintah Bot</h2>
          <dl className="space-y-3 text-xs">
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2.5">
              <dt className="text-slate-500">Minimum RAM</dt>
              <dd className="font-medium text-slate-900 tabular-nums">2 GB (disarankan 4 GB)</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2.5">
              <dt className="text-slate-500">Node.js</dt>
              <dd className="font-medium text-slate-900 tabular-nums">18.18+ (script install v20)</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2.5">
              <dt className="text-slate-500">Dependensi Sistem</dt>
              <dd className="font-medium text-slate-900 text-right">Chromium libs &amp; FFmpeg</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-slate-100 pb-2.5">
              <dt className="text-slate-500">Output Default</dt>
              <dd className="font-medium text-slate-900 tabular-nums">MP4 H.264 · yuv420p</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Perintah Telegram</dt>
              <dd className="font-mono text-slate-800 text-right">
                /start · /template · /spec · /status · /myid
              </dd>
            </div>
          </dl>
          <p className="text-xs text-slate-500 leading-relaxed pt-2 border-t border-slate-200">
            Selalu isi <code className="font-mono text-slate-700">ALLOWED_ADMIN_IDS</code> pada file <code className="font-mono text-slate-700">.env</code> agar hanya akun Telegram Anda yang diizinkan menjalankan render.
          </p>
        </div>
      </div>
    </div>
  );
};
