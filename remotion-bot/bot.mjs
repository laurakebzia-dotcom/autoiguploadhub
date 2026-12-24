import 'dotenv/config';
import fs from 'node:fs/promises';
import { Telegraf } from 'telegraf';
import {
  clampCompositionSpec,
  extractCodeFromTelegramMessage,
  validateAnimationCode,
} from './validator.mjs';
import { cleanupJobDir, renderRemotionAnimation } from './renderer.mjs';

const TOKEN = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
if (!TOKEN) {
  console.error('TELEGRAM_BOT_TOKEN belum diatur di file .env');
  process.exit(1);
}

const ALLOWED_IDS = new Set(
  (process.env.ALLOWED_ADMIN_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s))
);

const ENV_LIMITS = {
  maxWidth: Number(process.env.MAX_WIDTH) || 1920,
  maxHeight: Number(process.env.MAX_HEIGHT) || 1920,
  maxFps: Number(process.env.MAX_FPS) || 60,
  maxFrames: Number(process.env.MAX_DURATION_FRAMES) || 3600,
};
const RENDER_TIMEOUT_MS = Number(process.env.RENDER_TIMEOUT_MS) || 600_000;

const STARTER_TEMPLATE = `import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function UserAnimation() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const scale = spring({ frame, fps, config: { damping: 12, stiffness: 120 } });
  const opacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
        justifyContent: 'center',
        alignItems: 'center',
        color: '#FFFFFF',
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ transform: \`scale(\${scale})\`, opacity, textAlign: 'center', padding: 48 }}>
        <div style={{ fontSize: 82, fontWeight: 700, letterSpacing: -2 }}>Halo Remotion</div>
        <div style={{ fontSize: 34, color: '#38BDF8', marginTop: 18 }}>
          Dirender otomatis lewat Bot Telegram
        </div>
      </div>
    </AbsoluteFill>
  );
}`;

const userSpecs = new Map();
const queue = [];
let activeJob = null;

function isAuthorized(ctx) {
  if (ALLOWED_IDS.size === 0) return false;
  const uid = String(ctx.from?.id || '');
  return ALLOWED_IDS.has(uid);
}

function getSpecForUser(userId) {
  return (
    userSpecs.get(userId) ||
    clampCompositionSpec({ width: 1080, height: 1920, fps: 30, durationInFrames: 120 }, ENV_LIMITS)
  );
}

