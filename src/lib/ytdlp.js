import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../config.js';
import { logger } from '../logger.js';

const execFileAsync = promisify(execFile);

const LOCAL_BIN = path.join(config.rootDir, 'bin', 'yt-dlp');

/** Cari binary yt-dlp: env YTDLP_PATH -> bin/yt-dlp -> PATH sistem. */
export function resolveYtDlp() {
  const candidates = [process.env.YTDLP_PATH, LOCAL_BIN, '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp'].filter(Boolean);

  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // lanjut ke kandidat berikutnya
    }
  }

  return null;
}

export function hasYtDlp() {
  return Boolean(resolveYtDlp());
}

function commonArgs() {
  const args = ['--no-warnings', '--no-playlist', '--no-progress', '--no-color'];

  // yt-dlp versi baru butuh JS runtime untuk YouTube
  args.push('--js-runtimes', 'node');

  if (config.ytCookies && fs.existsSync(config.ytCookies)) {
    args.push('--cookies', config.ytCookies);
  }
  if (config.ytProxy) {
    args.push('--proxy', config.ytProxy);
  }

  return args;
}

async function run(args, timeout = 180000) {
  const bin = resolveYtDlp();
  if (!bin) throw new Error('yt-dlp tidak ditemukan. Jalankan: npm run setup:ytdlp');

  const { stdout } = await execFileAsync(bin, args, {
    timeout,
    maxBuffer: 20 * 1024 * 1024,
  });

  return stdout;
}

function ensureTmp() {
  fs.mkdirSync(config.tmpDir, { recursive: true });
  return config.tmpDir;
}

function cleanup(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // abaikan
  }
}

function parseMeta(stdout) {
  const line = stdout.split('\n').find((l) => l.includes('|||')) ?? '';
  const [title, author, duration] = line.split('|||');
  return {
    title: (title || '').trim(),
    author: (author || '').trim(),
    duration: Number(duration) || 0,
  };
}

function friendlyError(err) {
  const message = `${err?.stderr ?? ''} ${err?.message ?? ''}`;

  if (/Sign in to confirm|not a bot|LOGIN_REQUIRED/i.test(message)) {
    return 'YouTube memblokir server ini (butuh login). Tambahkan cookies YouTube lewat YT_COOKIES, atau proxy lewat YT_PROXY, lalu coba lagi.';
  }
  if (/No supported JavaScript runtime/i.test(message)) {
    return 'yt-dlp butuh Node.js sebagai JS runtime. Pastikan node ada di PATH.';
  }
  if (/Private video|login required|Login required/i.test(message)) {
    return 'Video itu privat atau butuh login.';
  }
  if (/Video unavailable|not available/i.test(message)) {
    return 'Video tidak tersedia atau dibatasi di wilayah server.';
  }
  if (/Unsupported URL/i.test(message)) {
    return 'Link itu tidak didukung pengunduh.';
  }

  const clean = message.split('\n').find((l) => l.includes('ERROR:')) ?? message;
  return clean.replace(/^.*ERROR:\s*/, '').slice(0, 200) || 'Gagal mengunduh.';
}

const VIDEO_FORMAT = 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b';
const AUDIO_FORMAT = 'bestaudio[ext=m4a]/bestaudio/b';

/**
 * Unduh video ke folder sementara.
 * @returns {Promise<{filePath: string, title: string, author: string, duration: number, size: number, cleanup: Function}>}
 */
export async function downloadVideo(url, { maxHeight = 720 } = {}) {
  const dir = ensureTmp();
  const outPath = path.join(dir, `video_${Date.now()}.%(ext)s`);
  const format = VIDEO_FORMAT.replace(/1080/g, String(maxHeight));

  let stdout;
  try {
    stdout = await run([
      ...commonArgs(),
      '-f',
      format,
      '--merge-output-format',
      'mp4',
      '--print',
      'before_dl:%(title)s|||%(uploader)s|||%(duration)s',
      '-o',
      outPath,
      url,
    ]);
  } catch (err) {
    logger.warn(`[ytdlp] video gagal: ${friendlyError(err)}`);
    cleanup(dir);
    throw new Error(friendlyError(err));
  }

  const filePath = findDownloaded(dir, 'video_');
  if (!filePath) {
    cleanup(dir);
    throw new Error('File hasil unduhan tidak ditemukan.');
  }

  const meta = parseMeta(stdout);
  return { filePath, ...meta, size: fs.statSync(filePath).size, cleanup: () => cleanup(dir) };
}

/**
 * Unduh audio lalu konversi ke mp3.
 */
export async function downloadAudio(url) {
  const dir = ensureTmp();
  const outPath = path.join(dir, `audio_${Date.now()}.%(ext)s`);

  let stdout;
  try {
    stdout = await run([
      ...commonArgs(),
      '-f',
      AUDIO_FORMAT,
      '-x',
      '--audio-format',
      'mp3',
      '--audio-quality',
      '128K',
      '--print',
      'before_dl:%(title)s|||%(uploader)s|||%(duration)s',
      '-o',
      outPath,
      url,
    ]);
  } catch (err) {
    logger.warn(`[ytdlp] audio gagal: ${friendlyError(err)}`);
    cleanup(dir);
    throw new Error(friendlyError(err));
  }

  const filePath = findDownloaded(dir, 'audio_');
  if (!filePath) {
    cleanup(dir);
    throw new Error('File mp3 tidak ditemukan setelah konversi.');
  }

  const meta = parseMeta(stdout);
  return { filePath, ...meta, size: fs.statSync(filePath).size, cleanup: () => cleanup(dir) };
}

function findDownloaded(dir, prefix) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && !f.endsWith('.part'))
    .map((f) => path.join(dir, f));

  if (files.length === 0) return null;
  return files.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
}
