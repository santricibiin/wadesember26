import path from 'node:path';
import { logger } from '../logger.js';
import {
  MAX_DOCUMENT_BYTES,
  downloadToFile,
  formatSize,
  sendDocument,
} from './common.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MIME_BY_EXT = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed',
  apk: 'application/vnd.android.package-archive',
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  txt: 'text/plain',
  epub: 'application/epub+zip',
};

function mimetypeOf(name = '') {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function extractInfo(html) {
  const download =
    html.match(/aria-label="Download file"[\s\S]{0,300}?href="([^"]+)"/i)?.[1] ??
    html.match(/id="downloadButton"[^>]*href="([^"]+)"/i)?.[1] ??
    html.match(/href="(https:\/\/download[^"]+mediafire[^"]*)"/i)?.[1] ??
    '';

  const fileName =
    html.match(/class="dl-btn-label"[^>]*title="([^"]+)"/i)?.[1] ??
    html.match(/<div class="filename">([^<]+)<\/div>/i)?.[1] ??
    '';

  const size =
    html.match(/File size:[\s\S]{0,120}?([\d.,]+\s*(?:B|KB|MB|GB|TB))/i)?.[1]?.trim() ??
    html.match(/>\s*([\d.,]+\s*(?:KB|MB|GB|TB))\s*</i)?.[1]?.trim() ??
    '';

  return {
    download: decodeHtml(download),
    fileName: decodeHtml(fileName).trim(),
    size,
  };
}

function decodeHtml(text = '') {
  return text.replace(/&amp;/g, '&').replace(/&#0?39;|&#x27;/g, "'").replace(/&quot;/g, '"');
}

export default {
  name: 'mediafire',
  test: (url) => /mediafire\.com/i.test(url),

  async run(ctx, url) {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      await ctx.reply(`MediaFire merespons HTTP ${res.status}. Cek lagi link-nya.`);
      return;
    }

    const info = extractInfo(await res.text());
    if (!info.download) {
      await ctx.reply('Tombol unduh MediaFire tidak ditemukan. Pastikan link file valid (bukan folder).');
      return;
    }

    const fileName = info.fileName || path.basename(new URL(info.download).pathname) || 'mediafire-file';
    const mimetype = mimetypeOf(fileName);

    await ctx.reply(`_Sedang mengunduh dari MediaFire..._\n${fileName}${info.size ? ` (${info.size})` : ''}`);

    let file;
    try {
      file = await downloadToFile(info.download, { Referer: url }, fileName);
    } catch (err) {
      logger.warn(`[mediafire] unduh gagal: ${err.message}`);
      await ctx.reply(`Gagal mengunduh file MediaFire.\n${err.message}`);
      return;
    }

    try {
      if (file.size > MAX_DOCUMENT_BYTES) {
        await ctx.reply(`File terlalu besar (${formatSize(file.size)}). WhatsApp membatasi sekitar 2 GB.`);
        return;
      }

      await sendDocument(
        ctx,
        file.filePath,
        fileName,
        mimetype,
        `*MediaFire*\nNama: ${fileName}\nUkuran: ${formatSize(file.size)}`,
      );
      logger.info(`[mediafire] file terkirim ke ${ctx.remoteJid} (${formatSize(file.size)})`);
    } finally {
      file.cleanup();
    }
  },
};
