import React from "react";
import {
  AbsoluteFill, Audio, Composition, Easing, Sequence, interpolate,
  random, registerRoot, spring, staticFile, useCurrentFrame, useVideoConfig,
} from "remotion";

// ====== PENGATURAN ======
const FPS = 60;
// Setelah voiceover ada: taruh di folder public/ lalu tulis "voice.mp3"
const AUDIO: string | null = null;
// Durasi tiap adegan (detik). Sesuaikan dengan voiceover.
const DETIK = [3.6, 8.4, 6.4, 2.4, 5.6, 5.2, 3.2, 7.2, 4, 4];

// ====== WARNA ======
const INK = "#3b1f3f", KAYU = "#9a5a2e", KAYU2 = "#bd7a40", EMAS = "#f2c14e";
const KULIT = "#f4c39a", MERAH = "#c8473d", BIRU = "#2f6f8f", HIJAU = "#3e7d5a";
const S = { stroke: INK, strokeWidth: 9, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

const clamp = { extrapolateLeft: "clamp" as const, extrapolateRight: "clamp" as const };
const tween = (f: number, a: number, b: number, from = 0, to = 1) =>
  interpolate(f, [a, b], [from, to], { ...clamp, easing: Easing.inOut(Easing.cubic) });

// ====== KOMPONEN ======
const Ruang: React.FC<{ dinding?: string }> = ({ dinding = "#6b3f69" }) => (
  <g>
    <rect x={-300} y={-300} width={1680} height={2520} fill={dinding} />
    {[0, 1, 2, 3, 4, 5].map((i) => (
      <rect key={i} x={i * 200 - 20} y={-300} width={70} height={1700} fill="#fff" opacity={0.06} />
    ))}
    <rect x={-300} y={1400} width={1680} height={820} fill="#d9a066" />
    {[1480, 1600, 1760].map((y) => <line key={y} x1={-300} x2={1380} y1={y} y2={y} {...S} opacity={0.35} />)}
    {[130, 950].map((x) => <Lilin key={x} x={x} y={720} />)}
  </g>
);

const Lilin: React.FC<{ x: number; y: number }> = ({ x, y }) => {
  const f = useCurrentFrame();
  const api = 1 + Math.sin(f / 5 + x) * 0.1;
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={120} cy={-40} fill={EMAS} opacity={0.14 * api} />
      <rect x={-18} width={36} height={130} fill="#fff4d6" {...S} />
      <path d="M0 -80 Q35 -25 0 -8 Q-35 -25 0 -80Z" fill={EMAS} transform={`scale(1 ${api})`} {...S} />
    </g>
  );
};

type Muka = "senang" | "kaget" | "lelah";
const Orang: React.FC<{ x: number; y: number; baju: string; s?: number; muka?: Muka; seed?: number }> =
  ({ x, y, baju, s = 1, muka = "senang", seed = 1 }) => {
    const f = useCurrentFrame();
    const napas = Math.sin(f / 18 + seed * 3) * 6;
    const kedip = (f + seed * 47) % 170 < 8;
    return (
      <g transform={`translate(${x} ${y}) scale(${s})`}>
        <ellipse cy={5} rx={130} ry={24} fill={INK} opacity={0.25} />
        <path d="M-70 0V-90M70 0V-90" {...S} strokeWidth={34} />
        <g transform={`translate(0 ${napas})`}>
          <path d="M-120 -80 Q-100 -300 0 -310 Q100 -300 120 -80Z" fill={baju} {...S} />
          <ellipse cy={-410} rx={115} ry={125} fill={KULIT} {...S} />
          <path d="M-115 -430 Q-120 -580 0 -555 Q120 -580 115 -430 Q50 -500 -115 -430Z" fill="#eee6dc" {...S} />
          {[-42, 42].map((ex) => kedip || muka === "lelah"
            ? <path key={ex} d={`M${ex - 18} -410h36`} {...S} />
            : <circle key={ex} cx={ex} cy={-412} r={muka === "kaget" ? 20 : 13} fill={INK} />)}
          {muka === "senang" && <path d="M-35 -355 Q0 -322 35 -355" fill="none" {...S} />}
          {muka === "kaget" && <ellipse cy={-343} rx={24} ry={32} fill={INK} />}
          {muka === "lelah" && <path d="M-35 -340 Q0 -370 35 -340" fill="none" {...S} />}
        </g>
      </g>
    );
  };

