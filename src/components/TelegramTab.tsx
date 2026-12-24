import React, { useState } from 'react';
import { Bot, CheckCircle2, Play, Send, ShieldCheck, AlertCircle } from 'lucide-react';
import { CompositionSpec } from '../types/studio';
import { validateRemotionCode } from '../lib/codeValidator';
import { blobToBase64 } from '../lib/remotionCanvasRenderer';

interface TelegramTabProps {
  code: string;
  spec: CompositionSpec;
  lastRenderedBlob: Blob | null;
  lastRenderedMime: string;
  onMarkSentToTelegram: () => void;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  isCode?: boolean;
  videoPreview?: boolean;
  time: string;
}

function nowTime(): string {
  return new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export const TelegramTab: React.FC<TelegramTabProps> = ({
  code,
  spec,
  lastRenderedBlob,
  lastRenderedMime,
  onMarkSentToTelegram,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text: 'Remotion × Telegram Bot aktif.\nKirim kode komponen TSX (atau ketik /template), saya akan memvalidasi, merender di Remotion v4, lalu mengirim video MP4 kembali ke sini.',
      time: nowTime(),
    },
  ]);
  const [composer, setComposer] = useState('');
  const [simulating, setSimulating] = useState(false);

  // Real Telegram Bot API verifier & video sender (ephemeral in memory only)
  const [token, setToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [verifyState, setVerifyState] = useState<{
    loading: boolean;
    ok?: boolean;
    label?: string;
    error?: string;
  }>({ loading: false });
  const [sendState, setSendState] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
    error?: string;
  }>({ loading: false });

  const simulateRenderFlow = async (submittedCode: string) => {
    if (simulating) return;
    setSimulating(true);
    const trimmed = submittedCode.trim();
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), sender: 'user', text: trimmed, isCode: true, time: nowTime() },
    ]);

    const check = validateRemotionCode(trimmed);
    if (!check.ok) {
      setTimeout(() => {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            sender: 'bot',
            text: `Kode ditolak oleh validator keamanan:\n- ${check.errors.join('\n- ')}`,
            time: nowTime(),
          },
        ]);
        setSimulating(false);
      }, 350);
      return;
    }

    const statusId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      {
        id: statusId,
        sender: 'bot',
        text: `Kode valid. Bundling proyek Remotion (${spec.width}×${spec.height} @ ${spec.fps}fps)... 10%`,
        time: nowTime(),
      },
    ]);

    const steps = [
      { pct: 35, label: 'Memilih komposisi TelegramAnim' },
      { pct: 70, label: 'Merender frame dengan Chromium headless' },
      { pct: 95, label: 'Encoding H.264 / yuv420p MP4' },
    ];
    for (const s of steps) {
      await new Promise((r) => setTimeout(r, 650));
      setMessages((prev) =>
        prev.map((m) => (m.id === statusId ? { ...m, text: `${s.label}... ${s.pct}%` } : m))
      );
    }

    await new Promise((r) => setTimeout(r, 500));
    setMessages((prev) => [
      ...prev.filter((m) => m.id !== statusId),
      {
        id: crypto.randomUUID(),
        sender: 'bot',
        text: `Selesai dirender di Remotion\n${spec.width}×${spec.height} · ${spec.fps} fps · ${spec.durationInFrames} frame (${(spec.durationInFrames / spec.fps).toFixed(1)}s)`,
        videoPreview: true,
        time: nowTime(),
      },
    ]);
    setSimulating(false);
  };

  const handleSendSim = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = composer.trim();
    if (!raw || simulating) return;
    setComposer('');

    if (raw === '/status') {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), sender: 'user', text: '/status', time: nowTime() },
        {
          id: crypto.randomUUID(),
          sender: 'bot',
          text: `Status worker: Siap menerima kode\nSpesifikasi aktif: ${spec.width}×${spec.height} · ${spec.fps} fps · ${spec.durationInFrames} frame`,
          time: nowTime(),
        },
      ]);
      return;
    }

    if (raw === '/template') {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), sender: 'user', text: '/template', time: nowTime() },
        { id: crypto.randomUUID(), sender: 'bot', text: code, isCode: true, time: nowTime() },
      ]);
      return;
    }

    void simulateRenderFlow(raw);
  };

  const handleVerifyBot = async () => {
    setVerifyState({ loading: true });
    try {
      const res = await fetch('/api/telegram/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        username?: string;
        firstName?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setVerifyState({ loading: false, ok: false, error: data.error || 'Token tidak valid.' });
        return;
      }
      setVerifyState({
        loading: false,
        ok: true,
        label: `Terhubung ke @${data.username} (${data.firstName})`,
      });
    } catch {
      setVerifyState({ loading: false, ok: false, error: 'Gagal menghubungi server.' });
    }
  };

  const handleSendRealVideo = async () => {
    if (!lastRenderedBlob) {
      setSendState({
        loading: false,
        ok: false,
        error: 'Render video terlebih dahulu di tab Studio sebelum mengirim ke Telegram.',
      });
      return;
    }
    setSendState({ loading: true });
    try {
      const videoBase64 = await blobToBase64(lastRenderedBlob);
      const res = await fetch('/api/telegram/send-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          chatId,
          mimeType: lastRenderedMime,
          videoBase64,
          caption: `Render Remotion (${spec.width}x${spec.height} @ ${spec.fps}fps, ${spec.durationInFrames} frame)`,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; messageId?: number; error?: string };
      if (!res.ok || !data.ok) {
        setSendState({ loading: false, ok: false, error: data.error || 'Gagal mengirim video.' });
        return;
      }
      onMarkSentToTelegram();
      setSendState({
        loading: false,
        ok: true,
        message: `Video berhasil dikirim ke Telegram (message_id: ${data.messageId}).`,
      });
    } catch {
      setSendState({ loading: false, ok: false, error: 'Gagal menghubungi proxy pengiriman.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Koneksi Bot Telegram
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Coba alur kirim kode animasi TSX di simulator chat Telegram, atau verifikasi token bot Anda dan kirim langsung video hasil render dari tab Studio.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Interactive Telegram Flow Simulator */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-[#0B84F3] text-white flex items-center justify-center">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900 leading-tight">
                  Remotion Render Bot
                </div>
                <div className="text-xs text-slate-500">Simulasi alur chat</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => simulateRenderFlow(code)}
              disabled={simulating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0B84F3] hover:bg-[#0970CE] disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              Kirim Kode Studio
            </button>
          </div>

          <div className="p-4 space-y-3 min-h-[360px] max-h-[440px] overflow-y-auto bg-[#F1F5F9]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed border ${
                    msg.sender === 'user'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-800 border-slate-200'
                  }`}
                >
                  {msg.isCode ? (
                    <pre className="font-mono text-[11px] overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
                      {msg.text}
                    </pre>
                  ) : (
                    <p className="whitespace-pre-line">{msg.text}</p>
                  )}
                  {msg.videoPreview && (
                    <div className="mt-2.5 rounded-lg bg-[#0F172A] text-white px-3 py-4 text-center">
                      <div className="text-xs font-semibold">output.mp4 (H.264 · yuv420p)</div>
                      <div className="text-[11px] text-slate-300 mt-0.5 tabular-nums">
                        {spec.width}×{spec.height} · {spec.fps} fps · {spec.durationInFrames} frame
                      </div>
                    </div>
                  )}
                  <div
                    className={`mt-1 text-[10px] tabular-nums text-right ${
                      msg.sender === 'user' ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {msg.time}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleSendSim} className="flex items-center gap-2 p-3 border-t border-slate-200 bg-white">
            <input
              type="text"
              value={composer}
              onChange={(e) => setComposer(e.target.value)}
              placeholder="Ketik /template, /status, atau tempel kode TSX..."
              className="flex-1 min-w-0 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B84F3]/30 focus:border-[#0B84F3]"
            />
            <button
              type="submit"
              disabled={simulating || !composer.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              Kirim
            </button>
          </form>
        </div>

        {/* Right: Real Telegram Bot Connection & Send Video */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Tes Koneksi Bot Asli</h2>
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                Token hanya dikirim ke proxy server sementara untuk verifikasi dan pengiriman video — tidak pernah disimpan di browser maupun disk.
              </p>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Token Bot (@BotFather)</span>
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="123456789:AA..."
                autoComplete="off"
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B84F3]/30 focus:border-[#0B84F3]"
              />
            </label>

            <button
              type="button"
              onClick={handleVerifyBot}
              disabled={verifyState.loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {verifyState.loading ? 'Memeriksa token...' : 'Verifikasi Token'}
            </button>

            {verifyState.ok && (
              <div className="flex items-center gap-2 text-xs text-[#15803D] font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{verifyState.label}</span>
              </div>
            )}
            {verifyState.error && (
              <div className="flex items-center gap-2 text-xs text-[#DC2626] font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{verifyState.error}</span>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">
                Kirim Video Hasil Render ke Chat
              </h3>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Chat ID Tujuan</span>
                <input
                  type="text"
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="Contoh: 123456789"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B84F3]/30 focus:border-[#0B84F3]"
                />
              </label>

              <p className="text-xs text-slate-500">
                Status video:{' '}
                {lastRenderedBlob ? (
                  <span className="text-[#15803D] font-medium tabular-nums">
                    Siap ({(lastRenderedBlob.size / 1024).toFixed(0)} KB · {lastRenderedMime})
                  </span>
                ) : (
                  <span>Belum ada video dirender di tab Studio.</span>
                )}
              </p>

              <button
                type="button"
                onClick={handleSendRealVideo}
                disabled={sendState.loading || !lastRenderedBlob}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0B84F3] hover:bg-[#0970CE] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {sendState.loading ? 'Mengirim ke Telegram...' : 'Kirim Video ke Telegram'}
              </button>

              {sendState.ok && (
                <p className="text-xs text-[#15803D] font-medium">{sendState.message}</p>
              )}
              {sendState.error && (
                <p className="text-xs text-[#DC2626] font-medium">{sendState.error}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
