import fs from 'node:fs';
import { logger } from '../logger.js';
import { downloadVideo, hasYtDlp } from '../lib/ytdlp.js';
import { buildCaption, formatDuration, formatSize, sendVideo } from './common.js';

export default {
  name: 'facebook',
  test: (url) => /facebook\.com|fb\.watch|fb\.me/i.test(url),

  async run(ctx, url) {
    if (!hasYtDlp()) {
      await ctx.reply('Pengunduh video belum siap di server (yt-dlp tidak ditemukan). Jalankan: npm run setup:ytdlp');
      return;
    }

    let result;
    try {
      result = await downloadVideo(url, { maxHeight: 1080 });
    } catch (err) {
      logger.warn(`[facebook] gagal: ${err.message}`);
      await ctx.reply(`Gagal mengunduh video Facebook.\n${err.message}`);
      return;
    }

    try {
      const buffer = fs.readFileSync(result.filePath);
      const caption = buildCaption('Facebook Video', [
        ['Judul', result.title],
        ['Durasi', result.duration ? formatDuration(result.duration) : ''],
        ['Ukuran', formatSize(buffer.length)],
      ]);

      await sendVideo(ctx, buffer, caption, `${(result.title || 'facebook').slice(0, 60)}.mp4`);
      logger.info(`[facebook] terkirim ke ${ctx.remoteJid}`);
    } finally {
      result.cleanup();
    }
  },
};
