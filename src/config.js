import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Muat file .env tanpa dependency tambahan (Node >= 20.12)
try {
  process.loadEnvFile(path.join(rootDir, '.env'));
} catch {
  // .env belum ada, pakai nilai default / environment variable
}

const phone = (process.env.BOT_PHONE || '').replace(/\D/g, '');
const prefixes = (process.env.PREFIX || '.')
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);

export const config = {
  rootDir,
  botName: process.env.BOT_NAME || 'WA Bot',
  phoneNumber: phone,
  prefixes,
  sessionDir: path.resolve(rootDir, process.env.SESSION_DIR || 'sessions'),
  tmpDir: path.resolve(rootDir, process.env.TMP_DIR || 'tmp'),
  logLevel: process.env.LOG_LEVEL || 'info',

  // Link yang dikirim tanpa prefix langsung diproses (set AUTO_DL=off untuk mematikan)
  autoDownload: (process.env.AUTO_DL || 'on').toLowerCase() !== 'off',

  // Pengaturan yt-dlp (digunakan Facebook & YouTube)
  ytMaxHeight: Number(process.env.YT_MAX_HEIGHT || 720),
  ytCookies: process.env.YT_COOKIES ? path.resolve(rootDir, process.env.YT_COOKIES) : '',
  ytProxy: process.env.YT_PROXY || '',
};
