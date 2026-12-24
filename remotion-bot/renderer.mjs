import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { getCompositions, renderMedia, selectComposition } from '@remotion/renderer';
import {
  clampCompositionSpec,
  detectStandaloneRoot,
  extractCompositionId,
  validateAnimationCode,
} from './validator.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const JOBS_ROOT = path.resolve(__dirname, 'jobs');

function resolveSafeJobDir(jobId) {
  const safeId = String(jobId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId) {
    throw new Error('Job ID tidak valid.');
  }
  const target = path.resolve(JOBS_ROOT, safeId);
  if (!target.startsWith(JOBS_ROOT + path.sep)) {
    throw new Error('Akses direktori di luar folder jobs ditolak.');
  }
  return target;
}

function normalizeUserModule(code) {
  const hasNamed = /export\s+(?:function|const|class)\s+UserAnimation\b/.test(code);
  const hasDefault = /export\s+default\b/.test(code);
  if (hasNamed && !hasDefault) {
    return `${code}\n\nexport default UserAnimation;\n`;
  }
  return code;
}

function buildRootFile(spec) {
  return `import React from 'react';
import { Composition } from 'remotion';
import UserAnimation from './UserAnimation';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="TelegramAnim"
      component={UserAnimation}
      durationInFrames={${spec.durationInFrames}}
      fps={${spec.fps}}
      width={${spec.width}}
      height={${spec.height}}
    />
  );
};
`;
}

const ENTRY_FILE = `import { registerRoot } from 'remotion';
import { RemotionRoot } from './Root';

registerRoot(RemotionRoot);
`;

export async function renderRemotionAnimation({
  code,
  spec: rawSpec,
  envLimits = {},
  timeoutMs = 600_000,
  onProgress,
}) {
  const validation = validateAnimationCode(code);
  if (!validation.ok) {
    throw new Error(`Validasi gagal: ${validation.errors.join(' | ')}`);
  }

  const isStandalone = detectStandaloneRoot(code);
  const maxFrames = Number(envLimits.maxFrames) || 3600;
  const maxWidth = Number(envLimits.maxWidth) || 1920;
  const maxHeight = Number(envLimits.maxHeight) || 1920;

  const spec = clampCompositionSpec(rawSpec, envLimits);
  const jobId = crypto.randomUUID();
  const jobDir = resolveSafeJobDir(jobId);
  const srcDir = path.join(jobDir, 'src');
  const outputPath = path.join(jobDir, 'output.mp4');

  await fs.mkdir(srcDir, { recursive: true });
  let entryPoint;
  if (isStandalone) {
    // File mandiri sudah memanggil registerRoot() dan <Composition>, jalankan langsung sebagai entry TSX
    entryPoint = path.join(srcDir, 'index.tsx');
    await fs.writeFile(entryPoint, code, 'utf8');
  } else {
    entryPoint = path.join(srcDir, 'index.ts');
    await fs.writeFile(entryPoint, ENTRY_FILE, 'utf8');
    await fs.writeFile(path.join(srcDir, 'Root.tsx'), buildRootFile(spec), 'utf8');
    await fs.writeFile(
      path.join(srcDir, 'UserAnimation.tsx'),
      normalizeUserModule(code),
      'utf8'
    );
  }

  const startedAt = Date.now();
  const timeoutPromise = new Promise((_, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Render melebihi batas waktu (${Math.round(timeoutMs / 1000)} detik).`));
    }, timeoutMs);
    timer.unref?.();
  });

  const renderTask = (async () => {
    if (onProgress) await onProgress({ stage: 'bundling', progress: 5 });

    const serveUrl = await bundle({
      entryPoint,
      outDir: path.join(jobDir, 'bundle'),
    });

    if (onProgress) await onProgress({ stage: 'selecting', progress: 20 });

    let composition;
    if (isStandalone) {
      const detectedId = extractCompositionId(code);
      if (detectedId) {
        composition = await selectComposition({ serveUrl, id: detectedId });
      } else {
        const list = await getCompositions(serveUrl);
        if (!list.length) {
          throw new Error('Tidak ditemukan <Composition> di dalam file registerRoot().');
        }
        composition = list[0];
      }

      if (composition.durationInFrames > maxFrames) {
        throw new Error(
          `Durasi komposisi "${composition.id}" terlalu panjang (${composition.durationInFrames} frame, batas MAX_DURATION_FRAMES=${maxFrames}).`
        );
      }
      if (composition.width > maxWidth || composition.height > maxHeight) {
        throw new Error(
          `Resolusi komposisi "${composition.id}" terlalu besar (${composition.width}x${composition.height}, maks ${maxWidth}x${maxHeight}).`
        );
      }
    } else {
      composition = await selectComposition({
        serveUrl,
        id: 'TelegramAnim',
      });
    }

    const actualSpec = {
      id: composition.id,
      width: composition.width,
      height: composition.height,
      fps: composition.fps,
      durationInFrames: composition.durationInFrames,
    };

    let lastReported = -1;
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      pixelFormat: 'yuv420p',
      outputLocation: outputPath,
      concurrency: Math.max(1, Number(process.env.RENDER_CONCURRENCY) || 1),
      onProgress: async ({ progress }) => {
        const pct = Math.min(99, Math.max(20, Math.round(20 + progress * 79)));
        if (onProgress && pct >= lastReported + 15) {
          lastReported = pct;
          await onProgress({
            stage: 'rendering',
            progress: pct,
            spec: actualSpec,
          });
        }
      },
    });

    const stat = await fs.stat(outputPath);
    if (!stat.isFile() || stat.size < 1024) {
      throw new Error('File output MP4 kosong atau gagal dibuat.');
    }

    return {
      jobId,
      jobDir,
      outputPath,
      spec: actualSpec,
      sizeBytes: stat.size,
      durationMs: Date.now() - startedAt,
    };
  })();

  try {
    return await Promise.race([renderTask, timeoutPromise]);
  } catch (err) {
    await cleanupJobDir(jobDir);
    throw err;
  }
}

export async function cleanupJobDir(jobDir) {
  if (!jobDir) return;
  const resolved = path.resolve(jobDir);
  if (!resolved.startsWith(JOBS_ROOT + path.sep)) return;
  await fs.rm(resolved, { recursive: true, force: true }).catch(() => {});
}
