import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let cached = null;

/**
 * Cari ffmpeg yang benar-benar jalan.
 * Catatan: build static di /usr/local/bin bisa crash untuk HTTPS/HLS,
 * jadi /usr/bin/ffmpeg diutamakan kalau ada.
 */
export function resolveFfmpeg() {
  if (cached) return cached;

  const candidates = [
    process.env.FFMPEG_PATH,
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    'ffmpeg',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate.includes('/')) {
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        cached = candidate;
        return cached;
      } catch {
        continue;
      }
    } else {
      cached = candidate;
      return cached;
    }
  }

  return null;
}

export async function runFfmpeg(args, timeout = 180000) {
  const bin = resolveFfmpeg();
  if (!bin) throw new Error('ffmpeg tidak ditemukan di server');

  const { stderr } = await execFileAsync(bin, args, { timeout, maxBuffer: 10 * 1024 * 1024 }).catch((err) => {
    throw new Error(`ffmpeg gagal: ${(err.stderr || err.message).toString().slice(0, 200)}`);
  });

  return stderr;
}
