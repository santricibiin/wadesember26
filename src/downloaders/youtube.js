import fs from 'node:fs';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { downloadAudio, downloadVideo, hasYtDlp } from '../lib/ytdlp.js';
import { buildCaption, formatDuration, formatSize, sendAudio, sendVideo } from './common.js';

const YT_RE = /youtube\.com|youtu\.be/i;

function safeName(title, ext) {
  const base = (title || 'youtube').replace(/[\\/:*?"<>|]/g, '').slice(0, 70).trim();
  return `${base || 'youtube'}.${ext}`;
}

export default {
  name: 'youtube',
  test: (url) => YT_RE.test(url),

  /** @param {{ audio?: boolean }} opts */
  async run(ctx, url, opts = {}) {
    if (!hasYtDlp()) {
      await ctx.reply('Pengunduh belum siap di server (yt-dlp tidak ditemukan). Jalankan: npm run setup:ytdlp');
      return;
    }

    if (opts.audio) {
      await ctx.reply('_Sedang mengunduh audio YouTube (mp3), mohon tunggu..._');

      let result;
      try {
        result = await downloadAudio(url);
      } catch (err) {
        logger.warn(`[youtube] audio gagal: ${err.message}`);
        await ctx.reply(`Gagal mengunduh mp3.\n${err.message}`);
        return;
      }

      try {
        const buffer = fs.readFileSync(result.filePath);
        await sendAudio(ctx, buffer, safeName(result.title, 'mp3'));
        await ctx.reply(
          buildCaption('YouTube MP3', [
            ['Judul', result.title],
            ['Channel', result.author],
            ['Durasi', result.duration ? formatDuration(result.duration) : ''],
            ['Ukuran', formatSize(buffer.length)],
          ]),
        );
        logger.info(`[youtube] mp3 terkirim ke ${ctx.remoteJid}`);
      } finally {
        result.cleanup();
      }
      return;
    }

    await ctx.reply('_Sedang mengunduh video YouTube, mohon tunggu..._');

    let result;
    try {
      result = await downloadVideo(url, { maxHeight: config.ytMaxHeight });
    } catch (err) {
      logger.warn(`[youtube] video gagal: ${err.message}`);
      await ctx.reply(`Gagal mengunduh video YouTube.\n${err.message}`);
      return;
    }

    try {
      const buffer = fs.readFileSync(result.filePath);
      const caption = buildCaption('YouTube Video', [
        ['Judul', result.title],
        ['Channel', result.author],
        ['Durasi', result.duration ? formatDuration(result.duration) : ''],
        ['Ukuran', formatSize(buffer.length)],
        ['Kualitas', `maks ${config.ytMaxHeight}p`],
      ]);

      await sendVideo(ctx, buffer, caption, safeName(result.title, 'mp4'));
      logger.info(`[youtube] video terkirim ke ${ctx.remoteJid}`);
    } finally {
      result.cleanup();
    }
  },
};
