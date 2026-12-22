import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TELEGRAM_TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;
const TIKTOK_ALLOWED_HOSTS = new Set(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com']);
const TIKTOK_PROFILE_RE = /^\/@([A-Za-z0-9_.]{2,32})\/?$/;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/telegram/verify', async (req, res) => {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!TELEGRAM_TOKEN_RE.test(rawToken)) {
      res.status(400).json({
        ok: false,
        error: 'Format token Bot Telegram tidak valid. Pastikan salin utuh dari @BotFather.',
      });
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);

    try {
      const apiUrl = `https://api.telegram.org/bot${encodeURIComponent(rawToken)}/getMe`;
      const response = await fetch(apiUrl, {
        method: 'GET',
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            description?: string;
            result?: {
              id?: number;
              username?: string;
              first_name?: string;
              can_join_groups?: boolean;
            };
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
        canJoinGroups: data.result.can_join_groups,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      res.status(502).json({
        ok: false,
        error: isTimeout
          ? 'Koneksi ke api.telegram.org timeout. Coba lagi.'
          : 'Tidak dapat menghubungi server Telegram saat ini.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/tiktok/check', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Link profile TikTok belum diisi.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    } catch {
      res.status(400).json({ ok: false, error: 'Format URL tidak valid.' });
      return;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ ok: false, error: 'URL harus memakai skema https:// atau http://.' });
      return;
    }

    const host = parsed.hostname.toLowerCase();
    if (!TIKTOK_ALLOWED_HOSTS.has(host)) {
      res.status(400).json({ ok: false, error: 'Domain harus tiktok.com.' });
      return;
    }

    const match = parsed.pathname.match(TIKTOK_PROFILE_RE);
    if (!match) {
      res.status(400).json({
        ok: false,
        error: 'Format harus mengarah ke profil: https://www.tiktok.com/@username',
      });
      return;
    }

    const username = match[1];
    const normalizedUrl = `https://www.tiktok.com/@${username}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    try {
      const response = await fetch(normalizedUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        signal: controller.signal,
      });

      res.json({
        ok: true,
        username,
        normalizedUrl,
        reachable: response.status >= 200 && response.status < 400,
        httpStatus: response.status,
      });
    } catch {
      res.json({
        ok: true,
        username,
        normalizedUrl,
        reachable: false,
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
    console.log(`TikGram VPS Bot server berjalan di http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
