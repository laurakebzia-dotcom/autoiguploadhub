import { useEffect, useRef, useState } from 'react';
import { Send } from 'lucide-react';
import { BotConfig, CookieValidationResult } from '../types/bot';

interface TelegramSimTabProps {
  config: BotConfig;
  cookieResult: CookieValidationResult | null;
}

interface ChatMessage {
  id: number;
  sender: 'bot' | 'user';
  text: string;
  time: string;
  withButtons?: boolean;
}

function nowTime(): string {
  return new Date().toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

const COMMAND_DOCS = [
  { cmd: '/start', desc: 'Tampilkan menu utama dan tombol kontrol inline' },
  { cmd: '/vnc', desc: 'Buka browser Chromium via link noVNC + password sementara' },
  { cmd: '/stopvnc', desc: 'Tutup link VNC dan simpan sesi login ke data/ig_profile/' },
  { cmd: '/login', desc: 'Login Instagram langsung di Chromium dengan screenshot per tahap' },
  { cmd: '/cek', desc: 'Ambil screenshot terbaru dari sesi /login yang sedang terbuka' },
  { cmd: '/logout confirm', desc: 'Hapus profil browser tersimpan (data/ig_profile/)' },
  { cmd: '/setcookies', desc: 'Input cookies Instagram via teks JSON atau file .json / .txt' },
  { cmd: '/setprofile <url>', desc: 'Atur link profile TikTok target' },
  { cmd: '/setcaption <teks>', desc: 'Ubah caption upload (default #fyp #viral #hijab)' },
  { cmd: '/setwatermark <teks>', desc: 'Ubah watermark tengah video (default tele@cari_pcr_online, 30%)' },
  { cmd: '/setdelay <detik>', desc: 'Atur jeda antar upload (10 - 3600 detik)' },
  { cmd: '/scan', desc: 'Hitung jumlah total video di profile TikTok' },
  { cmd: '/run', desc: 'Mulai loop otomatis (Download 1 → Upload IG → Hapus file)' },
  { cmd: '/stop', desc: 'Hentikan loop secara aman' },
  { cmd: '/report', desc: 'Ringkasan total video, terupload, sisa antrian, dan disk VPS' },
  { cmd: '/logs', desc: 'Tampilkan 30 baris terakhir log aktivitas bot' },
  { cmd: '/errors', desc: 'Tampilkan daftar error dan screenshot Playwright terakhir' },
  { cmd: '/reset confirm', desc: 'Bersihkan riwayat video terupload dan file temp' },
  { cmd: '/myid', desc: 'Cek ID angka akun Telegram untuk whitelist admin' },
];

export function TelegramSimTab({ config, cookieResult }: TelegramSimTabProps) {
  const [simProfile, setSimProfile] = useState(
    config.tiktokProfileUrl || 'https://www.tiktok.com/@hijabstyle.id'
  );
  const [simCaption, setSimCaption] = useState(config.caption || '#fyp #viral #hijab');
  const [simCookiesReady, setSimCookiesReady] = useState(Boolean(cookieResult?.valid));
  const [simRunning, setSimRunning] = useState(false);
  const [waitingMode, setWaitingMode] = useState<'cookies' | 'profile' | 'caption' | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [scanTotal, setScanTotal] = useState(14);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      sender: 'bot',
      text:
        'TikGram VPS Bot\nAlur otomatis: Scan TikTok → Download 1 video → Upload IG (Playwright + Cookies) → Hapus video → Loop.\n\nPilih tombol di bawah atau ketik perintah:\n/setcookies · /setprofile · /setcaption · /scan · /run · /stop · /report · /logs · /errors',
      time: nowTime(),
      withButtons: true,
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const idCounter = useRef(2);

  useEffect(() => {
    setSimProfile(config.tiktokProfileUrl || 'https://www.tiktok.com/@hijabstyle.id');
  }, [config.tiktokProfileUrl]);

  useEffect(() => {
    setSimCaption(config.caption || '#fyp #viral #hijab');
  }, [config.caption]);

  useEffect(() => {
    setSimCookiesReady(Boolean(cookieResult?.valid));
  }, [cookieResult]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const pushMsg = (sender: 'bot' | 'user', text: string, withButtons = false) => {
    idCounter.current += 1;
    setMessages((prev) => [
      ...prev,
      { id: idCounter.current, sender, text, time: nowTime(), withButtons },
    ]);
  };

  const handleAction = (action: string) => {
    if (action === 'cookies') {
      pushMsg('user', '[Tombol] Input Cookies');
      setWaitingMode('cookies');
      pushMsg(
        'bot',
        'Kirimkan cookies Instagram sekarang:\n• Paste teks JSON (Cookie-Editor / EditThisCookie), atau\n• Upload file .json / .txt (format Netscape).\nKetik /cancel untuk membatalkan.'
      );
      return;
    }

    if (action === 'profile') {
      pushMsg('user', '[Tombol] Link TikTok');
      setWaitingMode('profile');
      pushMsg(
        'bot',
        'Kirim link profile TikTok (contoh: https://www.tiktok.com/@username).'
      );
      return;
    }

    if (action === 'caption') {
      pushMsg('user', '[Tombol] Ubah Caption');
      setWaitingMode('caption');
      pushMsg('bot', 'Kirim caption baru untuk upload Instagram (contoh: #fyp #viral #hijab).');
      return;
    }

    if (action === 'scan') {
      pushMsg('user', '/scan');
      pushMsg(
        'bot',
        `Hasil Scan TikTok (Simulasi)\nProfile: ${simProfile}\nTotal Video: ${scanTotal}\nSudah Terupload: ${uploadedCount}\nBelum Terupload: ${Math.max(0, scanTotal - uploadedCount)}`
      );
      return;
    }

    if (action === 'run') {
      pushMsg('user', '/run');
      if (!simCookiesReady) {
        pushMsg('bot', 'Cookies Instagram belum ada. Kirim dulu lewat /setcookies (atau tombol Input Cookies).');
        return;
      }
      setSimRunning(true);
      const nextNum = Math.min(scanTotal, uploadedCount + 1);
      setUploadedCount(nextNum);
      pushMsg(
        'bot',
        `Loop otomatis dimulai.\nDitemukan ${scanTotal} video total.\nCaption: ${simCaption}\n\n[${nextNum}/${scanTotal}] Upload berhasil\nID TikTok: 74519820${nextNum}1234 (11.4 MB)\nFile temp dihapus: Ya\nSisa disk: 18.42 GB`
      );
      return;
    }

    if (action === 'stop') {
      pushMsg('user', '/stop');
      if (!simRunning) {
        pushMsg('bot', 'Bot saat ini sedang berhenti.');
      } else {
        setSimRunning(false);
        pushMsg('bot', 'Perintah berhenti diterima. Loop dihentikan dengan aman.');
      }
      return;
    }

    if (action === 'report') {
      pushMsg('user', '/report');
      pushMsg(
        'bot',
        `Report TikGram VPS Bot\nStatus: ${simRunning ? 'Berjalan' : 'Berhenti'}\nCookies IG: ${simCookiesReady ? 'Tersedia' : 'Belum diatur'}\nProfile TikTok: ${simProfile}\nCaption: ${simCaption}\nJeda Upload: ${config.delaySeconds} detik\n\nTotal Video (Scan terakhir): ${scanTotal}\nSudah Terupload: ${uploadedCount}\nSisa Antrian: ${Math.max(0, scanTotal - uploadedCount)}\nSisa Disk VPS: 18.42 GB / 25.00 GB\nUkuran Folder Temp: 0.00 MB`
      );
      return;
    }

    if (action === 'errors') {
      pushMsg('user', '/errors');
      pushMsg(
        'bot',
        'Error Logs Terbaru\n2026-12-22 08:14:22 [ERROR] tikgram.instagram: Timeout menunggu tombol Next (percobaan 1/2) — retry otomatis berhasil.\n(Pada VPS asli, screenshot logs/last_error.png juga ikut dikirim jika ada kegagalan.)'
      );
      return;
    }

    if (action === 'logs') {
      pushMsg('user', '/logs');
      pushMsg(
        'bot',
        `30 Baris Log Terbaru\n2026-12-22 08:12:04 [INFO] tikgram.tiktok: Scan selesai: ${scanTotal} video ditemukan.\n2026-12-22 08:12:19 [INFO] tikgram.tiktok: Download selesai: 7451982011234.mp4 (11.40 MB)\n2026-12-22 08:13:02 [INFO] tikgram.instagram: Caption terisi: ${simCaption}\n2026-12-22 08:13:18 [INFO] tikgram.instagram: Video berhasil terupload ke Instagram!\n2026-12-22 08:13:18 [INFO] tikgram.storage: File video dihapus dari penyimpanan.`
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text) return;
    setInputText('');

    if (text === '/cancel') {
      setWaitingMode(null);
      pushMsg('user', text);
      pushMsg('bot', 'Input dibatalkan.');
      return;
    }

    if (waitingMode === 'cookies' && !text.startsWith('/')) {
      setWaitingMode(null);
      pushMsg('user', '[Data cookies dikirim]');
      const looksValid = text.includes('sessionid');
      setSimCookiesReady(looksValid);
      pushMsg(
        'bot',
        looksValid
          ? 'Cookies Instagram berhasil divalidasi & disimpan (chmod 600).'
          : 'Gagal: Cookie wajib "sessionid" tidak ditemukan. Pastikan sudah login Instagram sebelum export.'
      );
      return;
    }

    if (waitingMode === 'profile' && !text.startsWith('/')) {
      setWaitingMode(null);
      pushMsg('user', text);
      if (text.includes('tiktok.com/@')) {
        setSimProfile(text);
        setScanTotal(14);
        pushMsg('bot', `Link profile TikTok disimpan: ${text}`);
      } else {
        pushMsg('bot', 'Link tidak valid. Gunakan format https://www.tiktok.com/@username');
      }
      return;
    }

    if (waitingMode === 'caption' && !text.startsWith('/')) {
      setWaitingMode(null);
      pushMsg('user', text);
      setSimCaption(text);
      pushMsg('bot', `Caption tersimpan:\n${text}`);
      return;
    }

    if (text === '/start') {
      pushMsg('user', text);
      pushMsg(
        'bot',
        'TikGram VPS Bot\nPilih tombol di bawah untuk mengontrol bot VPS:',
        true
      );
    } else if (text.startsWith('/setprofile ')) {
      const url = text.slice('/setprofile '.length).trim();
      pushMsg('user', text);
      setSimProfile(url);
      pushMsg('bot', `Link profile TikTok disimpan: ${url}`);
    } else if (text.startsWith('/setcaption ')) {
      const cap = text.slice('/setcaption '.length).trim();
      pushMsg('user', text);
      setSimCaption(cap);
      pushMsg('bot', `Caption diperbarui:\n${cap}`);
    } else if (text === '/setcookies') {
      handleAction('cookies');
    } else if (text === '/scan') {
      handleAction('scan');
    } else if (text === '/run') {
      handleAction('run');
    } else if (text === '/stop') {
      handleAction('stop');
    } else if (text === '/report') {
      handleAction('report');
    } else if (text === '/errors') {
      handleAction('errors');
    } else if (text === '/logs') {
      handleAction('logs');
    } else if (text === '/reset confirm') {
      pushMsg('user', text);
      setUploadedCount(0);
      setSimRunning(false);
      pushMsg('bot', 'Riwayat upload berhasil direset dan file temp dibersihkan.');
    } else if (text === '/myid') {
      pushMsg('user', text);
      pushMsg('bot', `ID Telegram kamu: ${config.adminUserIds.split(',')[0]?.trim() || '123456789'}`);
    } else {
      pushMsg('user', text);
      pushMsg('bot', 'Perintah tidak dikenali. Ketik /start untuk melihat daftar tombol kontrol.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Interactive Telegram Chat Preview */}
      <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Preview Kontrol Bot Telegram
            </h2>
            <p className="text-xs text-slate-500">
              Simulasi lokal respons bot.py &amp; inline keyboard
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
            {simRunning ? 'Loop aktif' : 'Standby'}
          </span>
        </div>

        <div
          ref={scrollRef}
          className="bg-[#EEF2F6] p-4 space-y-3 h-[430px] overflow-y-auto"
        >
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-4 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap ${
                  msg.sender === 'user'
                    ? 'bg-[#1D4ED8] text-white'
                    : 'bg-white text-slate-900 border border-slate-200'
                }`}
              >
                {msg.text}
                <div
                  className={`text-[10px] mt-1 tabular-nums text-right ${
                    msg.sender === 'user' ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  {msg.time}
                </div>
              </div>

              {msg.withButtons && (
                <div className="mt-2 grid grid-cols-2 gap-1.5 w-full max-w-[360px]">
                  {[
                    { label: 'Input Cookies', action: 'cookies' },
                    { label: 'Link TikTok', action: 'profile' },
                    { label: 'Scan Video', action: 'scan' },
                    { label: 'Ubah Caption', action: 'caption' },
                    { label: 'Start Loop', action: 'run' },
                    { label: 'Stop Bot', action: 'stop' },
                    { label: 'Report Status', action: 'report' },
                    { label: 'Error Logs', action: 'errors' },
                    { label: 'Log Aktivitas', action: 'logs', full: true },
                  ].map((btn) => (
                    <button
                      key={btn.action}
                      type="button"
                      onClick={() => handleAction(btn.action)}
                      className={`${
                        btn.full ? 'col-span-2' : ''
                      } py-2 px-3 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="p-3 bg-white border-t border-slate-200 flex gap-2">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              waitingMode === 'cookies'
                ? 'Paste teks cookies JSON (berisi sessionid)...'
                : waitingMode === 'profile'
                  ? 'https://www.tiktok.com/@username'
                  : waitingMode === 'caption'
                    ? '#fyp #viral #hijab'
                    : 'Ketik perintah (mis. /report, /scan, /run)...'
            }
            className="flex-1 h-10 px-3 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-4 h-10 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            Kirim
          </button>
        </form>
      </section>

      {/* Command Reference */}
      <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Daftar Perintah Telegram
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Klik perintah untuk langsung mencobanya pada simulator di samping.
          </p>
        </div>
        <div className="divide-y divide-slate-100">
          {COMMAND_DOCS.map((item) => (
            <div
              key={item.cmd}
              className="px-5 py-2.5 flex items-start justify-between gap-4 hover:bg-slate-50"
            >
              <button
                type="button"
                onClick={() => setInputText(item.cmd)}
                className="font-mono text-xs font-medium text-[#1D4ED8] hover:underline text-left shrink-0 cursor-pointer"
              >
                {item.cmd}
              </button>
              <span className="text-xs text-slate-600 text-right">{item.desc}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
