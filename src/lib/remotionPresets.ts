import { AnimationPreset, AnimationProps } from '../types/studio';

function escapeSingle(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export const ANIMATION_PRESETS: AnimationPreset[] = [
  {
    id: 'kinetic-title',
    name: 'Tipografi Kinetik',
    description: 'Judul masuk dengan spring scale dan garis aksen bergerak untuk intro Reels atau YouTube.',
    defaultSpec: { width: 1080, height: 1920, fps: 30, durationInFrames: 120 },
    defaultProps: {
      headline: 'Halo Remotion',
      subline: 'Kode TSX dari Telegram langsung jadi video',
      accentColor: '#0B84F3',
      bgStart: '#0F172A',
      bgEnd: '#1E293B',
      metricValue: 100,
      metricUnit: '%',
    },
    buildCode: (p: AnimationProps) => `import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function UserAnimation() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titleScale = spring({ frame, fps, config: { damping: 12, stiffness: 120 } });
  const titleOpacity = interpolate(frame, [0, 18], [0, 1], { extrapolateRight: 'clamp' });
  const barWidth = interpolate(frame, [10, 48], [0, 320], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const subY = interpolate(frame, [18, 42], [28, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const subOpacity = interpolate(frame, [18, 42], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(145deg, ${escapeSingle(p.bgStart)} 0%, ${escapeSingle(p.bgEnd)} 100%)',
        justifyContent: 'center',
        alignItems: 'center',
        color: '#FFFFFF',
        fontFamily: 'Plus Jakarta Sans, sans-serif',
      }}
    >
      <div style={{ textAlign: 'center', padding: 64 }}>
        <div style={{ transform: \`scale(\${titleScale})\`, opacity: titleOpacity, fontSize: 92, fontWeight: 700, letterSpacing: -2 }}>
          ${escapeSingle(p.headline)}
        </div>
        <div style={{ width: barWidth, height: 8, backgroundColor: '${escapeSingle(p.accentColor)}', margin: '28px auto', borderRadius: 4 }} />
        <div style={{ transform: \`translateY(\${subY}px)\`, opacity: subOpacity, fontSize: 38, color: '#CBD5E1' }}>
          ${escapeSingle(p.subline)}
        </div>
      </div>
    </AbsoluteFill>
  );
}`,
  },
  {
    id: 'countdown-reels',
    name: 'Countdown 3-2-1',
    description: 'Hitung mundur tegas dengan ring progres melingkar untuk pembuka video pendek 9:16.',
    defaultSpec: { width: 1080, height: 1920, fps: 30, durationInFrames: 120 },
    defaultProps: {
      headline: 'Mulai Sekarang',
      subline: 'Render otomatis di Remotion v4',
      accentColor: '#0B84F3',
      bgStart: '#0B1120',
      bgEnd: '#172554',
      metricValue: 3,
      metricUnit: 's',
    },
    buildCode: (p: AnimationProps) => `import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function UserAnimation() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const second = Math.floor(frame / fps);
  const localFrame = frame % fps;
  const label = second < 3 ? String(3 - second) : '${escapeSingle(p.headline)}';
  const pop = spring({ frame: localFrame, fps, config: { damping: 11, stiffness: 150 } });
  const ringProgress = interpolate(localFrame, [0, fps], [0, 1], { extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(180deg, ${escapeSingle(p.bgStart)} 0%, ${escapeSingle(p.bgEnd)} 100%)',
        justifyContent: 'center',
        alignItems: 'center',
        color: '#FFFFFF',
        fontFamily: 'Plus Jakarta Sans, sans-serif',
      }}
    >
      <div style={{ transform: \`scale(\${0.78 + pop * 0.22})\`, textAlign: 'center' }}>
        <div style={{ fontSize: second < 3 ? 220 : 86, fontWeight: 700, color: second < 3 ? '#FFFFFF' : '${escapeSingle(p.accentColor)}' }}>
          {label}
        </div>
        <div style={{ fontSize: 34, color: '#CBD5E1', marginTop: 24 }}>
          ${escapeSingle(p.subline)} ({Math.round(ringProgress * 100)}%)
        </div>
      </div>
    </AbsoluteFill>
  );
}`,
  },
  {
    id: 'logo-reveal',
    name: 'Logo Reveal',
    description: 'Bingkai geometris berputar masuk diikuti nama brand dan tagline bersih.',
    defaultSpec: { width: 1080, height: 1080, fps: 30, durationInFrames: 90 },
    defaultProps: {
      headline: 'Remotion Bot',
      subline: 'Motion graphics via Telegram',
      accentColor: '#16A34A',
      bgStart: '#F8FAFC',
      bgEnd: '#E2E8F0',
      metricValue: 60,
      metricUnit: 'fps',
    },
    buildCode: (p: AnimationProps) => `import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function UserAnimation() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const markSpring = spring({ frame, fps, config: { damping: 14, stiffness: 110 } });
  const rot = interpolate(markSpring, [0, 1], [-18, 0]);
  const textOpacity = interpolate(frame, [22, 46], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(135deg, ${escapeSingle(p.bgStart)} 0%, ${escapeSingle(p.bgEnd)} 100%)',
        justifyContent: 'center',
        alignItems: 'center',
        color: '#0F172A',
        fontFamily: 'Plus Jakarta Sans, sans-serif',
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            width: 156,
            height: 156,
            borderRadius: 36,
            backgroundColor: '${escapeSingle(p.accentColor)}',
            margin: '0 auto 36px',
            transform: \`scale(\${markSpring}) rotate(\${rot}deg)\`,
          }}
        />
        <div style={{ opacity: textOpacity, fontSize: 72, fontWeight: 700, letterSpacing: -1.5 }}>
          ${escapeSingle(p.headline)}
        </div>
        <div style={{ opacity: textOpacity, fontSize: 30, color: '#475569', marginTop: 12 }}>
          ${escapeSingle(p.subline)}
        </div>
      </div>
    </AbsoluteFill>
  );
}`,
  },
  {
    id: 'metric-card',
    name: 'Kartu Angka',
    description: 'Animasi penghitung metrik naik mulus dengan progress bar untuk laporan visual.',
    defaultSpec: { width: 1080, height: 1080, fps: 30, durationInFrames: 120 },
    defaultProps: {
      headline: 'Render Selesai',
      subline: 'Target bulanan tercapai tepat waktu',
      accentColor: '#0B84F3',
      bgStart: '#0F172A',
      bgEnd: '#1E293B',
      metricValue: 1280,
      metricUnit: '+',
    },
    buildCode: (p: AnimationProps) => `import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function UserAnimation() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardIn = spring({ frame, fps, config: { damping: 14, stiffness: 110 } });
  const count = Math.round(
    interpolate(frame, [10, 75], [0, ${Number.isFinite(p.metricValue) ? p.metricValue : 1280}], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    })
  );

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(145deg, ${escapeSingle(p.bgStart)} 0%, ${escapeSingle(p.bgEnd)} 100%)',
        justifyContent: 'center',
        alignItems: 'center',
        fontFamily: 'Plus Jakarta Sans, sans-serif',
      }}
    >
      <div
        style={{
          width: 780,
          padding: 72,
          borderRadius: 28,
          backgroundColor: '#FFFFFF',
          transform: \`translateY(\${(1 - cardIn) * 60}px)\`,
          opacity: cardIn,
        }}
      >
        <div style={{ fontSize: 32, color: '#64748B', fontWeight: 600 }}>${escapeSingle(p.headline)}</div>
        <div style={{ fontSize: 132, color: '${escapeSingle(p.accentColor)}', fontWeight: 700, margin: '16px 0' }}>
          {count.toLocaleString('id-ID')}${escapeSingle(p.metricUnit)}
        </div>
        <div style={{ fontSize: 28, color: '#334155' }}>${escapeSingle(p.subline)}</div>
      </div>
    </AbsoluteFill>
  );
}`,
  },
  {
    id: 'lower-third',
    name: 'Lower Third',
    description: 'Banner nama dan jabatan bergaya siaran 16:9 yang masuk dari sisi kiri.',
    defaultSpec: { width: 1920, height: 1080, fps: 30, durationInFrames: 120 },
    defaultProps: {
      headline: 'Budi Santoso',
      subline: 'Motion Engineer · Remotion Studio',
      accentColor: '#0B84F3',
      bgStart: '#0F172A',
      bgEnd: '#1E293B',
      metricValue: 16,
      metricUnit: ':9',
    },
    buildCode: (p: AnimationProps) => `import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function UserAnimation() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const slideIn = spring({ frame, fps, config: { damping: 16, stiffness: 130 } });
  const exit = interpolate(frame, [95, 118], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const x = interpolate(slideIn, [0, 1], [-120, 0]);

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(120deg, ${escapeSingle(p.bgStart)} 0%, ${escapeSingle(p.bgEnd)} 100%)',
        justifyContent: 'flex-end',
        padding: 96,
        fontFamily: 'Plus Jakarta Sans, sans-serif',
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          flexDirection: 'column',
          alignSelf: 'flex-start',
          padding: '28px 44px',
          backgroundColor: 'rgba(15, 23, 42, 0.88)',
          borderRadius: 16,
          transform: \`translateX(\${x}px)\`,
          opacity: slideIn * exit,
        }}
      >
        <div style={{ width: 72, height: 6, backgroundColor: '${escapeSingle(p.accentColor)}', marginBottom: 16, borderRadius: 3 }} />
        <div style={{ fontSize: 56, fontWeight: 700, color: '#FFFFFF' }}>${escapeSingle(p.headline)}</div>
        <div style={{ fontSize: 28, color: '#CBD5E1', marginTop: 6 }}>${escapeSingle(p.subline)}</div>
      </div>
    </AbsoluteFill>
  );
}`,
  },
];
