import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  AnimationProps,
  CompositionSpec,
  PresetId,
  RenderJob,
} from '../types/studio';
import { ANIMATION_PRESETS } from '../lib/remotionPresets';
import { validateRemotionCode } from '../lib/codeValidator';
import {
  drawAnimationFrame,
  exportCanvasVideo,
} from '../lib/remotionCanvasRenderer';

interface StudioTabProps {
  presetId: PresetId;
  onSelectPreset: (id: PresetId) => void;
  animProps: AnimationProps;
  onChangeProps: (next: AnimationProps) => void;
  spec: CompositionSpec;
  onChangeSpec: (next: CompositionSpec) => void;
  code: string;
  onChangeCode: (next: string) => void;
  codeEditedManually: boolean;
  onResetCodeToPreset: () => void;
  onVideoRendered: (blob: Blob, mimeType: string, job: RenderJob) => void;
  onJumpToTelegram: () => void;
}

const ASPECT_QUICK: Array<{ label: string; width: number; height: number }> = [
  { label: '9:16 Reels', width: 1080, height: 1920 },
  { label: '16:9 HD', width: 1920, height: 1080 },
  { label: '1:1 Feed', width: 1080, height: 1080 },
];

export const StudioTab: React.FC<StudioTabProps> = ({
  presetId,
  onSelectPreset,
  animProps,
  onChangeProps,
  spec,
  onChangeSpec,
  code,
  onChangeCode,
  codeEditedManually,
  onResetCodeToPreset,
  onVideoRendered,
  onJumpToTelegram,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [copied, setCopied] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastVideoUrl, setLastVideoUrl] = useState<string | null>(null);
  const [lastVideoExt, setLastVideoExt] = useState<'webm' | 'mp4'>('webm');

  const validation = useMemo(() => validateRemotionCode(code), [code]);
  const activePreset = useMemo(
    () => ANIMATION_PRESETS.find((p) => p.id === presetId) || ANIMATION_PRESETS[0],
    [presetId]
  );

  // Clean up object URL on unmount or replace
  useEffect(() => {
    return () => {
      if (lastVideoUrl) URL.revokeObjectURL(lastVideoUrl);
    };
  }, [lastVideoUrl]);

  // Clamp frame when duration shrinks
  useEffect(() => {
    if (frame >= spec.durationInFrames) {
      setFrame(0);
    }
  }, [spec.durationInFrames, frame]);

  // Playback loop
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    let lastTime = performance.now();
    const interval = 1000 / Math.max(15, spec.fps);

    const tick = (now: number) => {
      if (now - lastTime >= interval) {
        lastTime = now;
        setFrame((prev) => (prev + 1) % spec.durationInFrames);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, spec.fps, spec.durationInFrames]);

  // Draw deterministic frame on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const previewMax = 640;
    const ratio = Math.min(1, previewMax / Math.max(spec.width, spec.height));
    const pw = Math.max(240, Math.round(spec.width * ratio));
    const ph = Math.max(240, Math.round(spec.height * ratio));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    drawAnimationFrame(ctx, presetId, animProps, { ...spec, width: pw, height: ph }, frame);
  }, [presetId, animProps, spec, frame]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleRenderVideo = async () => {
    setExportError(null);
    if (!validation.ok) {
      setExportError('Perbaiki error validasi keamanan kode terlebih dahulu.');
      return;
    }

    setIsExporting(true);
    setExportProgress(0);
    setPlaying(false);

    let createdJobId: string | null = null;
    try {
      // Register job on Express backend
      const createRes = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: animProps.headline || activePreset.name,
          source: 'studio',
          status: 'rendering',
          width: spec.width,
          height: spec.height,
          fps: spec.fps,
          durationInFrames: spec.durationInFrames,
          code,
        }),
      });
      const created = (await createRes.json()) as { ok?: boolean; job?: RenderJob; errors?: string[] };
      if (!createRes.ok || !created.ok || !created.job) {
        throw new Error(created.errors?.join(' · ') || 'Server menolak validasi kode.');
      }
      createdJobId = created.job.id;

      const { blob, mimeType, durationMs } = await exportCanvasVideo(
        presetId,
        animProps,
        spec,
        (pct) => setExportProgress(pct)
      );

      // Mark completed on backend
      const patchRes = await fetch(`/api/jobs/${createdJobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'completed',
          sizeBytes: blob.size,
          durationMs,
        }),
      });
      const patched = (await patchRes.json()) as { ok?: boolean; job?: RenderJob };
      const finalJob = patched.job || {
        ...created.job,
        status: 'completed' as const,
        sizeBytes: blob.size,
        durationMs,
      };

      const ext: 'webm' | 'mp4' = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const nextUrl = URL.createObjectURL(blob);
      setLastVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setLastVideoExt(ext);
      onVideoRendered(blob, mimeType, finalJob);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal merender video.';
      setExportError(msg);
      if (createdJobId) {
        fetch(`/api/jobs/${createdJobId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'failed', error: msg }),
        }).catch(() => {});
      }
    } finally {
      setIsExporting(false);
      setPlaying(true);
    }
  };

  const durationSec = (spec.durationInFrames / spec.fps).toFixed(1);
  const currentSec = (frame / spec.fps).toFixed(1);

  return (
    <div className="space-y-6">
      {/* Editorial Intro */}
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Studio Kode Remotion
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tulis atau ubah komponen TSX Remotion, pratinjau animasi frame demi frame, lalu render video untuk diunduh atau dikirim langsung ke bot Telegram.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums shrink-0">
          <span>Remotion 4.0</span>
          <span aria-hidden="true">·</span>
          <span>{spec.width}×{spec.height}</span>
          <span aria-hidden="true">·</span>
          <span>{spec.fps} fps</span>
          <span aria-hidden="true">·</span>
          <span>{durationSec}s</span>
        </div>
      </div>

      {/* Preset Selector Row */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {ANIMATION_PRESETS.map((preset) => {
          const active = preset.id === presetId;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {preset.name}
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Properties + TSX Code Editor */}
        <div className="lg:col-span-7 space-y-5">
          {/* Quick Composition Properties */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">Pengaturan Komposisi</h2>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                {ASPECT_QUICK.map((item) => {
                  const selected = spec.width === item.width && spec.height === item.height;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() =>
                        onChangeSpec({ ...spec, width: item.width, height: item.height })
                      }
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">Teks Utama</span>
                <input
                  type="text"
                  value={animProps.headline}
                  onChange={(e) => onChangeProps({ ...animProps, headline: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B84F3]/30 focus:border-[#0B84F3]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">Subjudul</span>
                <input
                  type="text"
                  value={animProps.subline}
                  onChange={(e) => onChangeProps({ ...animProps, subline: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B84F3]/30 focus:border-[#0B84F3]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">FPS</span>
                <select
                  value={spec.fps}
                  onChange={(e) => onChangeSpec({ ...spec, fps: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B84F3]/30 focus:border-[#0B84F3]"
                >
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">Durasi (frame)</span>
                <input
                  type="number"
                  min={30}
                  max={600}
                  step={15}
                  value={spec.durationInFrames}
                  onChange={(e) =>
                    onChangeSpec({
                      ...spec,
                      durationInFrames: Math.min(600, Math.max(30, Number(e.target.value) || 90)),
                    })
                  }
                  className="w-full px-3 py-2 text-sm tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B84F3]/30 focus:border-[#0B84F3]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">Warna Aksen</span>
                <div className="flex items-center gap-2 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <input
                    type="color"
                    value={animProps.accentColor}
                    onChange={(e) => onChangeProps({ ...animProps, accentColor: e.target.value })}
                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-700 truncate">{animProps.accentColor}</span>
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-600">Latar</span>
                <div className="flex items-center gap-2 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <input
                    type="color"
                    value={animProps.bgStart}
                    onChange={(e) => onChangeProps({ ...animProps, bgStart: e.target.value })}
                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                  />
                  <span className="text-xs font-mono text-slate-700 truncate">{animProps.bgStart}</span>
                </div>
              </label>
            </div>
          </div>

          {/* Code Editor Panel */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
              <div className="flex items-center gap-2 min-w-0 text-xs text-slate-600">
                <span className="font-mono font-semibold text-slate-900 truncate">
                  UserAnimation.tsx
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums shrink-0">{validation.stats.lines} baris</span>
                {codeEditedManually && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#0B84F3] shrink-0">Diedit manual</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {codeEditedManually && (
                  <button
                    type="button"
                    onClick={onResetCodeToPreset}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Preset
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Disalin' : 'Salin TSX'}
                </button>
              </div>
            </div>

            <textarea
              value={code}
              onChange={(e) => onChangeCode(e.target.value)}
              spellCheck={false}
              rows={16}
              className="w-full p-4 bg-[#0F172A] text-slate-100 font-mono text-xs leading-relaxed focus:outline-none code-scroll resize-y"
              aria-label="Editor kode TSX Remotion"
            />

            {/* Static Safety Validator Footer */}
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 text-xs">
              {validation.ok ? (
                <div className="flex items-start gap-2 text-[#15803D]">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium">Kode lolos validasi keamanan Remotion.</span>{' '}
                    <span className="text-slate-600">
                      Import diizinkan: {validation.imports.join(', ') || 'tidak ada'} · {validation.stats.bytes} byte
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2 text-[#DC2626]">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <ul className="space-y-0.5">
                    {validation.errors.map((err, i) => (
                      <li key={i} className="font-medium">{err}</li>
                    ))}
                  </ul>
                </div>
              )}
              {validation.warnings.length > 0 && (
                <p className="mt-1.5 text-[#B45309]">{validation.warnings[0]}</p>
              )}
            </div>
          </div>
        </div>

        {/* Right: Live Frame Preview & Export Actions */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Pratinjau Frame</h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {frame} / {spec.durationInFrames} · {currentSec}s / {durationSec}s
              </span>
            </div>

            <div className="w-full rounded-lg bg-[#0F172A] overflow-hidden flex items-center justify-center p-3 min-h-[340px]">
              <canvas
                ref={canvasRef}
                className="max-h-[420px] max-w-full w-auto h-auto rounded-md shadow-sm"
              />
            </div>

            {/* Scrubber & Play/Pause */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
                aria-label={playing ? 'Jeda animasi' : 'Putar animasi'}
              >
                {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={Math.max(1, spec.durationInFrames - 1)}
                value={frame}
                onChange={(e) => {
                  setPlaying(false);
                  setFrame(Number(e.target.value));
                }}
                className="flex-1 accent-[#0B84F3] cursor-pointer"
                aria-label="Timeline frame animasi"
              />
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Pratinjau memakai fisika <code className="font-mono text-slate-700">spring()</code> &amp; <code className="font-mono text-slate-700">interpolate()</code> untuk preset aktif. Untuk kode kustom penuh, ekspor paket VPS Remotion v4.
            </p>

            {/* Primary Render Action */}
            <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleRenderVideo}
                disabled={isExporting || !validation.ok}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0B84F3] hover:bg-[#0970CE] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                {isExporting ? `Merender... ${exportProgress}%` : 'Render Video'}
              </button>
              <button
                type="button"
                onClick={onJumpToTelegram}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="w-4 h-4" />
                Kirim ke Telegram
              </button>
            </div>

            {isExporting && (
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#0B84F3] transition-all duration-150"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
            )}

            {exportError && (
              <p className="text-xs text-[#DC2626] font-medium">{exportError}</p>
            )}

            {lastVideoUrl && !isExporting && (
              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200 text-xs">
                <span className="text-[#15803D] font-medium">
                  Video siap diunduh atau dikirim ke Telegram.
                </span>
                <a
                  href={lastVideoUrl}
                  download={`remotion-render.${lastVideoExt}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh .{lastVideoExt}
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
