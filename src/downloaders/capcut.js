import { logger } from '../logger.js';
import { buildCaption, fetchBuffer, sendVideo } from './common.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decodeEntities(text = '') {
  return text.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"');
}

function metaContent(html, property) {
  const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)="${property}"[^>]*>`, 'i'))?.[0] ?? '';
  return decodeEntities(tag.match(/content="([^"]*)"/i)?.[1] ?? '');
}

function titleOf(html) {
  const h1 = html.match(/<h1[^>]*template-title[^>]*>(.*?)<\/h1>/is)?.[1];
  if (h1) return h1.replace(/<[^>]+>/g, '').trim();

  const og = metaContent(html, 'og:title');
  return og.replace(/^CapCut template:\s*/i, '').trim();
}

function videoUrlOf(html) {
  const official =
    metaContent(html, 'og:video:secure_url') ||
    metaContent(html, 'og:video:url') ||
    metaContent(html, 'og:video') ||
    metaContent(html, 'twitter:player');

  if (official) return official;

  const tag = html.match(/<video[^>]+src="([^"]+)"/i)?.[1];
  return tag ? decodeEntities(tag) : '';
}

export default {
  name: 'capcut',
  test: (url) => /capcut\.com/i.test(url),

  async run(ctx, url) {
    let html;
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        headers: {
          'User-Agent': UA,
          'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(30000),
      });

      if (!res.ok) throw new Error(`CapCut merespons HTTP ${res.status}`);
      html = await res.text();
    } catch (err) {
      logger.warn(`[capcut] gagal buka halaman: ${err.message}`);
      await ctx.reply(`Gagal membuka link CapCut.\n${err.message}`);
      return;
    }

    const videoUrl = videoUrlOf(html);
    const title = titleOf(html);

    if (!videoUrl) {
      await ctx.reply('Video template CapCut tidak ditemukan di halaman itu. Pastikan link-nya link template (capcut.com/template-detail/...).');
      return;
    }

    let buffer;
    try {
      buffer = await fetchBuffer(videoUrl, { Referer: 'https://www.capcut.com/' });
    } catch (err) {
      logger.warn(`[capcut] unduh video gagal: ${err.message}`);
      await ctx.reply(`Gagal mengunduh video CapCut.\n${err.message}`);
      return;
    }

    await sendVideo(ctx, buffer, buildCaption('CapCut', [['Judul', title]]), 'capcut.mp4');
    logger.info(`[capcut] video terkirim ke ${ctx.remoteJid}`);
  },
};
