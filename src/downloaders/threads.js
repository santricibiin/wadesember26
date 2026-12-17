import { logger } from '../logger.js';
import { buildCaption, fetchBuffer, sendImage, sendVideo } from './common.js';

const UA_BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

function fetchPage(url) {
  return fetch(url, {
    redirect: 'follow',
    headers: {
      'User-Agent': UA_BOT,
      'Accept-Language': 'en-US,en;q=0.9',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(30000),
  });
}

function cleanUrl(url) {
  return url.split('?')[0];
}

/** Ambil semua URL video dari array "video_versions" di HTML Threads. */
function videoUrls(html) {
  const results = [];

  for (const match of html.matchAll(/"video_versions":(\[.*?\]|null)/g)) {
    if (match[1] === 'null') continue;
    try {
      const versions = JSON.parse(match[1]);
      for (const version of versions) {
        if (version?.url && /\.mp4|video/i.test(version.url)) {
          results.push({
            url: version.url.replace(/\\\//g, '/'),
            width: version.width || 0,
            height: version.height || 0,
          });
        }
      }
    } catch {
      // lewati array yang tidak valid
    }
  }

  return results;
}

/** Ambil URL gambar dari data "image_versions2". */
function imageUrls(html) {
  const results = [];

  for (const match of html.matchAll(/"image_versions2":\{"candidates":\[(.*?)\]/g)) {
    try {
      const candidates = JSON.parse(`[${match[1]}]`);
      const best = candidates
        .filter((c) => c?.url)
        .sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))[0];
      if (best) results.push(best.url.replace(/\\\//g, '/'));
    } catch {
      // lewati
    }
  }

  return [...new Set(results)];
}

function captionOf(html) {
  const match = html.match(/"caption":\{"text":"((?:[^"\\]|\\.)*)"/);
  if (!match) return '';

  try {
    return JSON.parse(`"${match[1]}"`).trim();
  } catch {
    return match[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim();
  }
}

export default {
  name: 'threads',
  test: (url) => /threads\.(net|com)/i.test(url) && /\/post\//i.test(url),

  async run(ctx, url) {
    const pageUrl = cleanUrl(url);

    let html;
    try {
      const res = await fetchPage(pageUrl);
      if (!res.ok) throw new Error(`Threads merespons HTTP ${res.status}`);
      html = await res.text();
    } catch (err) {
      logger.warn(`[threads] gagal buka halaman: ${err.message}`);
      await ctx.reply(`Gagal membuka link Threads.\n${err.message}`);
      return;
    }

    const caption = captionOf(html);
    const videos = videoUrls(html).sort((a, b) => b.width * b.height - a.width * a.height);

    if (videos.length > 0) {
      const buffer = await fetchBuffer(videos[0].url, { Referer: 'https://www.threads.net/' });
      await sendVideo(ctx, buffer, buildCaption('Threads', [['Caption', caption]]) || caption, 'threads.mp4');
      logger.info(`[threads] video terkirim ke ${ctx.remoteJid}`);
      return;
    }

    const images = imageUrls(html).slice(0, 10);
    if (images.length > 0) {
      for (const [index, image] of images.entries()) {
        const buffer = await fetchBuffer(image, { Referer: 'https://www.threads.net/' });
        await sendImage(ctx, buffer, index === 0 ? caption : '');
      }
      logger.info(`[threads] ${images.length} gambar terkirim ke ${ctx.remoteJid}`);
      return;
    }

    await ctx.reply('Tidak ada foto/video di postingan Threads itu. Pastikan link-nya link postingan (bukan profil).');
  },
};
