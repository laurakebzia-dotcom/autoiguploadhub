import { CookieValidationResult, PlaywrightCookie } from '../types/bot';

function normalizeSameSite(raw: unknown): 'Strict' | 'Lax' | 'None' {
  if (typeof raw !== 'string') return 'Lax';
  const lower = raw.toLowerCase();
  if (lower === 'strict') return 'Strict';
  if (lower === 'no_restriction' || lower === 'none') return 'None';
  return 'Lax';
}

function toUnixExpiry(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  if (typeof raw === 'string') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.floor(parsed);
    }
  }
  return -1;
}

function isInstagramDomain(domain: string): boolean {
  const clean = domain.trim().toLowerCase().replace(/^\./, '');
  return clean === 'instagram.com' || clean.endsWith('.instagram.com');
}

function parseNetscape(text: string): PlaywrightCookie[] {
  const lines = text.split(/\r?\n/);
  const cookies: PlaywrightCookie[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#') && !line.startsWith('#HttpOnly_')) continue;

    let httpOnly = false;
    let working = line;
    if (working.startsWith('#HttpOnly_')) {
      httpOnly = true;
      working = working.slice('#HttpOnly_'.length);
    }

    const parts = working.split('\t');
    if (parts.length < 7) continue;

    const [domain, , path, secureStr, expiresStr, name, value] = parts;
    if (!domain || !name) continue;

    cookies.push({
      name: name.trim(),
      value: (value ?? '').trim(),
      domain: domain.trim(),
      path: (path || '/').trim(),
      expires: toUnixExpiry(expiresStr),
      httpOnly,
      secure: secureStr.trim().toUpperCase() === 'TRUE',
      sameSite: 'Lax',
    });
  }

  return cookies;
}

function parseJsonCookies(text: string): PlaywrightCookie[] {
  const parsed = JSON.parse(text);
  const items: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.cookies)
      ? parsed.cookies
      : [];

  const cookies: PlaywrightCookie[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const value = typeof obj.value === 'string' ? obj.value : String(obj.value ?? '');
    const domain = typeof obj.domain === 'string' ? obj.domain.trim() : '.instagram.com';
    if (!name) continue;

    const expires = toUnixExpiry(obj.expirationDate ?? obj.expires);
    const sameSite = normalizeSameSite(obj.sameSite);
    const secure = Boolean(obj.secure ?? sameSite === 'None');

    cookies.push({
      name,
      value,
      domain,
      path: typeof obj.path === 'string' && obj.path ? obj.path : '/',
      expires,
      httpOnly: Boolean(obj.httpOnly),
      secure,
      sameSite,
    });
  }

  return cookies;
}

export function validateInstagramCookies(rawInput: string): CookieValidationResult {
  const trimmed = rawInput.trim();
  const baseEmpty: CookieValidationResult = {
    valid: false,
    format: 'unknown',
    totalCount: 0,
    instagramCount: 0,
    requiredFound: {
      sessionid: false,
      csrftoken: false,
      ds_user_id: false,
    },
    sessionExpiry: null,
    sessionExpired: false,
    normalizedCookies: [],
    errors: [],
    warnings: [],
  };

  if (!trimmed) {
    return {
      ...baseEmpty,
      errors: ['Belum ada data cookies. Tempel JSON dari Cookie-Editor / EditThisCookie atau file cookies.txt format Netscape.'],
    };
  }

  let format: 'json' | 'netscape' | 'unknown' = 'unknown';
  let parsedCookies: PlaywrightCookie[] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    format = 'json';
    try {
      parsedCookies = parseJsonCookies(trimmed);
    } catch {
      return {
        ...baseEmpty,
        format: 'json',
        errors: ['Format JSON tidak valid. Pastikan seluruh teks cookies tersalin utuh tanpa terpotong.'],
      };
    }
  } else if (trimmed.includes('\t')) {
    format = 'netscape';
    parsedCookies = parseNetscape(trimmed);
  } else {
    return {
      ...baseEmpty,
      errors: ['Format tidak dikenali. Gunakan format JSON array ([{...}]) atau Netscape cookies.txt (dipisahkan tab).'],
    };
  }

  if (parsedCookies.length === 0) {
    return {
      ...baseEmpty,
      format,
      errors: ['Tidak ada entri cookie valid yang ditemukan.'],
    };
  }

  const igCookies = parsedCookies.filter((c) => isInstagramDomain(c.domain));
  const names = new Set(igCookies.map((c) => c.name));

  const requiredFound = {
    sessionid: names.has('sessionid'),
    csrftoken: names.has('csrftoken'),
    ds_user_id: names.has('ds_user_id'),
  };

  const errors: string[] = [];
  const warnings: string[] = [];

  if (igCookies.length === 0) {
    errors.push('Tidak ditemukan cookie untuk domain instagram.com.');
  }
  if (!requiredFound.sessionid) {
    errors.push('Cookie wajib "sessionid" tidak ada — Instagram tidak akan mengenali sesi login.');
  }
  if (!requiredFound.csrftoken) {
    warnings.push('Cookie "csrftoken" tidak ditemukan. Sebaiknya login ulang lalu export semua cookies Instagram.');
  }
  if (!requiredFound.ds_user_id) {
    warnings.push('Cookie "ds_user_id" tidak ditemukan. Pastikan semua cookie instagram.com ikut ter-export.');
  }

  const sessionCookie = igCookies.find((c) => c.name === 'sessionid');
  let sessionExpiry: string | null = null;
  let sessionExpired = false;

  if (sessionCookie && sessionCookie.expires > 0) {
    const expiryMs = sessionCookie.expires * 1000;
    const expiryDate = new Date(expiryMs);
    sessionExpiry = expiryDate.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
    if (expiryMs < Date.now()) {
      sessionExpired = true;
      errors.push(`Cookie "sessionid" sudah kedaluwarsa pada ${sessionExpiry}. Export ulang cookies terbaru dari browser.`);
    }
  }

  return {
    valid: errors.length === 0,
    format,
    totalCount: parsedCookies.length,
    instagramCount: igCookies.length,
    requiredFound,
    sessionExpiry,
    sessionExpired,
    normalizedCookies: igCookies,
    errors,
    warnings,
  };
}

export function maskCookieValue(val: string): string {
  if (!val) return '';
  if (val.length <= 8) return '••••••••';
  return `${val.slice(0, 4)}••••••••${val.slice(-4)}`;
}

export function isValidTikTokProfileUrl(url: string): { valid: boolean; username?: string; normalized?: string; reason?: string } {
  const trimmed = url.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Link profile TikTok belum diisi.' };
  }
  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: 'URL harus menggunakan http atau https.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'tiktok.com' && host !== 'www.tiktok.com' && host !== 'm.tiktok.com') {
      return { valid: false, reason: 'Domain harus tiktok.com (contoh: https://www.tiktok.com/@username).' };
    }
    const match = parsed.pathname.match(/^\/@([A-Za-z0-9_.]{2,32})\/?$/);
    if (!match) {
      return { valid: false, reason: 'Gunakan format profil TikTok: https://www.tiktok.com/@username' };
    }
    const username = match[1];
    return {
      valid: true,
      username,
      normalized: `https://www.tiktok.com/@${username}`,
    };
  } catch {
    return { valid: false, reason: 'Format URL tidak valid.' };
  }
}
