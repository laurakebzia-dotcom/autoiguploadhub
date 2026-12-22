import { useState } from 'react';
import { Check, Copy, Download, FileCode2, FileText, FolderArchive } from 'lucide-react';
import { GeneratedFile } from '../types/bot';

interface CodeExportTabProps {
  files: GeneratedFile[];
  includeEnvInZip: boolean;
  onToggleIncludeEnv: (val: boolean) => void;
  hasToken: boolean;
  hasValidCookies: boolean;
  includeCookiesInZip: boolean;
  onToggleIncludeCookies: (val: boolean) => void;
  onDownloadZip: () => void;
  downloadingZip: boolean;
}

export function CodeExportTab({
  files,
  includeEnvInZip,
  onToggleIncludeEnv,
  hasToken,
  hasValidCookies,
  includeCookiesInZip,
  onToggleIncludeCookies,
  onDownloadZip,
  downloadingZip,
}: CodeExportTabProps) {
  const [selectedPath, setSelectedPath] = useState<string>(files[0]?.path ?? 'bot.py');
  const [copied, setCopied] = useState(false);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadSingle = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path;
    a.click();
    URL.revokeObjectURL(url);
  };

  const lineCount = activeFile ? activeFile.content.split('\n').length : 0;

  return (
    <div className="space-y-6">
      {/* Export options bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-2">
          <h2 className="text-base font-semibold text-slate-900">
            Export Paket Bot VPS (ZIP)
          </h2>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeEnvInZip}
                onChange={(e) => onToggleIncludeEnv(e.target.checked)}
                className="w-4 h-4 accent-[#1D4ED8] rounded"
              />
              <span>
                Sertakan file <code className="font-mono text-xs">.env</code>{' '}
                {hasToken ? '(berisi token sesi lokal)' : '(token kosong, isi nanti di VPS)'}
              </span>
            </label>
            <label
              className={`inline-flex items-center gap-2 ${
                hasValidCookies ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
              }`}
            >
              <input
                type="checkbox"
                disabled={!hasValidCookies}
                checked={hasValidCookies && includeCookiesInZip}
                onChange={(e) => onToggleIncludeCookies(e.target.checked)}
                className="w-4 h-4 accent-[#1D4ED8] rounded"
              />
              <span>
                Sertakan <code className="font-mono text-xs">data/ig_cookies.json</code>
              </span>
            </label>
          </div>
          <p className="text-xs text-slate-500">
            File ZIP dirakit sepenuhnya di browser kamu — tidak ada token atau cookies yang dikirim atau disimpan di server.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          disabled={downloadingZip}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderArchive className="w-4 h-4" />
          {downloadingZip ? 'Menyiapkan ZIP...' : 'Download tikgram-vps-bot.zip'}
        </button>
      </section>

      {/* File explorer + dark code viewer */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Sidebar file list */}
        <aside className="lg:col-span-4 xl:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/70">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-medium text-slate-500">
            {files.length} file siap deploy
          </div>
          <nav className="divide-y divide-slate-100 max-h-[260px] lg:max-h-[600px] overflow-y-auto">
            {files.map((file) => {
              const active = file.path === activeFile?.path;
              const Icon = file.language === 'python' || file.language === 'bash' ? FileCode2 : FileText;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full px-4 py-3 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-[#1D4ED8]'
                      : 'text-slate-700 hover:bg-white/80'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="font-mono text-xs font-medium truncate">
                      {file.path}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 pl-6 truncate">
                    {file.title}
                  </p>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Code viewer */}
        <div className="lg:col-span-8 xl:col-span-9 flex flex-col min-w-0">
          {activeFile && (
            <>
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-slate-900">
                      {activeFile.path}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{lineCount} baris</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {activeFile.description}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Disalin' : 'Salin'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSingle}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Unduh File
                  </button>
                </div>
              </div>

              <div className="code-scroll bg-[#0F172A] text-slate-100 p-5 overflow-auto max-h-[540px] flex-1">
                <pre className="text-xs font-mono leading-relaxed whitespace-pre">
                  <code>{activeFile.content}</code>
                </pre>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
