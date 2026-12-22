import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Download,
  FolderX,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  ScanSearch,
  Send,
  Upload,
} from 'lucide-react';
import { AppTab, BotConfig, CookieValidationResult } from '../types/bot';

interface OverviewTabProps {
  config: BotConfig;
  cookieStatus: CookieValidationResult | null;
  onNavigate: (tab: AppTab) => void;
  onDownloadZip: () => void;
}

interface SimItem {
  id: string;
  sizeMb: number;
  status: 'antri' | 'download' | 'upload' | 'hapus' | 'selesai';
}

const INITIAL_QUEUE: SimItem[] = [
  { id: '7451982014412031234', sizeMb: 12.4, status: 'antri' },
  { id: '7451982098761230456', sizeMb: 9.8, status: 'antri' },
  { id: '7451982173345098123', sizeMb: 15.1, status: 'antri' },
  { id: '7451982256678912345', sizeMb: 11.2, status: 'antri' },
];

const PIPELINE_STEPS = [
  {
    num: '01',
    title: 'Scan Profile TikTok',
    desc: 'Membaca URL profil melalui yt-dlp tanpa mengunduh video untuk menghitung total video dan ID unik.',
    icon: ScanSearch,
  },
  {
    num: '02',
    title: 'Download 1 Video',
    desc: 'Hanya mengunduh 1 file MP4 ke folder temp_videos/ pada setiap siklus agar kapasitas disk VPS tetap hemat.',
    icon: Download,
  },
  {
    num: '03',
    title: 'Upload Playwright Chromium',
    desc: 'Membuka Instagram Web headless dengan cookies login, melampirkan video, dan mengisi caption otomatis.',
    icon: Upload,
  },
  {
    num: '04',
    title: 'Hapus File Video',
    desc: 'Setelah konfirmasi upload sukses diterima, file MP4 langsung dihapus dari penyimpanan VPS.',
    icon: FolderX,
  },
  {
    num: '05',
    title: 'Lapor ke Telegram',
    desc: 'Mengirim ringkasan progres, sisa disk VPS, atau screenshot error ke ID Telegram admin.',
    icon: Send,
  },
  {
    num: '06',
    title: 'Loop Otomatis',
    desc: 'Menunggu jeda aman lalu berpindah ke video berikutnya sampai seluruh video di profil terupload.',
    icon: Repeat,
  },
];

