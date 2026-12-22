import { useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  BookOpen,
  Code2,
  FolderArchive,
  MessageSquareCode,
  Settings2,
  Workflow,
} from 'lucide-react';
import { AppTab, BotConfig } from './types/bot';
import { validateInstagramCookies } from './lib/cookieParser';
import { buildEnvContent, generateVpsBotFiles } from './lib/vpsBotTemplates';
import { OverviewTab } from './components/OverviewTab';
import { ConfigTab } from './components/ConfigTab';
import { TelegramSimTab } from './components/TelegramSimTab';
import { CodeExportTab } from './components/CodeExportTab';
import { DeployGuideTab } from './components/DeployGuideTab';

const DEFAULT_CONFIG: BotConfig = {
  telegramBotToken: '',
  adminUserIds: '',
  tiktokProfileUrl: '',
  caption: '#fyp #viral #hijab',
  watermarkEnabled: true,
  watermarkText: 'tele@cari_pcr_online',
  watermarkOpacity: 0.3,
  delaySeconds: 60,
  maxRetries: 2,
  headless: true,
  autoDelete: true,
  vpsInstallPath: '/opt/tikgram-bot',
  uploadMode: 'reels_or_post',
  includeErrorScreenshot: true,
  skipExisting: true,
  maxVideosPerRun: 0,
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Workflow }> = [
  { id: 'alur', label: 'Alur & Simulasi', icon: Workflow },
  { id: 'konfigurasi', label: 'Konfigurasi', icon: Settings2 },
  { id: 'telegram', label: 'Bot Telegram', icon: MessageSquareCode },
  { id: 'kode', label: 'File & Export', icon: Code2 },
  { id: 'panduan', label: 'Panduan VPS', icon: BookOpen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('alur');
  const [config, setConfig] = useState<BotConfig>(DEFAULT_CONFIG);
  const [rawCookies, setRawCookies] = useState('');
  const [includeEnvInZip, setIncludeEnvInZip] = useState(false);
  const [includeCookiesInZip, setIncludeCookiesInZip] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const cookieResult = useMemo(
    () => (rawCookies.trim() ? validateInstagramCookies(rawCookies) : null),
    [rawCookies]
  );

  const generatedFiles = useMemo(() => generateVpsBotFiles(config), [config]);

  const handleUpdateConfig = (patch: Partial<BotConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2800);
  };

  const handleDownloadZip = async () => {
    setDownloadingZip(true);
    try {
      const zip = new JSZip();
      for (const file of generatedFiles) {
        zip.file(file.path, file.content, {
          unixPermissions: file.path.endsWith('.sh') ? '755' : '644',
        });
      }

      if (includeEnvInZip) {
        zip.file('.env', buildEnvContent(config, true), {
          unixPermissions: '600',
        });
      }

      if (includeCookiesInZip && cookieResult?.valid && cookieResult.normalizedCookies.length > 0) {
        zip.file(
          'data/ig_cookies.json',
          JSON.stringify(cookieResult.normalizedCookies, null, 2),
          { unixPermissions: '600' }
        );
      }

      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tikgram-vps-bot.zip';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Paket tikgram-vps-bot.zip berhasil diunduh.');
    } catch {
      showToast('Gagal membuat file ZIP. Coba unduh file satuan.');
    } finally {
      setDownloadingZip(false);
    }
  };

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F172A] flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('alur')}
          className="font-display text-base lg:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          TikGram VPS Bot
        </button>

        {/* Zone 2: Primary nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#1D4ED8] text-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={downloadingZip}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderArchive className="w-3.5 h-3.5" />
          {downloadingZip ? 'Menyiapkan...' : 'Download ZIP'}
        </button>
      </header>

      {/* Mobile horizontal nav */}
      <div className="md:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-1 overflow-x-auto">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Main content container */}
      <main className="flex-1 w-full max-w-[1240px] mx-auto px-4 lg:px-8 py-6 lg:py-8">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs text-slate-500">
            Workspace <span aria-hidden="true">/</span>{' '}
            <span className="text-slate-800 font-medium">{activeNav.label}</span>
          </p>
          {toast && (
            <span className="text-xs font-medium text-emerald-700" role="status">
              {toast}
            </span>
          )}
        </div>

        {activeTab === 'alur' && (
          <OverviewTab
            config={config}
            cookieStatus={cookieResult}
            onNavigate={setActiveTab}
            onDownloadZip={handleDownloadZip}
          />
        )}

        {activeTab === 'konfigurasi' && (
          <ConfigTab
            config={config}
            onChangeConfig={handleUpdateConfig}
            rawCookies={rawCookies}
            onChangeRawCookies={setRawCookies}
            cookieResult={cookieResult}
          />
        )}

        {activeTab === 'telegram' && (
          <TelegramSimTab config={config} cookieResult={cookieResult} />
        )}

        {activeTab === 'kode' && (
          <CodeExportTab
            files={generatedFiles}
            includeEnvInZip={includeEnvInZip}
            onToggleIncludeEnv={setIncludeEnvInZip}
            hasToken={Boolean(config.telegramBotToken.trim())}
            hasValidCookies={Boolean(cookieResult?.valid)}
            includeCookiesInZip={includeCookiesInZip}
            onToggleIncludeCookies={setIncludeCookiesInZip}
            onDownloadZip={handleDownloadZip}
            downloadingZip={downloadingZip}
          />
        )}

        {activeTab === 'panduan' && <DeployGuideTab config={config} />}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-[1240px] mx-auto px-4 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>TikGram VPS Bot</span>
          <span>Python 3.11+ · Playwright Chromium · yt-dlp · Telegram Bot</span>
        </div>
      </footer>
    </div>
  );
}
