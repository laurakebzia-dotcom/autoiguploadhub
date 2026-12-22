export type AppTab = 'alur' | 'konfigurasi' | 'telegram' | 'kode' | 'panduan';

export interface BotConfig {
  telegramBotToken: string;
  adminUserIds: string;
  tiktokProfileUrl: string;
  caption: string;
  watermarkEnabled: boolean;
  watermarkText: string;
  watermarkOpacity: number;
  delaySeconds: number;
  maxRetries: number;
  headless: boolean;
  autoDelete: boolean;
  vpsInstallPath: string;
  uploadMode: 'reels_or_post' | 'post_only';
  includeErrorScreenshot: boolean;
  skipExisting: boolean;
  maxVideosPerRun: number;
  userAgent: string;
}

export interface PlaywrightCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax' | 'None';
}

export interface CookieValidationResult {
  valid: boolean;
  format: 'json' | 'netscape' | 'unknown';
  totalCount: number;
  instagramCount: number;
  requiredFound: {
    sessionid: boolean;
    csrftoken: boolean;
    ds_user_id: boolean;
  };
  sessionExpiry: string | null;
  sessionExpired: boolean;
  normalizedCookies: PlaywrightCookie[];
  errors: string[];
  warnings: string[];
}

export interface GeneratedFile {
  path: string;
  language: 'python' | 'bash' | 'ini' | 'text' | 'markdown' | 'json';
  title: string;
  description: string;
  content: string;
}

export interface TelegramBotInfo {
  ok: boolean;
  id?: number;
  username?: string;
  firstName?: string;
  canJoinGroups?: boolean;
  error?: string;
}

export interface TikTokCheckResult {
  ok: boolean;
  username?: string;
  normalizedUrl?: string;
  reachable?: boolean;
  httpStatus?: number;
  error?: string;
}