// Boneka "Turk": asal (0,0) ada di atas lemari
const Boneka: React.FC<{ lirik?: number; lengan?: number }> = ({ lirik = 0, lengan = 0 }) => (
  <g>
    <path d="M-170 0 Q-160 -250 0 -260 Q160 -250 170 0Z" fill={MERAH} {...S} />
    <ellipse cy={-340} rx={105} ry={115} fill="#d99a68" {...S} />
    <path d="M-135 -400 Q-130 -540 0 -530 Q130 -540 135 -400 Q0 -450 -135 -400Z" fill="#fff4e0" {...S} />
    <circle cy={-465} r={24} fill={BIRU} {...S} />
    {[-40, 40].map((x) => (
      <g key={x}>
        <ellipse cx={x} cy={-350} rx={24} ry={18} fill="#fff" {...S} strokeWidth={6} />
        <circle cx={x + lirik * 11} cy={-350} r={9} fill={INK} />
      </g>
    ))}
    <path d="M-70 -300 Q0 -270 70 -300 Q40 -200 0 -205 Q-40 -200 -70 -300Z" fill={INK} />
    <g transform={`translate(110 -180) rotate(${lengan})`}>
      <path d="M0 0 Q110 40 90 150" fill="none" {...S} strokeWidth={60} />
      <path d="M0 0 Q110 40 90 150" fill="none" stroke={MERAH} strokeWidth={42} strokeLinecap="round" />
      <circle cx={90} cy={165} r={34} fill="#d99a68" {...S} />
    </g>
  </g>
);

const Gigi: React.FC<{ x: number; y: number; r: number; arah?: number }> = ({ x, y, r, arah = 1 }) => {
  const f = useCurrentFrame();
  return (
    <g transform={`translate(${x} ${y}) rotate(${f * arah * 0.8})`}>
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x={-14} y={-r - 20} width={28} height={36} fill={EMAS} transform={`rotate(${i * 45})`} {...S} strokeWidth={6} />
      ))}
      <circle r={r} fill={EMAS} {...S} />
      <circle r={r / 3} fill={INK} />
    </g>
  );
};

const Papan: React.FC<{ langkah?: number }> = ({ langkah = 0 }) => (
  <g>
    <rect x={-240} y={-50} width={480} height={50} fill="#fff4e0" {...S} />
    {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => i % 2 === 0 && <rect key={i} x={-240 + i * 60} y={-46} width={60} height={42} fill={INK} />)}
    {[-180, -60, 90, 180].map((x, i) => (
      <g key={x} transform={`translate(${x + (i === 2 ? -langkah * 120 : 0)} ${-50 - (i === 2 ? Math.sin(langkah * Math.PI) * 90 : 0)})`}>
        <path d="M-24 0 L-12 -55 H12 L24 0Z" fill={i < 2 ? "#fff4e0" : BIRU} {...S} strokeWidth={6} />
        <circle cy={-70} r={19} fill={i < 2 ? "#fff4e0" : BIRU} {...S} strokeWidth={6} />
      </g>
    ))}
  </g>
);

// Lemari: pintu = 0 (tertutup) .. 1 (terbuka)
const Lemari: React.FC<{ pintu?: number[]; isi?: React.ReactNode; tembus?: boolean }> = ({ pintu = [0, 0, 0], isi, tembus }) => (
  <g>
    <rect x={-390} y={0} width={780} height={430} fill={KAYU} {...S} />
    <rect x={-350} y={50} width={700} height={330} fill="#40212a" {...S} />
    <Gigi x={-230} y={190} r={65} />
    <Gigi x={-110} y={280} r={45} arah={-1} />
    {isi}
    {pintu.map((buka, i) => {
      const x = -350 + i * 233.3;
      return (
        <g key={i} opacity={tembus ? 0.25 : 1} transform={`translate(${x} 0) scale(${1 - buka * 0.85} 1)`}>
          <rect y={50} width={233.3} height={330} fill={KAYU2} {...S} />
          <rect x={30} y={90} width={173} height={250} fill="none" {...S} opacity={0.5} />
          <circle cx={190} cy={215} r={14} fill={EMAS} {...S} strokeWidth={5} />
        </g>
      );
    })}
    {[-330, 330].map((x) => <rect key={x} x={x - 35} y={430} width={70} height={60} fill={INK} />)}
  </g>
);

