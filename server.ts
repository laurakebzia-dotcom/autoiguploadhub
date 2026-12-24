import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;
const TELEGRAM_CHAT_ID_RE = /^-?\d{4,20}$/;
const ALLOWED_IMPORTS = new Set(['react', 'remotion']);
const ALLOWED_VIDEO_MIMES = new Set(['video/webm', 'video/mp4']);
const STATIC_IMPORT_RE = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;

const FORBIDDEN_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /\brequire\s*\(/, label: 'require() tidak diizinkan' },
  { regex: /\bimport\s*\(/, label: 'dynamic import() tidak diizinkan' },
  { regex: /\bprocess\b/, label: 'akses ke process tidak diizinkan' },
  { regex: /\bglobalThis\b/, label: 'akses ke globalThis tidak diizinkan' },
  { regex: /\beval\s*\(/, label: 'eval() tidak diizinkan' },
  { regex: /\bFunction\s*\(/, label: 'Function() tidak diizinkan' },
  { regex: /\bchild_process\b/, label: 'modul child_process tidak diizinkan' },
  { regex: /\b(__dirname|__filename)\b/, label: '__dirname/__filename tidak diizinkan' },
  {
    regex: /\b(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/,
    label: 'request jaringan tidak diizinkan di kode animasi',
  },
  {
    regex: /\b(localStorage|sessionStorage|indexedDB)\b/,
    label: 'akses storage browser tidak diizinkan',
  },
  { regex: /\bdocument\s*\.\s*cookie\b/, label: 'akses document.cookie tidak diizinkan' },
  { regex: /\bwindow\s*\.\s*(open|location)\b/, label: 'navigasi window tidak diizinkan' },
  { regex: /dangerouslySetInnerHTML/, label: 'dangerouslySetInnerHTML tidak diizinkan' },
  { regex: /innerHTML|outerHTML|document\.write/, label: 'manipulasi HTML mentah tidak diizinkan' },
];

type JobStatus = 'queued' | 'rendering' | 'completed' | 'failed';

interface RenderJob {
  id: string;
  title: string;
  source: 'studio' | 'telegram';
  status: JobStatus;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  code: string;
  sizeBytes?: number;
  durationMs?: number;
  sentToTelegram: boolean;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

const MAX_JOBS = 50;
const jobs: RenderJob[] = [];

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function validateCode(rawCode: string) {
  const code = rawCode.trim();
  const errors: string[] = [];
  const warnings: string[] = [];
  const imports: string[] = [];

  if (!code) {
    return {
      ok: false,
      errors: ['Kode animasi kosong.'],
      warnings,
      imports,
      stats: { bytes: 0, lines: 0 },
    };
  }

  const bytes = Buffer.byteLength(code, 'utf8');
  if (bytes > 100_000) {
    errors.push(`Ukuran kode terlalu besar (${bytes} byte, maks 100000 byte).`);
  }

  STATIC_IMPORT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STATIC_IMPORT_RE.exec(code)) !== null) {
    const spec = match[1].trim();
    imports.push(spec);
    if (!ALLOWED_IMPORTS.has(spec)) {
      errors.push(`Import "${spec}" tidak diizinkan. Hanya izinkan "react" dan "remotion".`);
    }
  }

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(code)) {
      errors.push(rule.label);
    }
  }

  const hasUserAnimExport =
    /export\s+(default\s+)?(function|const|class)\s+UserAnimation\b/.test(code) ||
    /export\s+default\b/.test(code);
  const isStandaloneRoot = /\bregisterRoot\s*\(/.test(code);

  if (!hasUserAnimExport && !isStandaloneRoot) {
    errors.push(
      'Komponen harus mengekspor default / bernama UserAnimation, atau memanggil registerRoot(...) dengan <Composition>.'
    );
  }

  if (isStandaloneRoot && !/\bComposition\b/.test(code)) {
    warnings.push('registerRoot() terdeteksi, pastikan file mendefinisikan <Composition>.');
  }

  if (!/\b(AbsoluteFill|useCurrentFrame|Sequence)\b/.test(code)) {
    warnings.push(
      'Disarankan memakai AbsoluteFill, useCurrentFrame, atau Sequence dari remotion.'
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    imports,
    stats: {
      bytes,
      lines: code.split(/\r?\n/).length,
    },
  };
}

async function startServer() {
  const app = express();
  const defaultJson = express.json({ limit: '1mb' });
  const videoJson = express.json({ limit: '28mb' });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/validate', defaultJson, (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const result = validateCode(code);
    res.json(result);
  });

  app.get('/api/jobs', (_req, res) => {
    res.json({ ok: true, jobs });
  });

  app.post('/api/jobs', defaultJson, (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const validation = validateCode(code);
    if (!validation.ok) {
      res.status(400).json({ ok: false, errors: validation.errors });
      return;
    }

    const widthRaw = clampInt(req.body?.width, 320, 1920, 1080);
    const heightRaw = clampInt(req.body?.height, 320, 1920, 1920);
    const title = (typeof req.body?.title === 'string' ? req.body.title.trim() : '') || 'Animasi Remotion';
    const source: 'studio' | 'telegram' = req.body?.source === 'telegram' ? 'telegram' : 'studio';
    const statusRaw = req.body?.status;
    const status: JobStatus =
      statusRaw === 'completed' || statusRaw === 'rendering' || statusRaw === 'failed'
        ? statusRaw
        : 'queued';

    const now = new Date().toISOString();
    const job: RenderJob = {
      id: crypto.randomUUID(),
      title: title.slice(0, 80),
      source,
      status,
      width: widthRaw % 2 === 0 ? widthRaw : widthRaw - 1,
      height: heightRaw % 2 === 0 ? heightRaw : heightRaw - 1,
      fps: clampInt(req.body?.fps, 15, 60, 30),
      durationInFrames: clampInt(req.body?.durationInFrames, 15, 600, 120),
      code,
      sizeBytes: typeof req.body?.sizeBytes === 'number' ? req.body.sizeBytes : undefined,
      durationMs: typeof req.body?.durationMs === 'number' ? req.body.durationMs : undefined,
      sentToTelegram: Boolean(req.body?.sentToTelegram),
      createdAt: now,
      updatedAt: now,
    };

    jobs.unshift(job);
    if (jobs.length > MAX_JOBS) {
      jobs.length = MAX_JOBS;
    }

    res.status(201).json({ ok: true, job });
  });

  app.patch('/api/jobs/:id', defaultJson, (req, res) => {
    const target = jobs.find((j) => j.id === req.params.id);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Job tidak ditemukan.' });
      return;
    }

    const nextStatus = req.body?.status;
    if (
      nextStatus === 'queued' ||
      nextStatus === 'rendering' ||
      nextStatus === 'completed' ||
      nextStatus === 'failed'
    ) {
      target.status = nextStatus;
    }
    if (typeof req.body?.sizeBytes === 'number' && Number.isFinite(req.body.sizeBytes)) {
      target.sizeBytes = Math.max(0, Math.round(req.body.sizeBytes));
    }
    if (typeof req.body?.durationMs === 'number' && Number.isFinite(req.body.durationMs)) {
      target.durationMs = Math.max(0, Math.round(req.body.durationMs));
    }
    if (typeof req.body?.sentToTelegram === 'boolean') {
      target.sentToTelegram = req.body.sentToTelegram;
    }
    if (typeof req.body?.error === 'string') {
      target.error = req.body.error.slice(0, 400);
    }
    target.updatedAt = new Date().toISOString();

    res.json({ ok: true, job: target });
  });

  app.delete('/api/jobs/:id', (req, res) => {
    const idx = jobs.findIndex((j) => j.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Job tidak ditemukan.' });
      return;
    }
    jobs.splice(idx, 1);
    res.json({ ok: true });
  });

  app.post('/api/telegram/verify', defaultJson, async (req, res) => {
    const rawToken =
      typeof req.body?.token === 'string' && req.body.token.trim()
        ? req.body.token.trim()
        : (process.env.TELEGRAM_BOT_TOKEN || '').trim();

    if (!TELEGRAM_TOKEN_RE.test(rawToken)) {
      res.status(400).json({
        ok: false,
        error: 'Format token Bot Telegram tidak valid. Salin utuh dari @BotFather.',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const apiUrl = `https://api.telegram.org/bot${encodeURIComponent(rawToken)}/getMe`;
      const response = await fetch(apiUrl, { method: 'GET', signal: controller.signal });
      const data = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            description?: string;
            result?: { id?: number; username?: string; first_name?: string };
          }
        | null;

      if (!response.ok || !data?.ok || !data.result) {
        res.status(400).json({
          ok: false,
          error: data?.description || 'Token ditolak oleh server Telegram.',
        });
        return;
      }

      res.json({
        ok: true,
        id: data.result.id,
        username: data.result.username,
        firstName: data.result.first_name,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      res.status(502).json({
        ok: false,
        error: isTimeout
          ? 'Koneksi ke api.telegram.org timeout.'
          : 'Tidak dapat menghubungi server Telegram saat ini.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/telegram/send-video', videoJson, async (req, res) => {
    const rawToken =
      typeof req.body?.token === 'string' && req.body.token.trim()
        ? req.body.token.trim()
        : (process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
    const caption =
      typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 900) : '';
    const mimeRaw = typeof req.body?.mimeType === 'string' ? req.body.mimeType.split(';')[0].trim().toLowerCase() : 'video/webm';
    const videoBase64 = typeof req.body?.videoBase64 === 'string' ? req.body.videoBase64 : '';

    if (!TELEGRAM_TOKEN_RE.test(rawToken)) {
      res.status(400).json({ ok: false, error: 'Token Bot Telegram tidak valid.' });
      return;
    }
    if (!TELEGRAM_CHAT_ID_RE.test(chatId)) {
      res.status(400).json({
        ok: false,
        error: 'Chat ID Telegram harus berupa angka (contoh: 123456789 atau -100...).',
      });
      return;
    }
    if (!ALLOWED_VIDEO_MIMES.has(mimeRaw)) {
      res.status(400).json({ ok: false, error: 'Format video harus WebM atau MP4.' });
      return;
    }
    if (!videoBase64) {
      res.status(400).json({ ok: false, error: 'Data video kosong.' });
      return;
    }

    const buffer = Buffer.from(videoBase64, 'base64');
    if (buffer.byteLength < 512 || buffer.byteLength > 20 * 1024 * 1024) {
      res.status(400).json({
        ok: false,
        error: 'Ukuran video harus di antara 512 byte dan 20 MB.',
      });
      return;
    }

    const ext = mimeRaw === 'video/mp4' ? 'mp4' : 'webm';
    const form = new FormData();
    form.append('chat_id', chatId);
    if (caption) form.append('caption', caption);
    form.append('supports_streaming', 'true');
    form.append(
      'video',
      new Blob([buffer], { type: mimeRaw }),
      `remotion-render.${ext}`
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    try {
      const apiUrl = `https://api.telegram.org/bot${encodeURIComponent(rawToken)}/sendVideo`;
      const response = await fetch(apiUrl, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => null)) as
        | { ok?: boolean; description?: string; result?: { message_id?: number } }
        | null;

      if (!response.ok || !data?.ok) {
        res.status(400).json({
          ok: false,
          error: data?.description || 'Telegram menolak pengiriman video.',
        });
        return;
      }

      res.json({ ok: true, messageId: data.result?.message_id });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      res.status(502).json({
        ok: false,
        error: isTimeout
          ? 'Timeout mengirim video ke Telegram.'
          : 'Gagal terhubung ke API Telegram.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd && !fs.existsSync(path.join(distDir, 'index.html'))) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Remotion Telegram Studio berjalan di http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
