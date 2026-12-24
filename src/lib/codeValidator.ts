import { ValidationResult } from '../types/studio';

const ALLOWED_IMPORTS = new Set(['react', 'remotion']);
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

export function validateRemotionCode(rawCode: string): ValidationResult {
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

  const bytes = new TextEncoder().encode(code).length;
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
