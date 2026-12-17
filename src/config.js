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

const adminNumbers = (process.env.ADMIN_NUMBERS || '6281546567173')
  .split(',')
  .map((value) => value.replace(/\D/g, ''))
  .filter(Boolean);

// LID (@lid) bisa dipakai kalau nomor asli tidak tersedia di pesan.
const adminLids = (process.env.ADMIN_LIDS || '')
  .split(',')
  .map((value) => value.replace(/\D/g, ''))
  .filter(Boolean);

const prefixes = (process.env.PREFIX || '.')
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);

export const config = {
  rootDir,
  botName: process.env.BOT_NAME || 'WA Bot',
  phoneNumber: phone,
  adminNumbers,
  adminLids,
  prefixes,
  sessionDir: path.resolve(rootDir, process.env.SESSION_DIR || 'sessions'),
  dataDir: path.resolve(rootDir, process.env.DATA_DIR || 'data'),
  tmpDir: path.resolve(rootDir, process.env.TMP_DIR || 'tmp'),
  logLevel: process.env.LOG_LEVEL || 'info',

  // Link yang dikirim tanpa prefix langsung diproses (set AUTO_DL=off untuk mematikan)
  autoDownload: (process.env.AUTO_DL || 'on').toLowerCase() !== 'off',

  // Pengaturan yt-dlp (digunakan Facebook & YouTube)
  ytMaxHeight: Number(process.env.YT_MAX_HEIGHT || 720),
  ytCookies: process.env.YT_COOKIES ? path.resolve(rootDir, process.env.YT_COOKIES) : '',
  ytProxy: process.env.YT_PROXY || '',

  // Spotify: kredensial aplikasi (client credentials) untuk ambil metadata lagu.
  // Nilai default di bawah adalah kredensial publik yang umum dipakai; bisa diganti lewat .env.
  spotifyClientId: process.env.SPOTIFY_CLIENT_ID || '4c4fc8c3496243cbba99b39826e2841f',
  spotifyClientSecret: process.env.SPOTIFY_CLIENT_SECRET || 'd598f89aba0946e2b85fb8aefa9ae4c8',
};