// Kamera: zoom + geser ke titik (cx, cy)
const Kamera: React.FC<{ z: number; cx?: number; cy?: number; children: React.ReactNode }> =
  ({ z, cx = 540, cy = 960, children }) => (
    <g transform={`translate(540 960) scale(${z}) translate(${-cx} ${-cy})`}>{children}</g>
  );

// Pemain catur yang bersembunyi
const Pemain: React.FC<{ x: number; muka?: Muka }> = ({ x, muka = "senang" }) => (
  <g transform={`translate(${x} 370) rotate(-7)`}>
    <Orang x={0} y={0} s={0.55} baju={HIJAU} muka={muka} seed={7} />
  </g>
);

// ====== ADEGAN ======
type P = { dur: number };
const Set: React.FC<{ lirik?: number; lengan?: number; langkah?: number; pintu?: number[]; isi?: React.ReactNode; tembus?: boolean }> =
  ({ lirik, lengan, langkah, pintu, isi, tembus }) => (
    <g transform="translate(540 1060)">
      <Boneka lirik={lirik} lengan={lengan} />
      <Lemari pintu={pintu} isi={isi} tembus={tembus} />
      <Papan langkah={langkah} />
    </g>
  );

const Hook: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  return (
    <Kamera z={tween(f, 0, dur, 2.3, 1.7)} cy={760}>
      <Ruang />
      <Set lirik={Math.sin(f / 25)} />
    </Kamera>
  );
};

const Istana: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  return (
    <Kamera z={tween(f, 0, dur, 0.9, 1.08)}>
      <Ruang dinding="#2f6f8f" />
      <text x={540} y={420} textAnchor="middle" fontSize={90} fontFamily="Georgia, serif" fill="#fff4e0">Wina, 1770</text>
      <Set />
      <Orang x={tween(f, 40, 130, -200, 170)} y={1750} s={0.85} baju={MERAH} seed={2} />
      <Orang x={900} y={1740} s={0.8} baju="#8a4f9e" muka="kaget" seed={3} />
    </Kamera>
  );
};

const BukaPintu: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  const u = dur / 4;
  const pintu = [0, 1, 2].map((i) => tween(f, u * i + 20, u * i + 55) - tween(f, u * (i + 1), u * (i + 1) + 30));
  return (
    <Kamera z={tween(f, 0, dur, 1.25, 1.4)} cy={1200}>
      <Ruang />
      <Set pintu={pintu} />
    </Kamera>
  );
};

const Gerak: React.FC<P> = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const g = spring({ frame: f - 25, fps, config: { damping: 9 } });
  return (
    <Kamera z={1.6} cy={880}>
      <Ruang dinding="#46264f" />
      <Set lirik={g} lengan={g * -35} langkah={tween(f, 50, 100)} />
    </Kamera>
  );
};

const Menang: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  const lawan = Math.min(2, Math.floor((f / dur) * 3));
  const t = f - (lawan * dur) / 3;
  return (
    <Kamera z={1.05 + t * 0.0006}>
      <Ruang dinding={["#3e7d5a", "#8a4f5e", "#2f4f7f"][lawan]} />
      <Set langkah={tween(t, 5, 35)} lengan={tween(t, 0, 30, 0, -30)} />
      <g transform={`rotate(${tween(t, 45, 75, 0, 80)} 940 1750)`}>
        <Orang x={890} y={1750} s={0.9} baju={[MERAH, BIRU, "#4a4a8a"][lawan]} muka="kaget" seed={lawan + 2} />
      </g>
    </Kamera>
  );
};

