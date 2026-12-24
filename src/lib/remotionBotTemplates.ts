import packageJson from '../../remotion-bot/package.json?raw';
import tsconfigJson from '../../remotion-bot/tsconfig.json?raw';
import validatorMjs from '../../remotion-bot/validator.mjs?raw';
import rendererMjs from '../../remotion-bot/renderer.mjs?raw';
import botMjs from '../../remotion-bot/bot.mjs?raw';
import indexTs from '../../remotion-bot/src/index.ts?raw';
import rootTsx from '../../remotion-bot/src/Root.tsx?raw';
import userAnimTsx from '../../remotion-bot/src/UserAnimation.tsx?raw';
import envExample from '../../remotion-bot/.env.example?raw';
import ecosystemCjs from '../../remotion-bot/ecosystem.config.cjs?raw';
import setupVpsSh from '../../remotion-bot/setup_vps.sh?raw';
import readmeMd from '../../remotion-bot/README.md?raw';
import { GeneratedFile } from '../types/studio';

export function getRemotionBotFiles(activeUserCode?: string): GeneratedFile[] {
  return [
    {
      path: 'bot.mjs',
      language: 'javascript',
      title: 'Bot Telegram (Telegraf)',
      description: 'Menerima kode TSX di Telegram, menjalankan validasi, antrian render, update progres, dan mengirim video MP4 kembali.',
      content: botMjs,
    },
    {
      path: 'renderer.mjs',
      language: 'javascript',
      title: 'Remotion v4 Renderer',
      description: 'Memanggil bundle(), selectComposition(), dan renderMedia() dengan isolasi folder jobs/<uuid>/ dan auto cleanup.',
      content: rendererMjs,
    },
    {
      path: 'validator.mjs',
      language: 'javascript',
      title: 'Validator Keamanan Kode',
      description: 'Allowlist import (react, remotion) serta memblokir API berbahaya sebelum kode masuk ke proses bundling.',
      content: validatorMjs,
    },
    {
      path: 'src/UserAnimation.tsx',
      language: 'tsx',
      title: 'Komponen Animasi Default',
      description: 'Template komponen TSX aktif yang dirender oleh Remotion.',
      content: activeUserCode?.trim() ? activeUserCode : userAnimTsx,
    },
    {
      path: 'src/Root.tsx',
      language: 'tsx',
      title: 'Remotion Root Composition',
      description: 'Registrasi Composition TelegramAnim (resolusi, FPS, durasi).',
      content: rootTsx,
    },
    {
      path: 'src/index.ts',
      language: 'typescript',
      title: 'Entry Point Remotion',
      description: 'Memanggil registerRoot(RemotionRoot).',
      content: indexTs,
    },
    {
      path: 'package.json',
      language: 'json',
      title: 'Dependensi Node.js',
      description: 'Remotion v4 (@remotion/bundler, @remotion/renderer, @remotion/cli) dan Telegraf.',
      content: packageJson,
    },
    {
      path: 'tsconfig.json',
      language: 'json',
      title: 'Konfigurasi TypeScript',
      description: 'Pengaturan kompiler TSX ketat untuk folder src.',
      content: tsconfigJson,
    },
    {
      path: 'setup_vps.sh',
      language: 'bash',
      title: 'Script Installer VPS',
      description: 'Instalasi Node.js 20, FFmpeg, library Chromium, npm install, dan browser Remotion.',
      content: setupVpsSh,
    },
    {
      path: 'ecosystem.config.cjs',
      language: 'javascript',
      title: 'Konfigurasi PM2',
      description: 'Menjalankan bot 24/7 di background dengan batas memori aman.',
      content: ecosystemCjs,
    },
    {
      path: '.env.example',
      language: 'text',
      title: 'Template Environment',
      description: 'Placeholder aman tanpa token hardcoded.',
      content: envExample,
    },
    {
      path: 'README.md',
      language: 'markdown',
      title: 'Panduan Setup',
      description: 'Langkah deploy di Ubuntu/Debian VPS dan daftar perintah Telegram.',
      content: readmeMd,
    },
  ];
}
