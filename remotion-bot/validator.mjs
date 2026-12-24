const ALLOWED_IMPORTS = new Set(['react', 'remotion']);

const FORBIDDEN_PATTERNS = [
  { regex: /\brequire\s*\(/, label: 'require() tidak diizinkan' },
  { regex: /\bimport\s*\(/, label: 'dynamic import() tidak diizinkan' },
  { regex: /\bprocess\b/, label: 'akses ke process tidak diizinkan' },
  { regex: /\bglobalThis\b/, label: 'akses ke globalThis tidak diizinkan' },
  { regex: /\beval\s*\(/, label: 'eval() tidak diizinkan' },
  { regex: /\bFunction\s*\(/, label: 'Function() tidak diizinkan' },
  { regex: /\bchild_process\b/, label: 'modul child_process tidak diizinkan' },
  { regex: /\b(__dirname|__filename)\b/, label: '__dirname/__filename tidak diizinkan' },
  { regex: /\b(fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/, label: 'request jaringan tidak diizinkan di kode animasi' },
  { regex: /\b(localStorage|sessionStorage|indexedDB)\b/, label: 'akses storage browser tidak diizinkan' },
  { regex: /\bdocument\s*\.\s*cookie\b/, label: 'akses document.cookie tidak diizinkan' },
  { regex: /\bwindow\s*\.\s*(open|location)\b/, label: 'navigasi window tidak diizinkan' },
  { regex: /dangerouslySetInnerHTML/, label: 'dangerouslySetInnerHTML tidak diizinkan' },
  { regex: /innerHTML|outerHTML|document\.write/, label: 'manipulasi HTML mentah tidak diizinkan' },
];

const STATIC_IMPORT_RE = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const MAX_CODE_BYTES = 100_000;

export function detectStandaloneRoot(code) {
  return /\bregisterRoot\s*\(/.test(String(code || ''));
}

export function extractCompositionId(code) {
  const match = String(code || '').match(/<Composition\b[\s\S]*?\bid\s*=\s*['"]([A-Za-z0-9_-]+)['"]/);
  return match ? match[1] : null;
}

export function extractCodeFromTelegramMessage(rawText) {
  const text = String(rawText || '').trim();
  const fenced = text.match(/```(?:tsx|ts|jsx|js|react)?\s*\n([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return text;
}

export function validateAnimationCode(rawCode, options = {}) {
  const maxBytes = Number(options.maxBytes) || MAX_CODE_BYTES;
  const code = String(rawCode || '').trim();
  const errors = [];
  const warnings = [];

  if (!code) {
    return { ok: false, errors: ['Kode animasi kosong.'], warnings, imports: [], mode: 'component' };
  }

  const byteLength = Buffer.byteLength(code, 'utf8');
  if (byteLength > maxBytes) {
    errors.push(`Ukuran kode terlalu besar (${byteLength} byte, maks ${maxBytes} byte).`);
  }

  const imports = [];
  let match;
  STATIC_IMPORT_RE.lastIndex = 0;
  while ((match = STATIC_IMPORT_RE.exec(code)) !== null) {
    const specifier = match[1].trim();
    imports.push(specifier);
    if (!ALLOWED_IMPORTS.has(specifier)) {
      errors.push(
        `Import "${specifier}" tidak diizinkan. Hanya izinkan "react" dan "remotion".`
      );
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
  const isStandaloneRoot = detectStandaloneRoot(code);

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
      'Tidak ditemukan AbsoluteFill/useCurrentFrame/Sequence — pastikan animasi memakai API Remotion agar bergerak tiap frame.'
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    imports,
    mode: isStandaloneRoot ? 'standalone' : 'component',
    compositionId: isStandaloneRoot ? extractCompositionId(code) : 'TelegramAnim',
    stats: {
      bytes: byteLength,
      lines: code.split(/\r?\n/).length,
    },
  };
}

export function clampCompositionSpec(input = {}, envLimits = {}) {
  const maxWidth = Number(envLimits.maxWidth) || 1920;
  const maxHeight = Number(envLimits.maxHeight) || 1920;
  const maxFps = Number(envLimits.maxFps) || 60;
  const maxFrames = Number(envLimits.maxFrames) || 3600;

  const even = (n) => (n % 2 === 0 ? n : n - 1);
  const clamp = (val, min, max, fallback) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  };

  return {
    width: even(clamp(input.width, 320, maxWidth, 1080)),
    height: even(clamp(input.height, 320, maxHeight, 1920)),
    fps: clamp(input.fps, 15, maxFps, 30),
    durationInFrames: clamp(input.durationInFrames, 15, maxFrames, 150),
  };
}