const Bingung: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  return (
    <Kamera z={tween(f, 0, dur, 1.15, 1)}>
      <Ruang dinding="#8a4f5e" />
      {[[230, 800], [540, 640], [850, 800]].map(([x, y], i) => (
        <text key={x} x={x} y={y + Math.sin(f / 12 + i) * 20} textAnchor="middle" fontSize={200} fontWeight={900}
          fill={EMAS} opacity={tween(f, i * 50, i * 50 + 20)} {...S}>?</text>
      ))}
      {[190, 540, 890].map((x, i) => <Orang key={x} x={x} y={1600} s={0.85} baju={[BIRU, HIJAU, MERAH][i]} muka="kaget" seed={i + 1} />)}
    </Kamera>
  );
};

const Rahasia: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  return (
    <Kamera z={tween(f, 0, dur, 1.1, 1.9)} cy={1260}>
      <Ruang dinding="#2a2350" />
      <Set pintu={[tween(f, 40, dur), 0, 0]} lirik={-1} />
    </Kamera>
  );
};

const Geser: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  const u = dur / 3;
  const x = tween(f, u * 0.8, u * 1.3, -170, 0) + tween(f, u * 1.8, u * 2.3, 0, 170);
  const pintu = [
    tween(f, u * 1.4, u * 1.7),
    tween(f, u * 2.4, u * 2.7),
    tween(f, 10, 40) - tween(f, u * 1.4, u * 1.7),
  ];
  return (
    <Kamera z={1.3} cy={1250}>
      <Ruang />
      <Set tembus pintu={pintu} isi={<Pemain x={x} muka="kaget" />} />
    </Kamera>
  );
};

const Kagum: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  return (
    <Kamera z={tween(f, 0, dur, 1.1, 0.92)}>
      <Ruang dinding="#2f6f8f" />
      <Set lirik={Math.sin(f / 20)} />
      {Array.from({ length: 50 }, (_, i) => (
        <rect key={i} x={random(`x${i}`) * 1080} y={((random(`y${i}`) * 1920 + f * 6) % 2000) - 80}
          width={18} height={34} fill={[EMAS, MERAH, "#fff4e0"][i % 3]} transform={`rotate(${f * 0.3 * (i % 5 - 2)} 540 960)`} />
      ))}
      <Orang x={180} y={1760} s={0.75} baju={MERAH} seed={4} />
      <Orang x={900} y={1760} s={0.75} baju={HIJAU} seed={5} />
    </Kamera>
  );
};

const Kram: React.FC<P> = ({ dur }) => {
  const f = useCurrentFrame();
  const getar = f > dur * 0.55 ? Math.sin(f * 1.7) * 5 : 0;
  return (
    <Kamera z={tween(f, 0, dur * 0.7, 1.3, 2.3)} cy={1270}>
      <Ruang dinding="#2a2350" />
      <Set pintu={[0, 1, 0]} isi={<Pemain x={getar} muka="lelah" />} />
      <path d="M690 1150 l45 -35 -10 45 50 -20" fill="none" stroke={EMAS} strokeWidth={12} opacity={f > dur * 0.55 ? 1 : 0} />
    </Kamera>
  );
};

const ADEGAN = [Hook, Istana, BukaPintu, Gerak, Menang, Bingung, Rahasia, Geser, Kagum, Kram];
const FRAMES = DETIK.map((d) => Math.round(d * FPS));
const TOTAL = FRAMES.reduce((a, b) => a + b, 0);

// Kilatan singkat di awal tiap adegan
const Kilat: React.FC = () => {
  const f = useCurrentFrame();
  return <AbsoluteFill style={{ background: "#fff4e0", opacity: interpolate(f, [0, 10], [0.85, 0], clamp) }} />;
};

const Video: React.FC = () => (
  <AbsoluteFill style={{ background: INK }}>
    {ADEGAN.map((Adegan, i) => (
      <Sequence key={i} from={FRAMES.slice(0, i).reduce((a, b) => a + b, 0)} durationInFrames={FRAMES[i]}>
        <AbsoluteFill>
          <svg viewBox="0 0 1080 1920" width="100%" height="100%">
            <Adegan dur={FRAMES[i]} />
          </svg>
        </AbsoluteFill>
        {i > 0 && <Kilat />}
      </Sequence>
    ))}
    {AUDIO && <Audio src={staticFile(AUDIO)} />}
  </AbsoluteFill>
);

registerRoot(() => (
  <Composition id="RobotCatur" component={Video} durationInFrames={TOTAL} fps={FPS} width={1080} height={1920} />
));
