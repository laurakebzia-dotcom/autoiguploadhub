import React, { useEffect, useState } from 'react';
import { Code2, RefreshCw, Trash2 } from 'lucide-react';
import { RenderJob } from '../types/studio';

interface JobsTabProps {
  onLoadCodeToStudio: (code: string) => void;
}

const STATUS_FILTERS: Array<{ id: 'all' | RenderJob['status']; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'completed', label: 'Selesai' },
  { id: 'rendering', label: 'Merender' },
  { id: 'queued', label: 'Antrian' },
  { id: 'failed', label: 'Gagal' },
];

function statusLabel(status: RenderJob['status']): string {
  if (status === 'completed') return 'Selesai';
  if (status === 'rendering') return 'Merender';
  if (status === 'failed') return 'Gagal';
  return 'Antrian';
}

function statusClass(status: RenderJob['status']): string {
  if (status === 'completed') return 'text-[#15803D] font-medium';
  if (status === 'rendering') return 'text-[#0B84F3] font-medium';
  if (status === 'failed') return 'text-[#DC2626] font-medium';
  return 'text-slate-600 font-medium';
}

export const JobsTab: React.FC<JobsTabProps> = ({ onLoadCodeToStudio }) => {
  const [jobs, setJobs] = useState<RenderJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | RenderJob['status']>('all');
  const [selectedJob, setSelectedJob] = useState<RenderJob | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/jobs');
      const data = (await res.json()) as { ok?: boolean; jobs?: RenderJob[] };
      if (!res.ok || !data.ok) {
        throw new Error('Gagal memuat daftar antrian render.');
      }
      setJobs(data.jobs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Koneksi server gagal.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, []);

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        setJobs((prev) => prev.filter((j) => j.id !== id));
        if (selectedJob?.id === id) setSelectedJob(null);
      }
    } catch {
      // ignore transient error
    }
  };

  const visibleJobs = filter === 'all' ? jobs : jobs.filter((j) => j.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Antrian Render</h1>
          <p className="mt-1 text-sm text-slate-600">
            Riwayat proses validasi dan render animasi yang tercatat pada server Express selama sesi berjalan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadJobs()}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Muat Ulang
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit max-w-full overflow-x-auto">
        {STATUS_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === item.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-6 space-y-3">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="h-10 bg-slate-100 rounded-md animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="p-8 text-center text-sm text-[#DC2626]">{error}</div>
          ) : visibleJobs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-900">Belum ada job render</div>
              <p className="text-xs text-slate-500">
                Buka tab Studio lalu tekan Render Video untuk mencatat dan memproses animasi pertama Anda.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-medium bg-slate-50">
                    <th className="py-2.5 px-4">Judul</th>
                    <th className="py-2.5 px-3">Spesifikasi</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Ukuran</th>
                    <th className="py-2.5 px-3">Telegram</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {visibleJobs.map((job) => (
                    <tr
                      key={job.id}
                      onClick={() => setSelectedJob(job)}
                      className={`hover:bg-slate-50 cursor-pointer ${
                        selectedJob?.id === job.id ? 'bg-slate-50' : ''
                      }`}
                    >
                      <td className="py-3 px-4 font-medium text-slate-900 max-w-[200px] truncate">
                        {job.title}
                      </td>
                      <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                        {job.width}×{job.height} · {job.fps}fps · {job.durationInFrames}f
                      </td>
                      <td className={`py-3 px-3 whitespace-nowrap ${statusClass(job.status)}`}>
                        {statusLabel(job.status)}
                      </td>
                      <td className="py-3 px-3 text-right text-slate-600 tabular-nums whitespace-nowrap">
                        {job.sizeBytes ? `${(job.sizeBytes / 1024).toFixed(0)} KB` : '—'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {job.sentToTelegram ? 'Terkirim' : 'Belum'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(job.id);
                          }}
                          className="p-1.5 text-slate-500 hover:text-[#DC2626] rounded cursor-pointer"
                          aria-label={`Hapus job ${job.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Detail Code Preview */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Detail Kode</h2>
            {selectedJob && (
              <button
                type="button"
                onClick={() => onLoadCodeToStudio(selectedJob.code)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0B84F3] hover:bg-slate-100 rounded-md cursor-pointer whitespace-nowrap"
              >
                <Code2 className="w-3.5 h-3.5" />
                Buka di Studio
              </button>
            )}
          </div>
          {selectedJob ? (
            <div className="p-4 space-y-3">
              <div className="text-xs text-slate-600 space-y-1 tabular-nums">
                <div className="font-semibold text-slate-900">{selectedJob.title}</div>
                <div>
                  {selectedJob.width}×{selectedJob.height} · {selectedJob.fps} fps · {selectedJob.durationInFrames} frame
                </div>
                {selectedJob.durationMs !== undefined && (
                  <div>Waktu render: {(selectedJob.durationMs / 1000).toFixed(1)}s</div>
                )}
                {selectedJob.error && (
                  <div className="text-[#DC2626] font-medium">{selectedJob.error}</div>
                )}
              </div>
              <pre className="p-3 rounded-lg bg-[#0F172A] text-slate-100 font-mono text-[11px] overflow-auto max-h-72 code-scroll">
                {selectedJob.code}
              </pre>
            </div>
          ) : (
            <div className="p-6 text-xs text-slate-500">
              Pilih salah satu baris job untuk memeriksa kode TSX dan detail proses render.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
