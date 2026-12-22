import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  BotConfig,
  CookieValidationResult,
  TelegramBotInfo,
  TikTokCheckResult,
} from '../types/bot';
import { isValidTikTokProfileUrl, maskCookieValue } from '../lib/cookieParser';

interface ConfigTabProps {
  config: BotConfig;
  onChangeConfig: (patch: Partial<BotConfig>) => void;
  rawCookies: string;
  onChangeRawCookies: (val: string) => void;
  cookieResult: CookieValidationResult | null;
}

const CAPTION_PRESETS = [
  '#fyp #viral #hijab',
  '#fyp #viral #hijab #ootdhijab #hijabstyle',
  '#fyp #viral #hijab #reelsindonesia',
];

export function ConfigTab({
  config,
  onChangeConfig,
  rawCookies,
  onChangeRawCookies,
  cookieResult,
}: ConfigTabProps) {
  const [showToken, setShowToken] = useState(false);
  const [tgChecking, setTgChecking] = useState(false);
  const [tgInfo, setTgInfo] = useState<TelegramBotInfo | null>(null);

  const [ttChecking, setTtChecking] = useState(false);
  const [ttInfo, setTtInfo] = useState<TikTokCheckResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleVerifyTelegram = async () => {
    const token = config.telegramBotToken.trim();
    if (!token) {
      setTgInfo({ ok: false, error: 'Masukkan token dari @BotFather terlebih dahulu.' });
      return;
    }
    setTgChecking(true);
    setTgInfo(null);
    try {
      const resp = await fetch('/api/telegram/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await resp.json()) as TelegramBotInfo;
      setTgInfo(data);
    } catch {
      setTgInfo({ ok: false, error: 'Gagal menghubungi server verifikasi.' });
    } finally {
      setTgChecking(false);
    }
  };

  const handleCheckTikTok = async () => {
    const localCheck = isValidTikTokProfileUrl(config.tiktokProfileUrl);
    if (!localCheck.valid) {
      setTtInfo({ ok: false, error: localCheck.reason });
      return;
    }
    setTtChecking(true);
    setTtInfo(null);
    try {
      const resp = await fetch('/api/tiktok/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: localCheck.normalized }),
      });
      const data = (await resp.json()) as TikTokCheckResult;
      if (data.ok && data.normalizedUrl) {
        onChangeConfig({ tiktokProfileUrl: data.normalizedUrl });
      }
      setTtInfo(data);
    } catch {
      setTtInfo({
        ok: true,
        username: localCheck.username,
        normalizedUrl: localCheck.normalized,
        reachable: undefined,
      });
    } finally {
      setTtChecking(false);
    }
  };

  const handleCookieFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      return;
    }
    const text = await file.text();
    onChangeRawCookies(text);
    event.target.value = '';
  };

  const handleDownloadNormalizedCookies = () => {
    if (!cookieResult?.valid || cookieResult.normalizedCookies.length === 0) return;
    const blob = new Blob([JSON.stringify(cookieResult.normalizedCookies, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ig_cookies.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      {/* Telegram & TikTok Core Settings */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            Pengaturan Bot Telegram &amp; Target TikTok
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Token dan cookies hanya diproses di browser kamu (atau diverifikasi sementara ke api.telegram.org tanpa disimpan di server).
          </p>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Telegram Bot Token */}
          <div className="space-y-2">
            <label htmlFor="tg-token" className="block text-sm font-medium text-slate-800">
              Token Bot Telegram (dari @BotFather)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  id="tg-token"
                  type={showToken ? 'text' : 'password'}
                  value={config.telegramBotToken}
                  onChange={(e) => {
                    onChangeConfig({ telegramBotToken: e.target.value });
                    setTgInfo(null);
                  }}
                  placeholder="1234567890:AAHxxxxxxxxxxxxxxxxxxxxxxxx"
                  autoComplete="off"
                  className="w-full h-10 pl-3 pr-10 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? 'Sembunyikan token' : 'Tampilkan token'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={handleVerifyTelegram}
                disabled={tgChecking}
                className="inline-flex items-center gap-2 px-4 h-10 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {tgChecking && <Loader2 className="w-4 h-4 animate-spin" />}
                Cek Token
              </button>
            </div>
            {tgInfo && (
              <p
                className={`text-xs flex items-start gap-1.5 ${
                  tgInfo.ok ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {tgInfo.ok ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>
                      Terhubung ke bot <strong>@{tgInfo.username}</strong> ({tgInfo.firstName}, ID {tgInfo.id}).
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>{tgInfo.error}</span>
                  </>
                )}
              </p>
            )}
            <p className="text-xs text-slate-500">
              Demi keamanan, token tidak pernah ditulis ke kode publik atau .env.example. Jika token pernah dibagikan di chat, lakukan /revoke di @BotFather.
            </p>
          </div>

          {/* Admin Telegram IDs */}
          <div className="space-y-2">
            <label htmlFor="admin-ids" className="block text-sm font-medium text-slate-800">
              ID Telegram Admin (ALLOWED_ADMIN_IDS)
            </label>
            <input
              id="admin-ids"
              type="text"
              value={config.adminUserIds}
              onChange={(e) => onChangeConfig({ adminUserIds: e.target.value })}
              placeholder="Contoh: 123456789 (pisahkan dengan koma jika lebih dari 1)"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
            <p className="text-xs text-slate-500">
              Hanya ID ini yang boleh input cookies, menjalankan loop, dan membaca error logs. Kirim perintah <code className="font-mono text-slate-700">/myid</code> ke bot setelah aktif untuk melihat ID angka kamu.
            </p>
          </div>

          {/* TikTok Profile URL */}
          <div className="space-y-2">
            <label htmlFor="tiktok-url" className="block text-sm font-medium text-slate-800">
              Link Profile TikTok Target
            </label>
            <div className="flex gap-2">
              <input
                id="tiktok-url"
                type="url"
                value={config.tiktokProfileUrl}
                onChange={(e) => {
                  onChangeConfig({ tiktokProfileUrl: e.target.value });
                  setTtInfo(null);
                }}
                placeholder="https://www.tiktok.com/@namaprofil"
                className="flex-1 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
              <button
                type="button"
                onClick={handleCheckTikTok}
                disabled={ttChecking}
                className="inline-flex items-center gap-2 px-4 h-10 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {ttChecking && <Loader2 className="w-4 h-4 animate-spin" />}
                Cek URL
              </button>
            </div>
            {ttInfo && (
              <p
                className={`text-xs flex items-start gap-1.5 ${
                  ttInfo.ok ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {ttInfo.ok ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>
                      Format valid untuk <strong>@{ttInfo.username}</strong>
                      {ttInfo.reachable === true && ' · Profil dapat diakses.'}
                      {ttInfo.reachable === false && ' · Server tidak bisa memeriksa status langsung (tetap bisa discan oleh yt-dlp di VPS).'}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>{ttInfo.error}</span>
                  </>
                )}
              </p>
            )}
          </div>

          {/* Caption Instagram */}
          <div className="space-y-2">
            <label htmlFor="ig-caption" className="block text-sm font-medium text-slate-800">
              Caption Upload Instagram
            </label>
            <input
              id="ig-caption"
              type="text"
              value={config.caption}
              onChange={(e) => onChangeConfig({ caption: e.target.value })}
              placeholder="#fyp #viral #hijab"
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span>Preset cepat:</span>
              {CAPTION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeConfig({ caption: preset })}
                  className="text-[#1D4ED8] hover:underline cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Watermark Tengah Video */}
          <div className="lg:col-span-2 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-5 items-end">
            <div className="md:col-span-6 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="wm-text" className="block text-sm font-medium text-slate-800">
                  Watermark Tengah Video (FFmpeg)
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.watermarkEnabled}
                    onChange={(e) => onChangeConfig({ watermarkEnabled: e.target.checked })}
                    className="w-4 h-4 accent-[#1D4ED8] rounded"
                  />
                  Aktifkan watermark
                </label>
              </div>
              <input
                id="wm-text"
                type="text"
                disabled={!config.watermarkEnabled}
                value={config.watermarkText}
                onChange={(e) => onChangeConfig({ watermarkText: e.target.value })}
                placeholder="tele@cari_pcr_online"
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>
            <div className="md:col-span-3 space-y-2">
              <label htmlFor="wm-opacity" className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Transparansi</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {Math.round(config.watermarkOpacity * 100)}%
                </span>
              </label>
              <input
                id="wm-opacity"
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                disabled={!config.watermarkEnabled}
                value={config.watermarkOpacity}
                onChange={(e) => onChangeConfig({ watermarkOpacity: Number(e.target.value) })}
                className="w-full h-10 accent-[#1D4ED8]"
              />
            </div>
            <div className="md:col-span-3 h-10 px-3 rounded-lg bg-[#0F172A] flex items-center justify-center overflow-hidden">
              <span
                className="font-sans text-xs font-bold tracking-wide text-white whitespace-nowrap select-none"
                style={{ opacity: config.watermarkEnabled ? config.watermarkOpacity : 0 }}
              >
                {config.watermarkText || 'tele@cari_pcr_online'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Loop & VPS Runtime Parameters */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            Parameter Loop &amp; Playwright VPS
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Atur jeda aman antar upload, percobaan ulang otomatis, dan perilaku Chromium headless di VPS.
          </p>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="space-y-1.5">
            <label htmlFor="delay-sec" className="block text-xs font-medium text-slate-600">
              Jeda antar upload (detik)
            </label>
            <input
              id="delay-sec"
              type="number"
              min={10}
              max={3600}
              value={config.delaySeconds}
              onChange={(e) =>
                onChangeConfig({ delaySeconds: Math.max(10, Number(e.target.value) || 60) })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="max-retries" className="block text-xs font-medium text-slate-600">
              Maksimal retry per video
            </label>
            <input
              id="max-retries"
              type="number"
              min={1}
              max={5}
              value={config.maxRetries}
              onChange={(e) =>
                onChangeConfig({ maxRetries: Math.max(1, Math.min(5, Number(e.target.value) || 2)) })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="max-per-run" className="block text-xs font-medium text-slate-600">
              Batas video per sesi (0 = semua)
            </label>
            <input
              id="max-per-run"
              type="number"
              min={0}
              max={1000}
              value={config.maxVideosPerRun}
              onChange={(e) =>
                onChangeConfig({ maxVideosPerRun: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="vps-path" className="block text-xs font-medium text-slate-600">
              Folder install di VPS
            </label>
            <input
              id="vps-path"
              type="text"
              value={config.vpsInstallPath}
              onChange={(e) => onChangeConfig({ vpsInstallPath: e.target.value })}
              placeholder="/opt/tikgram-bot"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
            />
          </div>
        </div>

        <div className="px-6 pb-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-t border-slate-100 pt-5">
          {[
            {
              key: 'autoDelete' as const,
              title: 'Hapus video setelah upload',
              desc: 'Menghapus MP4 di temp_videos/ otomatis',
            },
            {
              key: 'headless' as const,
              title: 'Mode headless Chromium',
              desc: 'Wajib aktif di VPS tanpa desktop GUI',
            },
            {
              key: 'skipExisting' as const,
              title: 'Lewati video terupload',
              desc: 'Cegah upload duplikat memakai state.json',
            },
            {
              key: 'includeErrorScreenshot' as const,
              title: 'Kirim screenshot error',
              desc: 'Lampirkan tangkapan layar Playwright ke Telegram',
            },
          ].map((opt) => (
            <label
              key={opt.key}
              className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={config[opt.key]}
                onChange={(e) => onChangeConfig({ [opt.key]: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-[#1D4ED8] rounded"
              />
              <span className="space-y-0.5">
                <span className="block text-sm font-medium text-slate-900">{opt.title}</span>
                <span className="block text-xs text-slate-500">{opt.desc}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      {/* Instagram Cookies Validator & Normalizer */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Validator &amp; Konverter Cookies Instagram (Playwright)
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Tempel cookies format JSON (Cookie-Editor / EditThisCookie) atau Netscape <code className="font-mono">cookies.txt</code> untuk mengecek validitas sesi sebelum dikirim ke bot Telegram.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt"
              onChange={handleCookieFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Pilih File
            </button>
            <button
              type="button"
              onClick={handleDownloadNormalizedCookies}
              disabled={!cookieResult?.valid}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export ig_cookies.json
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <textarea
            rows={6}
            value={rawCookies}
            onChange={(e) => onChangeRawCookies(e.target.value)}
            placeholder='[{"name": "sessionid", "value": "...", "domain": ".instagram.com", "path": "/", "secure": true, "httpOnly": true, "sameSite": "Lax"}]'
            spellCheck={false}
            className="w-full p-3 text-xs font-mono leading-5 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
          />

          {cookieResult && rawCookies.trim() && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm border border-slate-200 rounded-lg p-4 bg-slate-50/70">
                <div>
                  <span className="block text-xs text-slate-500">Status Validasi</span>
                  <span
                    className={`font-semibold inline-flex items-center gap-1.5 mt-0.5 ${
                      cookieResult.valid ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {cookieResult.valid ? (
                      <ShieldCheck className="w-4 h-4" />
                    ) : (
                      <AlertCircle className="w-4 h-4" />
                    )}
                    {cookieResult.valid ? 'Siap dipakai Playwright' : 'Belum valid'}
                  </span>
                </div>
                <div>
                  <span className="block text-xs text-slate-500">Format &amp; Jumlah Cookie IG</span>
                  <span className="font-mono font-medium text-slate-900 mt-0.5 block tabular-nums">
                    {cookieResult.format.toUpperCase()} · {cookieResult.instagramCount} / {cookieResult.totalCount}
                  </span>
                </div>
                <div>
                  <span className="block text-xs text-slate-500">Masa Aktif sessionid</span>
                  <span
                    className={`font-medium mt-0.5 block ${
                      cookieResult.sessionExpired ? 'text-red-700' : 'text-slate-900'
                    }`}
                  >
                    {cookieResult.sessionExpiry || 'Sesi (mengikuti browser)'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
                {(['sessionid', 'csrftoken', 'ds_user_id'] as const).map((key) => {
                  const found = cookieResult.requiredFound[key];
                  return (
                    <span
                      key={key}
                      className={`inline-flex items-center gap-1.5 font-mono ${
                        found ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {found ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                      {key}: {found ? 'ada' : 'tidak ada'}
                    </span>
                  );
                })}
              </div>

              {cookieResult.errors.length > 0 && (
                <ul className="space-y-1 text-xs text-red-700">
                  {cookieResult.errors.map((err, i) => (
                    <li key={i}>• {err}</li>
                  ))}
                </ul>
              )}
              {cookieResult.warnings.length > 0 && (
                <ul className="space-y-1 text-xs text-amber-700">
                  {cookieResult.warnings.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              )}

              {cookieResult.normalizedCookies.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-500">
                        <th className="py-2.5 px-4 font-medium">Nama Cookie</th>
                        <th className="py-2.5 px-4 font-medium">Domain</th>
                        <th className="py-2.5 px-4 font-medium">Nilai (disensor)</th>
                        <th className="py-2.5 px-4 font-medium">SameSite</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {cookieResult.normalizedCookies.slice(0, 8).map((c) => (
                        <tr key={`${c.domain}-${c.name}`}>
                          <td className="py-2 px-4 text-slate-900">{c.name}</td>
                          <td className="py-2 px-4 text-slate-500">{c.domain}</td>
                          <td className="py-2 px-4 text-slate-500">{maskCookieValue(c.value)}</td>
                          <td className="py-2 px-4 text-slate-600">{c.sameSite}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {cookieResult.normalizedCookies.length > 8 && (
                    <div className="py-2 px-4 text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                      Menampilkan 8 dari {cookieResult.normalizedCookies.length} cookie Instagram.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
