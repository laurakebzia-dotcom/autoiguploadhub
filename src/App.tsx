import React, { useState } from 'react';
import { ANIMATION_PRESETS } from './lib/remotionPresets';
import {
  AnimationProps,
  CompositionSpec,
  PresetId,
  RenderJob,
  StudioTabId,
} from './types/studio';
import { StudioTab } from './components/StudioTab';
import { TelegramTab } from './components/TelegramTab';
import { JobsTab } from './components/JobsTab';
import { ExportTab } from './components/ExportTab';
import { GuideTab } from './components/GuideTab';

const NAV_ITEMS: Array<{ id: StudioTabId; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'telegram', label: 'Bot Telegram' },
  { id: 'jobs', label: 'Antrian' },
  { id: 'export', label: 'Paket VPS' },
  { id: 'guide', label: 'Panduan' },
];

export function App() {
  const initialPreset = ANIMATION_PRESETS[0];
  const [activeTab, setActiveTab] = useState<StudioTabId>('studio');
  const [presetId, setPresetId] = useState<PresetId>(initialPreset.id);
  const [animProps, setAnimProps] = useState<AnimationProps>(initialPreset.defaultProps);
  const [spec, setSpec] = useState<CompositionSpec>(initialPreset.defaultSpec);
  const [code, setCode] = useState<string>(() =>
    initialPreset.buildCode(initialPreset.defaultProps)
  );
  const [codeEditedManually, setCodeEditedManually] = useState(false);

  const [lastRenderedBlob, setLastRenderedBlob] = useState<Blob | null>(null);
  const [lastRenderedMime, setLastRenderedMime] = useState<string>('video/webm');
  const [lastJobId, setLastJobId] = useState<string | null>(null);

  const handleSelectPreset = (nextId: PresetId) => {
    const preset = ANIMATION_PRESETS.find((p) => p.id === nextId);
    if (!preset) return;
    setPresetId(nextId);
    setAnimProps(preset.defaultProps);
    setSpec(preset.defaultSpec);
    setCode(preset.buildCode(preset.defaultProps));
    setCodeEditedManually(false);
  };

  const handleChangeProps = (nextProps: AnimationProps) => {
    setAnimProps(nextProps);
    if (!codeEditedManually) {
      const preset = ANIMATION_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        setCode(preset.buildCode(nextProps));
      }
    }
  };

  const handleChangeCode = (nextCode: string) => {
    setCode(nextCode);
    setCodeEditedManually(true);
  };

  const handleResetCode = () => {
    const preset = ANIMATION_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setCode(preset.buildCode(animProps));
      setCodeEditedManually(false);
    }
  };

  const handleVideoRendered = (blob: Blob, mimeType: string, job: RenderJob) => {
    setLastRenderedBlob(blob);
    setLastRenderedMime(mimeType);
    setLastJobId(job.id);
  };

  const handleMarkSentToTelegram = () => {
    if (!lastJobId) return;
    fetch(`/api/jobs/${encodeURIComponent(lastJobId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sentToTelegram: true }),
    }).catch(() => {});
  };

  const handleLoadCodeFromJob = (jobCode: string) => {
    setCode(jobCode);
    setCodeEditedManually(true);
    setActiveTab('studio');
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F172A] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('studio');
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Remotion Studio
          </a>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'text-slate-900 border-[#0B84F3]'
                      : 'text-slate-600 border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Export ZIP
          </button>
        </div>

        {/* Mobile navigation strip */}
        <nav
          aria-label="Navigasi mobile"
          className="md:hidden flex items-center gap-1 px-4 pb-2 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-7">
        {activeTab === 'studio' && (
          <StudioTab
            presetId={presetId}
            onSelectPreset={handleSelectPreset}
            animProps={animProps}
            onChangeProps={handleChangeProps}
            spec={spec}
            onChangeSpec={setSpec}
            code={code}
            onChangeCode={handleChangeCode}
            codeEditedManually={codeEditedManually}
            onResetCodeToPreset={handleResetCode}
            onVideoRendered={handleVideoRendered}
            onJumpToTelegram={() => setActiveTab('telegram')}
          />
        )}
        {activeTab === 'telegram' && (
          <TelegramTab
            code={code}
            spec={spec}
            lastRenderedBlob={lastRenderedBlob}
            lastRenderedMime={lastRenderedMime}
            onMarkSentToTelegram={handleMarkSentToTelegram}
          />
        )}
        {activeTab === 'jobs' && (
          <JobsTab onLoadCodeToStudio={handleLoadCodeFromJob} />
        )}
        {activeTab === 'export' && <ExportTab activeCode={code} />}
        {activeTab === 'guide' && <GuideTab />}
      </main>
    </div>
  );
}

export default App;
