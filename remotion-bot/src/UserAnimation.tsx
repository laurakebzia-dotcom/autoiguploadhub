import React from 'react';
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
      <div style={{ transform: `scale(${scale})`, opacity, textAlign: 'center', padding: 48 }}>
        <div style={{ fontSize: 82, fontWeight: 700, letterSpacing: -2 }}>Halo Remotion</div>
        <div style={{ fontSize: 34, color: '#38BDF8', marginTop: 18 }}>
          Dirender otomatis lewat Bot Telegram
        </div>
      </div>
    </AbsoluteFill>
  );
}