async function processQueue(bot) {
  if (activeJob || queue.length === 0) return;
  const job = queue.shift();
  activeJob = job;

  let statusMsg = null;
  let rendered = null;
  try {
    const startText = job.isStandalone
      ? `Memproses file Remotion mandiri${job.compositionId ? ` (${job.compositionId})` : ''}...`
      : `Memproses animasi Remotion (${job.spec.width}x${job.spec.height} @ ${job.spec.fps}fps, ${job.spec.durationInFrames} frame)...`;
    statusMsg = await bot.telegram.sendMessage(job.chatId, startText);

    const updateProgress = async ({ stage, progress, spec }) => {
      if (!statusMsg) return;
      const label =
        stage === 'bundling'
          ? 'Bundling proyek Remotion'
          : stage === 'selecting'
            ? 'Menyiapkan komposisi'
            : spec
              ? `Merender ${spec.id || 'video'} (${spec.width}x${spec.height} @ ${spec.fps}fps, ${spec.durationInFrames} frame)`
              : 'Merender frame ke MP4';
      await bot.telegram
        .editMessageText(
          job.chatId,
          statusMsg.message_id,
          undefined,
          `${label}... ${progress}%`
        )
        .catch(() => {});
    };

    rendered = await renderRemotionAnimation({
      code: job.code,
      spec: job.spec,
      envLimits: ENV_LIMITS,
      timeoutMs: RENDER_TIMEOUT_MS,
      onProgress: updateProgress,
    });

    await bot.telegram.sendVideo(
      job.chatId,
      { source: rendered.outputPath },
      {
        caption: [
          `Selesai dirender di Remotion`,
          `${rendered.spec.width}x${rendered.spec.height} · ${rendered.spec.fps} fps · ${rendered.spec.durationInFrames} frame`,
          `Ukuran: ${(rendered.sizeBytes / (1024 * 1024)).toFixed(2)} MB · Waktu: ${(rendered.durationMs / 1000).toFixed(1)}s`,
        ].join('\n'),
        supports_streaming: true,
      }
    );

    if (statusMsg) {
      await bot.telegram
        .deleteMessage(job.chatId, statusMsg.message_id)
        .catch(() => {});
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[render error]', message);
    const errorReply = `Render gagal:\n${message.slice(0, 700)}`;
    if (statusMsg) {
      await bot.telegram
        .editMessageText(job.chatId, statusMsg.message_id, undefined, errorReply)
        .catch(() => bot.telegram.sendMessage(job.chatId, errorReply));
    } else {
      await bot.telegram.sendMessage(job.chatId, errorReply).catch(() => {});
    }
  } finally {
    if (rendered?.jobDir) {
      await cleanupJobDir(rendered.jobDir);
    }
    activeJob = null;
    if (queue.length > 0) {
      setImmediate(() => processQueue(bot));
    }
  }
}

async function enqueueRender(ctx, rawCode) {
  const code = extractCodeFromTelegramMessage(rawCode);
  const validation = validateAnimationCode(code);
  if (!validation.ok) {
    await ctx.reply(
      `Kode ditolak oleh validasi keamanan:\n- ${validation.errors.join('\n- ')}`
    );
    return;
  }

  const spec = getSpecForUser(ctx.from.id);
  queue.push({
    chatId: ctx.chat.id,
    userId: ctx.from.id,
    code,
    spec,
    isStandalone: validation.mode === 'standalone',
    compositionId: validation.compositionId || null,
  });

  const pos = queue.length + (activeJob ? 1 : 0);
  if (activeJob) {
    await ctx.reply(`Kode valid. Masuk antrian posisi #${pos}.`);
  }
  processQueue(bot);
}

const bot = new Telegraf(TOKEN);

bot.command('myid', (ctx) => ctx.reply(`ID Telegram Anda: ${ctx.from?.id}`));

bot.use(async (ctx, next) => {
  if (!isAuthorized(ctx)) {
    const hint =
      ALLOWED_IDS.size === 0
        ? 'ALLOWED_ADMIN_IDS belum diisi di .env VPS.'
        : 'Akun ini tidak ada di ALLOWED_ADMIN_IDS.';
    await ctx.reply(`Akses ditolak. ${hint}\nID Telegram Anda: ${ctx.from?.id}`);
    return;
  }
  return next();
});

bot.start(async (ctx) => {
  const spec = getSpecForUser(ctx.from.id);
  await ctx.reply(
    [
      'Remotion × Telegram Bot aktif.',
      '',
      'Kirim kode komponen React/TSX Remotion (langsung sebagai teks, blok ```tsx ... ```, atau upload file .tsx/.jsx) untuk dirender menjadi video MP4.',
      '',
      'Perintah:',
      '/template — Ambil contoh kode Remotion siap pakai',
      '/spec <lebar> <tinggi> <fps> <frame> — Atur ukuran & durasi video',
      '/status — Cek antrian render & pengaturan aktif',
      '/myid — Lihat ID Telegram Anda',
      '',
      `Pengaturan aktif: ${spec.width}x${spec.height} · ${spec.fps} fps · ${spec.durationInFrames} frame`,
    ].join('\n')
  );
});

bot.command('template', async (ctx) => {
  await ctx.reply(`Salin, ubah teks/warna sesuka Anda, lalu kirim kembali:\n\n\`\`\`tsx\n${STARTER_TEMPLATE}\n\`\`\``, {
    parse_mode: 'Markdown',
  });
});

bot.command('spec', async (ctx) => {
  const parts = String(ctx.message.text || '').trim().split(/\s+/).slice(1);
  if (parts.length < 4) {
    const cur = getSpecForUser(ctx.from.id);
    await ctx.reply(
      `Format: /spec <lebar> <tinggi> <fps> <frame>\nContoh Reels: /spec 1080 1920 30 150\nContoh Landscape: /spec 1920 1080 30 150\nAktif: ${cur.width}x${cur.height} ${cur.fps}fps ${cur.durationInFrames} frame`
    );
    return;
  }
  const next = clampCompositionSpec(
    { width: parts[0], height: parts[1], fps: parts[2], durationInFrames: parts[3] },
    ENV_LIMITS
  );
  userSpecs.set(ctx.from.id, next);
  await ctx.reply(
    `Pengaturan render disimpan: ${next.width}x${next.height} · ${next.fps} fps · ${next.durationInFrames} frame (${(next.durationInFrames / next.fps).toFixed(1)}s).`
  );
});

bot.command('status', async (ctx) => {
  const cur = getSpecForUser(ctx.from.id);
  await ctx.reply(
    [
      `Status worker: ${activeJob ? 'Sedang merender 1 video' : 'Siap menerima kode'}`,
      `Antrian menunggu: ${queue.length}`,
      `Spesifikasi Anda: ${cur.width}x${cur.height} · ${cur.fps} fps · ${cur.durationInFrames} frame`,
    ].join('\n')
  );
});

bot.on('document', async (ctx) => {
  const doc = ctx.message.document;
  if (!doc) return;
  if (!/\.(tsx|ts|jsx|js)$/i.test(doc.file_name || '')) {
    await ctx.reply('Kirim file animasi berformat .tsx, .ts, .jsx, atau .js.');
    return;
  }
  if (doc.file_size && doc.file_size > 110_000) {
    await ctx.reply('Ukuran file terlalu besar (maksimal 110 KB).');
    return;
  }
  const link = await ctx.telegram.getFileLink(doc.file_id);
  const res = await fetch(link.href);
  if (!res.ok) {
    await ctx.reply('Gagal mengunduh file dari Telegram.');
    return;
  }
  const content = await res.text();
  await enqueueRender(ctx, content);
});

bot.on('text', async (ctx) => {
  const text = ctx.message.text || '';
  if (text.startsWith('/')) return;
  if (text.length < 30 && !text.includes('export')) {
    await ctx.reply('Kirim kode komponen Remotion (atau ketik /template untuk contoh siap pakai).');
    return;
  }
  await enqueueRender(ctx, text);
});

bot.catch((err) => {
  console.error('[telegram error]', err);
});

bot.launch();
console.log('Remotion × Telegram Bot berjalan...');

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
