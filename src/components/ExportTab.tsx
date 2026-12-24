import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode } from 'lucide-react';
import JSZip from 'jszip';
import { getRemotionBotFiles } from '../lib/remotionBotTemplates';

interface ExportTabProps {
  activeCode: string;
}

export const ExportTab: React.FC<ExportTabProps> = ({ activeCode }) => {
  const files = useMemo(() => getRemotionBotFiles(activeCode), [activeCode]);
  const [selectedPath, setSelectedPath] = useState(files[0].path);
  const [copied, setCopied] = useState(false);
  const [zipping, setZipping] = useState(false);

  const selectedFile = files.find((f) => f.path === selectedPath) || files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadZip = async () => {
    setZipping(true);
    try {
      const zip = new JSZip();
      for (const file of files) {
        zip.file(`remotion-telegram-bot/${file.path}`, file.content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'remotion-telegram-bot.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Paket VPS Remotion × Telegram</h1>
          <p className="mt-1 text-sm text-slate-600">
            Seluruh file proyek siap deploy berbasis Remotion v4 (<code className="font-mono text-slate-800">@remotion/bundler</code> &amp; <code className="font-mono text-slate-800">@remotion/renderer</code>) dan Telegraf.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDownloadZip()}
          disabled={zipping}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0B84F3] hover:bg-[#0970CE] disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          {zipping ? 'Membuat ZIP...' : 'Unduh Semua (.zip)'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
          {files.map((file) => {
            const active = file.path === selectedFile.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  active ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  <FileCode className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#38BDF8]' : 'text-slate-400'}`} />
                  <span className="font-mono text-xs font-semibold truncate">{file.path}</span>
                </div>
                <p className={`mt-1 text-xs leading-snug ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                  {file.title}
                </p>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200">
            <div className="min-w-0">
              <div className="font-mono text-xs font-semibold text-slate-900 truncate">
                {selectedFile.path}
              </div>
              <div className="text-xs text-slate-500 truncate">{selectedFile.description}</div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Disalin' : 'Salin File'}
            </button>
          </div>
          <pre className="p-4 bg-[#0F172A] text-slate-100 font-mono text-xs leading-relaxed overflow-auto max-h-[560px] code-scroll">
            {selectedFile.content}
          </pre>
        </div>
      </div>
    </div>
  );
};
