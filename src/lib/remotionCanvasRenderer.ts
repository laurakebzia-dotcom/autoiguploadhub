import { AnimationProps, CompositionSpec, PresetId } from '../types/studio';

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function interpolate(
  frame: number,
  inputRange: [number, number],
  outputRange: [number, number]
): number {
  const [inStart, inEnd] = inputRange;
  const [outStart, outEnd] = outputRange;
  if (inEnd === inStart) return outStart;
  const t = clamp01((frame - inStart) / (inEnd - inStart));
  return outStart + (outEnd - outStart) * t;
}

export function spring(frame: number, fps: number, damping = 12, stiffness = 120): number {
  if (frame <= 0) return 0;
  const t = frame / fps;
  const omega = Math.sqrt(stiffness);
  const zeta = damping / (2 * Math.sqrt(stiffness));
  if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    return (
      1 -
      Math.exp(-zeta * omega * t) *
        (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t))
    );
  }
  return 1 - Math.exp(-omega * t) * (1 + omega * t);
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 165;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function drawAnimationFrame(
  ctx: CanvasRenderingContext2D,
  presetId: PresetId,
  props: AnimationProps,
  spec: CompositionSpec,
  frame: number
) {
  const { width, height, fps, durationInFrames } = spec;
  const scaleFactor = Math.min(width, height) / 1080;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, props.bgStart || '#0F172A');
  grad.addColorStop(1, props.bgEnd || '#1E293B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const lightBg = isLightHex(props.bgStart || '#0F172A');
  const fgPrimary = lightBg ? '#0F172A' : '#FFFFFF';
  const fgMuted = lightBg ? '#475569' : '#CBD5E1';
  const accent = props.accentColor || '#0B84F3';

  if (presetId === 'kinetic-title') {
    const titleScale = spring(frame, fps, 12, 120);
    const titleOpacity = interpolate(frame, [0, 18], [0, 1]);
    const barWidth = interpolate(frame, [10, 48], [0, 320 * scaleFactor]);
    const subY = interpolate(frame, [18, 42], [28 * scaleFactor, 0]);
    const subOpacity = interpolate(frame, [18, 42], [0, 1]);

    // Subtle ambient ring motif
    ctx.save();
    ctx.strokeStyle = lightBg ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.07)';
    ctx.lineWidth = Math.max(2, 3 * scaleFactor);
    const ringR = 260 * scaleFactor * (0.9 + spring(frame, fps, 18, 70) * 0.12);
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(width / 2, height / 2 - 24 * scaleFactor);
    ctx.scale(titleScale, titleScale);
    ctx.globalAlpha = titleOpacity;
    ctx.fillStyle = fgPrimary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(92 * scaleFactor)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(props.headline || 'Halo Remotion', 0, 0, width * 0.86);
    ctx.restore();

    ctx.fillStyle = accent;
    roundedRect(
      ctx,
      width / 2 - barWidth / 2,
      height / 2 + 46 * scaleFactor,
      Math.max(0, barWidth),
      8 * scaleFactor,
      4 * scaleFactor
    );
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = subOpacity;
    ctx.fillStyle = fgMuted;
    ctx.textAlign = 'center';
    ctx.font = `500 ${Math.round(38 * scaleFactor)}px "DM Sans", sans-serif`;
    ctx.fillText(
      props.subline || 'Kode TSX dari Telegram langsung jadi video',
      width / 2,
      height / 2 + 114 * scaleFactor + subY,
      width * 0.84
    );
    ctx.restore();
  } else if (presetId === 'countdown-reels') {
    const second = Math.floor(frame / fps);
    const localFrame = frame % fps;
    const pop = spring(localFrame, fps, 11, 150);
    const ringProgress = interpolate(localFrame, [0, fps], [0, 1]);
    const isFinal = second >= 3;
    const label = isFinal ? props.headline || 'Mulai!' : String(3 - second);

    const cx = width / 2;
    const cy = height / 2 - 20 * scaleFactor;
    const radius = 210 * scaleFactor;

    ctx.strokeStyle = lightBg ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 14 * scaleFactor;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (isFinal ? 1 : ringProgress));
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    const sc = 0.78 + pop * 0.22;
    ctx.scale(sc, sc);
    ctx.fillStyle = isFinal ? accent : fgPrimary;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round((isFinal ? 74 : 186) * scaleFactor)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(label, 0, 0, radius * 1.75);
    ctx.restore();

    ctx.fillStyle = fgMuted;
    ctx.textAlign = 'center';
    ctx.font = `500 ${Math.round(34 * scaleFactor)}px "DM Sans", sans-serif`;
    ctx.fillText(
      props.subline || 'Render otomatis di Remotion v4',
      cx,
      cy + radius + 90 * scaleFactor,
      width * 0.84
    );
  } else if (presetId === 'logo-reveal') {
    const markSpring = spring(frame, fps, 14, 110);
    const rot = interpolate(markSpring, [0, 1], [-0.32, 0]);
    const textOpacity = interpolate(frame, [22, 46], [0, 1]);
    const textY = interpolate(frame, [22, 46], [20 * scaleFactor, 0]);

    const boxSize = 164 * scaleFactor;
    ctx.save();
    ctx.translate(width / 2, height / 2 - 90 * scaleFactor);
    ctx.scale(markSpring, markSpring);
    ctx.rotate(rot);
    ctx.fillStyle = accent;
    roundedRect(ctx, -boxSize / 2, -boxSize / 2, boxSize, boxSize, 36 * scaleFactor);
    ctx.fill();

    // Inner play triangle mark
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(-22 * scaleFactor, -34 * scaleFactor);
    ctx.lineTo(38 * scaleFactor, 0);
    ctx.lineTo(-22 * scaleFactor, 34 * scaleFactor);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = textOpacity;
    ctx.fillStyle = fgPrimary;
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(74 * scaleFactor)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(
      props.headline || 'Remotion Bot',
      width / 2,
      height / 2 + 78 * scaleFactor + textY,
      width * 0.85
    );
    ctx.fillStyle = fgMuted;
    ctx.font = `500 ${Math.round(32 * scaleFactor)}px "DM Sans", sans-serif`;
    ctx.fillText(
      props.subline || 'Motion graphics via Telegram',
      width / 2,
      height / 2 + 136 * scaleFactor + textY,
      width * 0.85
    );
    ctx.restore();
  } else if (presetId === 'metric-card') {
    const cardIn = spring(frame, fps, 14, 110);
    const targetVal = Number.isFinite(props.metricValue) ? props.metricValue : 1280;
    const count = Math.round(interpolate(frame, [10, Math.min(85, durationInFrames - 10)], [0, targetVal]));
    const progressW = interpolate(frame, [10, Math.min(85, durationInFrames - 10)], [0, 1]);

    const cardW = Math.min(width * 0.82, 820 * scaleFactor);
    const cardH = 420 * scaleFactor;
    const cardX = (width - cardW) / 2;
    const cardY = (height - cardH) / 2 + (1 - cardIn) * 60 * scaleFactor;

    ctx.save();
    ctx.globalAlpha = cardIn;
    ctx.fillStyle = '#FFFFFF';
    roundedRect(ctx, cardX, cardY, cardW, cardH, 28 * scaleFactor);
    ctx.fill();

    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'left';
    ctx.font = `600 ${Math.round(32 * scaleFactor)}px "DM Sans", sans-serif`;
    ctx.fillText(props.headline || 'Render Selesai', cardX + 64 * scaleFactor, cardY + 96 * scaleFactor, cardW - 128 * scaleFactor);

    ctx.fillStyle = accent;
    ctx.font = `700 ${Math.round(118 * scaleFactor)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(
      `${count.toLocaleString('id-ID')}${props.metricUnit || ''}`,
      cardX + 64 * scaleFactor,
      cardY + 230 * scaleFactor,
      cardW - 128 * scaleFactor
    );

    // Progress rail
    const railX = cardX + 64 * scaleFactor;
    const railY = cardY + 282 * scaleFactor;
    const railW = cardW - 128 * scaleFactor;
    ctx.fillStyle = '#E2E8F0';
    roundedRect(ctx, railX, railY, railW, 14 * scaleFactor, 7 * scaleFactor);
    ctx.fill();
    ctx.fillStyle = accent;
    roundedRect(ctx, railX, railY, Math.max(0, railW * progressW), 14 * scaleFactor, 7 * scaleFactor);
    ctx.fill();

    ctx.fillStyle = '#334155';
    ctx.font = `500 ${Math.round(28 * scaleFactor)}px "DM Sans", sans-serif`;
    ctx.fillText(
      props.subline || 'Target bulanan tercapai tepat waktu',
      cardX + 64 * scaleFactor,
      cardY + 356 * scaleFactor,
      cardW - 128 * scaleFactor
    );
    ctx.restore();
  } else if (presetId === 'lower-third') {
    const slideIn = spring(frame, fps, 16, 130);
    const exitStart = Math.max(fps, durationInFrames - 24);
    const exit = interpolate(frame, [exitStart, durationInFrames - 2], [1, 0]);
    const xOffset = interpolate(slideIn, [0, 1], [-120 * scaleFactor, 0]);

    // Subtle broadcast grid lines in backdrop
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    const step = 90 * scaleFactor;
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    ctx.restore();

    const boxW = Math.min(width * 0.72, 760 * scaleFactor);
    const boxH = 190 * scaleFactor;
    const bx = 92 * scaleFactor + xOffset;
    const by = height - boxH - 96 * scaleFactor;

    ctx.save();
    ctx.globalAlpha = slideIn * exit;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
    roundedRect(ctx, bx, by, boxW, boxH, 16 * scaleFactor);
    ctx.fill();

    ctx.fillStyle = accent;
    roundedRect(ctx, bx + 44 * scaleFactor, by + 32 * scaleFactor, 72 * scaleFactor, 6 * scaleFactor, 3 * scaleFactor);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.font = `700 ${Math.round(54 * scaleFactor)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(props.headline || 'Budi Santoso', bx + 44 * scaleFactor, by + 104 * scaleFactor, boxW - 88 * scaleFactor);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 ${Math.round(28 * scaleFactor)}px "DM Sans", sans-serif`;
    ctx.fillText(
      props.subline || 'Motion Engineer · Remotion Studio',
      bx + 44 * scaleFactor,
      by + 150 * scaleFactor,
      boxW - 88 * scaleFactor
    );
    ctx.restore();
  }

  ctx.restore();
}

export async function exportCanvasVideo(
  presetId: PresetId,
  props: AnimationProps,
  spec: CompositionSpec,
  onProgress?: (pct: number) => void
): Promise<{ blob: Blob; mimeType: string; durationMs: number }> {
  const started = performance.now();
  // Cap browser export resolution to keep encoding crisp & fast across devices
  const maxSide = 720;
  const ratio = Math.min(1, maxSide / Math.max(spec.width, spec.height));
  const outW = Math.max(320, Math.round((spec.width * ratio) / 2) * 2);
  const outH = Math.max(320, Math.round((spec.height * ratio) / 2) * 2);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung rendering Canvas 2D.');
  }

  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    throw new Error('Browser Anda belum mendukung perekaman video MediaRecorder.');
  }

  const preferredMimes = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  const chosenMime =
    preferredMimes.find((m) => MediaRecorder.isTypeSupported?.(m)) || 'video/webm';

  const stream = canvas.captureStream(spec.fps);
  const recorder = new MediaRecorder(stream, {
    mimeType: chosenMime,
    videoBitsPerSecond: 3_500_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: chosenMime.split(';')[0] }));
    };
    recorder.onerror = () => reject(new Error('Gagal merekam frame video di browser.'));
  });

  const renderSpec: CompositionSpec = {
    width: outW,
    height: outH,
    fps: spec.fps,
    durationInFrames: spec.durationInFrames,
  };

  recorder.start();
  const frameIntervalMs = 1000 / spec.fps;
  for (let f = 0; f < spec.durationInFrames; f++) {
    drawAnimationFrame(ctx, presetId, props, renderSpec, f);
    if (onProgress && (f % 3 === 0 || f === spec.durationInFrames - 1)) {
      onProgress(Math.round(((f + 1) / spec.durationInFrames) * 100));
    }
    await new Promise((r) => setTimeout(r, frameIntervalMs));
  }

  recorder.stop();
  const blob = await stopPromise;
  stream.getTracks().forEach((t) => t.stop());

  return {
    blob,
    mimeType: chosenMime.split(';')[0],
    durationMs: Math.round(performance.now() - started),
  };
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