export function OverviewTab({ config, cookieStatus, onNavigate, onDownloadZip }: OverviewTabProps) {
  const [simRunning, setSimRunning] = useState(false);
  const [simItems, setSimItems] = useState<SimItem[]>(INITIAL_QUEUE);
  const [simDiskMb, setSimDiskMb] = useState(0);
  const [simLogs, setSimLogs] = useState<string[]>([
    'Siap menjalankan simulasi alur lokal (tidak mengirim ke Instagram asli).',
  ]);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [activeStep, setActiveStep] = useState<'download' | 'upload' | 'hapus' | null>(null);
  const timerRef = useRef<number | null>(null);

  const uploadedCount = simItems.filter((item) => item.status === 'selesai').length;
  const totalCount = simItems.length;

  useEffect(() => {
    if (!simRunning) {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      return;
    }

    const nextIdx = activeIndex === -1 ? simItems.findIndex((i) => i.status !== 'selesai') : activeIndex;

    if (nextIdx === -1) {
      setSimRunning(false);
      setActiveIndex(-1);
      setActiveStep(null);
      setSimLogs((prev) => [
        ...prev.slice(-8),
        `Loop selesai · ${totalCount}/${totalCount} video terupload · Folder temp: 0.0 MB.`,
      ]);
      return;
    }

    const currentItem = simItems[nextIdx];
    const currentStep = activeStep ?? 'download';

    timerRef.current = window.setTimeout(() => {
      if (currentStep === 'download') {
        setSimItems((prev) =>
          prev.map((it, i) => (i === nextIdx ? { ...it, status: 'download' } : it))
        );
        setSimDiskMb(currentItem.sizeMb);
        setSimLogs((prev) => [
          ...prev.slice(-8),
          `[${nextIdx + 1}/${totalCount}] Download TikTok ${currentItem.id} (${currentItem.sizeMb.toFixed(1)} MB) ke temp_videos/.`,
        ]);
        setActiveIndex(nextIdx);
        setActiveStep('upload');
      } else if (currentStep === 'upload') {
        setSimItems((prev) =>
          prev.map((it, i) => (i === nextIdx ? { ...it, status: 'upload' } : it))
        );
        setSimLogs((prev) => [
          ...prev.slice(-8),
          `[${nextIdx + 1}/${totalCount}] Upload Chromium Playwright · caption "${config.caption || '#fyp #viral #hijab'}".`,
        ]);
        setActiveStep('hapus');
      } else if (currentStep === 'hapus') {
        setSimItems((prev) =>
          prev.map((it, i) => (i === nextIdx ? { ...it, status: 'selesai' } : it))
        );
        setSimDiskMb(0);
        setSimLogs((prev) => [
          ...prev.slice(-8),
          `[${nextIdx + 1}/${totalCount}] Upload sukses · File temp dihapus · Report dikirim ke Telegram.`,
        ]);
        setActiveIndex(-1);
        setActiveStep(null);
      }
    }, 950);

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [simRunning, activeIndex, activeStep, simItems, totalCount, config.caption]);

  const handleResetSim = () => {
    setSimRunning(false);
    setActiveIndex(-1);
    setActiveStep(null);
    setSimDiskMb(0);
    setSimItems(INITIAL_QUEUE);
    setSimLogs(['Simulasi direset. Tekan Jalankan Simulasi untuk melihat alur per video.']);
  };

  const readinessItems = [
    {
      label: 'Token Bot Telegram',
      ready: Boolean(config.telegramBotToken.trim()),
      note: config.telegramBotToken.trim() ? 'Terisi di sesi lokal' : 'Belum diisi',
      tab: 'konfigurasi' as AppTab,
    },
    {
      label: 'Cookies Login Instagram',
      ready: Boolean(cookieStatus?.valid),
      note: cookieStatus?.valid
        ? `${cookieStatus.instagramCount} cookie valid`
        : 'Belum divalidasi',
      tab: 'konfigurasi' as AppTab,
    },
    {
      label: 'Link Profile TikTok',
      ready: Boolean(config.tiktokProfileUrl.trim()),
      note: config.tiktokProfileUrl.trim() || 'Atur di form atau lewat Telegram',
      tab: 'konfigurasi' as AppTab,
    },
    {
      label: 'Caption Default',
      ready: Boolean(config.caption.trim()),
      note: config.caption.trim() || '#fyp #viral #hijab',
      tab: 'konfigurasi' as AppTab,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Intro heading */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-medium text-slate-500">
            Python 3.11+ · Playwright Chromium · yt-dlp · python-telegram-bot
          </p>
          <h2 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900">
            Bot VPS Auto Download TikTok &amp; Upload Instagram
          </h2>
          <p className="text-sm lg:text-[15px] leading-relaxed text-slate-600">
            Paket script siap deploy ke VPS Ubuntu/Debian dengan alur satu video per siklus agar penyimpanan tetap lega. Semua perintah mulai dari input cookies, link profil TikTok, start/stop loop, report progres, hingga error logs dikendalikan penuh lewat Bot Telegram.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onDownloadZip}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Download Paket VPS
          </button>
          <button
            type="button"
            onClick={() => onNavigate('konfigurasi')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Atur Konfigurasi
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Readiness checklist strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden">
        {readinessItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onNavigate(item.tab)}
            className="p-5 text-left hover:bg-slate-50 transition-colors flex flex-col justify-between gap-2 cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">{item.label}</span>
              <span
                className={`text-xs font-medium ${
                  item.ready ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {item.ready ? 'Siap' : 'Perlu cek'}
              </span>
            </div>
            <p className="text-sm font-medium text-slate-900 truncate tabular-nums">
              {item.note}
            </p>
          </button>
        ))}
      </section>

      {/* 6-step architecture grid */}
      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Alur Otomatisasi 6 Tahap</h3>
            <p className="text-sm text-slate-500">
              Dijalankan berulang untuk setiap video yang belum tercatat di data/state.json.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 whitespace-nowrap tabular-nums">
            Jeda: {config.delaySeconds}d · Max retry: {config.maxRetries}x
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {PIPELINE_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-medium text-slate-400 tabular-nums">
                    {step.num}
                  </span>
                  <Icon className="w-4 h-4 text-slate-500" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-[15px] font-semibold text-slate-900">{step.title}</h4>
                  <p className="text-sm text-slate-600 leading-relaxed">{step.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Interactive dry-run loop simulation */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 lg:p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Simulasi Alur Loop (Dry-Run Lokal)
            </h3>
            <p className="text-sm text-slate-500">
              Uji gambaran siklus download 1 video → upload Playwright → hapus file sebelum deploy ke VPS.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (uploadedCount === totalCount) handleResetSim();
                setSimRunning((v) => !v);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {simRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {simRunning ? 'Jeda' : uploadedCount === totalCount ? 'Ulang Simulasi' : 'Jalankan Simulasi'}
            </button>
            <button
              type="button"
              onClick={handleResetSim}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Queue table */}
          <div className="lg:col-span-7 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">Video ID TikTok</th>
                  <th className="py-3 px-4 text-right">Ukuran</th>
                  <th className="py-3 px-5">Tahap Siklus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {simItems.map((item) => {
                  const statusLabel =
                    item.status === 'antri'
                      ? 'Menunggu giliran'
                      : item.status === 'download'
                        ? 'Sedang download ke temp'
                        : item.status === 'upload'
                          ? 'Upload via Playwright'
                          : 'Terupload & file dihapus';
                  const statusColor =
                    item.status === 'selesai'
                      ? 'text-emerald-700'
                      : item.status === 'download' || item.status === 'upload'
                        ? 'text-[#1D4ED8]'
                        : 'text-slate-500';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-5 font-mono text-xs text-slate-800 tabular-nums">
                        {item.id}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {item.status === 'selesai' ? '0.0 MB' : `${item.sizeMb.toFixed(1)} MB`}
                      </td>
                      <td className={`py-3 px-5 text-xs font-medium ${statusColor}`}>
                        <span className="inline-flex items-center gap-1.5">
                          {item.status === 'selesai' && <Check className="w-3.5 h-3.5" />}
                          {statusLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
              <span>
                Progres: <strong className="text-slate-900">{uploadedCount}/{totalCount}</strong> video selesai
              </span>
              <span>
                Pemakaian folder temp_videos/: <strong className="text-slate-900">{simDiskMb.toFixed(1)} MB</strong>
              </span>
            </div>
          </div>

          {/* Log output */}
          <div className="lg:col-span-5 bg-[#0F172A] text-slate-200 p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-medium text-slate-300">Ringkasan Log Simulasi</span>
              <span className="font-mono tabular-nums">{simLogs.length} baris</span>
            </div>
            <div className="code-scroll font-mono text-xs leading-6 space-y-1 max-h-56 overflow-y-auto pr-1">
              {simLogs.map((line, idx) => (
                <div key={idx} className="text-slate-200">
                  {line}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
