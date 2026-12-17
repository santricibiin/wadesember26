import path from 'node:path';
import { logger } from '../logger.js';
import { MAX_DOCUMENT_BYTES, saveResponseToFile, downloadToFile, formatSize, sendDocument } from './common.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function fileId(url) {
  return (
    url.match(/\/file\/d\/([A-Za-z0-9_-]+)/)?.[1] ??
    url.match(/[?&]id=([A-Za-z0-9_-]+)/)?.[1] ??
    url.match(/\/d\/([A-Za-z0-9_-]+)/)?.[1] ??
    ''
  );
}

/** Google kadang menampilkan halaman konfirmasi ("virus scan") untuk file besar. */
function confirmUrl(html) {
  const action =
    html.match(/<form[^>]+(?:id="download-form"[^>]*)?action="(https:\/\/drive\.usercontent\.google\.com\/download[^"]*)"/i)?.[1] ??
    html.match(/<a[^>]+href="(https:\/\/drive\.usercontent\.google\.com\/download[^"]+)"/i)?.[1];

  if (!action) return '';

  if (action.includes('?')) return decodeHtml(action);

  const params = new URLSearchParams();
  for (const input of html.matchAll(/<input[^>]+name="([^"]+)"[^>]+value="([^"]*)"/gi)) {
    params.set(input[1], input[2]);
  }

  return `${action}?${params.toString()}`;
}

function decodeHtml(text = '') {
  return text.replace(/&amp;/g, '&');
}

export default {
  name: 'gdrive',
  test: (url) => /drive\.google\.com|docs\.google\.com/i.test(url) && Boolean(fileId(url)),

  async run(ctx, url) {
    const id = fileId(url);
    const direct = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;

    await ctx.reply('_Sedang mengunduh file Google Drive..._');

    let res;
    try {
      res = await fetch(direct, {
        redirect: 'follow',
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(120000),
      });
    } catch (err) {
      logger.warn(`[gdrive] gagal konek: ${err.message}`);
      await ctx.reply(`Gagal menghubungi Google Drive.\n${err.message}`);
      return;
    }

    if (!res.ok) {
      await ctx.reply(
        `Google Drive merespons HTTP ${res.status}. Pastikan file dibagikan sebagai "Anyone with the link".`,
      );
      return;
    }

    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim();
    let file = null;

    if (/text\/html/i.test(contentType)) {
      const html = await res.text();
      const confirmed = confirmUrl(html);
      if (!confirmed) {
        await ctx.reply(
          'File Google Drive tidak bisa diunduh otomatis. Biasanya karena file privat atau butuh izin. Set sharing ke "Anyone with the link".',
        );
        return;
      }

      try {
        file = await downloadToFile(decodeHtml(confirmed), { Referer: 'https://drive.google.com/' }, `gdrive_${id}`);
      } catch (err) {
        logger.warn(`[gdrive] unduh gagal: ${err.message}`);
        await ctx.reply(`Gagal mengunduh file Google Drive.\n${err.message}`);
        return;
      }
    } else {
      try {
        file = await saveResponseToFile(res, `gdrive_${id}`);
      } catch (err) {
        logger.warn(`[gdrive] simpan file gagal: ${err.message}`);
        await ctx.reply(`Gagal menyimpan file Google Drive.\n${err.message}`);
        return;
      }
    }

    try {
      if (/text\/html/i.test(file.mimetype)) {
        await ctx.reply(
          'Google Drive mengembalikan halaman HTML, bukan file. Set sharing file ke "Anyone with the link", lalu coba lagi.',
        );
        return;
      }

      if (file.size > MAX_DOCUMENT_BYTES) {
        await ctx.reply(`File terlalu besar (${formatSize(file.size)}). WhatsApp membatasi sekitar 2 GB.`);
        return;
      }

      const name = file.fileName || path.basename(file.filePath);
      await sendDocument(
        ctx,
        file.filePath,
        name,
        file.mimetype,
        `*Google Drive*\nNama: ${name}\nUkuran: ${formatSize(file.size)}`,
      );
      logger.info(`[gdrive] file terkirim ke ${ctx.remoteJid} (${formatSize(file.size)})`);
    } finally {
      file.cleanup();
    }
  },
};
