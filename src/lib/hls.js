import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { runFfmpeg } from './ffmpeg.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Unduh stream HLS (m3u8) jadi buffer mp4 memakai ffmpeg.
 * @param {string} m3u8Url
 * @returns {Promise<Buffer>}
 */
export async function downloadHls(m3u8Url) {
  fs.mkdirSync(config.tmpDir, { recursive: true });
  const outPath = path.join(config.tmpDir, `hls_${Date.now()}.mp4`);

  try {
    await runFfmpeg([
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-user_agent',
      UA,
      '-i',
      m3u8Url,
      '-c',
      'copy',
      '-bsf:a',
      'aac_adtstoasc',
      outPath,
    ]);

    return fs.readFileSync(outPath);
  } finally {
    fs.rmSync(outPath, { force: true });
  }
}
