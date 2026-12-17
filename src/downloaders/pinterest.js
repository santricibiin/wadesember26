import fs from 'node:fs';
import { logger } from '../logger.js';
import { downloadVideo, hasYtDlp } from '../lib/ytdlp.js';
import { downloadHls } from '../lib/hls.js';
import { buildCaption, fetchBuffer, formatSize, sendImage, sendVideo } from './common.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MP4_RE = /https:\/\/[A-Za-z0-9.-]*pinimg\.com\/videos\/[A-Za-z0-9/_.%()-]+\.mp4/gi;
const HLS_RE = /https:\/\/[A-Za-z0-9.-]*pinimg\.com\/videos\/[A-Za-z0-9/_.%()-]+\.m3u8/gi;
const IMG_RE = /https:\/\/i\.pinimg\.com\/[A-Za-z0-9/_.-]+\.(?:jpg|jpeg|png|webp|gif)/i;

function decodeEntities(text = '') {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/\\u0026/gi, '&');
}

function metaMap(html) {
  const map = new Map();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/(?:property|name)=["']([^"']+)["']/i)?.[1];
    const content = tag.match(/content=["']([^"']*)["']/i)?.[1];
    if (key && content && !map.has(key.toLowerCase())) map.set(key.toLowerCase(), decodeEntities(content).trim());
  }
  return map;
}

function score(url) {
  const height = Number(url.match(/(\d{3,4})p/i)?.[1] || 0);
  let extra = 0;
  if (/1080|720/.test(url)) extra = 1;
  return height * 10 + extra;
}

function pickBest(urls) {
  return [...new Set(urls.filter(Boolean))].sort((a, b) => score(b) - score(a))[0] ?? '';
}

/** JSON "video_list" di dalam HTML (walau di-escape). */
function videoListFromHtml(html) {
  const idx = html.indexOf('"video_list"');
  if (idx === -1) return [];

  const start = html.indexOf('{', idx);
  if (start === -1) return [];

  let depth = 0;
  for (let i = start; i < Math.min(html.length, start + 300000); i++) {
    if (html[i] === '{') depth++;
    else if (html[i] === '}') {
      depth--;
      if (depth === 0) {
        try {
          const obj = JSON.parse(html.slice(start, i + 1));
          return Object.values(obj ?? {})
            .map((v) => ({ url: decodeEntities(v?.url || ''), height: v?.height || 0 }))
            .filter((v) => v.url);
        } catch {
          return [];
        }
      }
    }
  }

  return [];
}

export function extractMedia(html) {
  const flat = decodeEntities(html);
  const meta = metaMap(flat);
  const list = videoListFromHtml(flat);

  const mp4s = [
    meta.get('og:video:secure_url'),
    meta.get('og:video:url'),
    meta.get('og:video'),
    ...(flat.match(MP4_RE) ?? []),
    ...list.map((v) => v.url).filter((u) => /\.mp4/i.test(u)),
  ];

  const hls = [
    ...(flat.match(HLS_RE) ?? []),
    ...list.map((v) => v.url).filter((u) => /\.m3u8/i.test(u)),
  ];

  return {
    video: pickBest(mp4s),
    hls: hls[0] ?? '',
    image: meta.get('og:image') || flat.match(IMG_RE)?.[0] || '',
    title: meta.get('og:title') || '',
  };
}

/* ---------- Pinterest resource API (tanpa login) ---------- */

let session = { cookies: '', csrf: '', at: 0 };

async function getSession() {
  if (session.csrf && Date.now() - session.at < 10 * 60 * 1000) return session;

  const res = await fetch('https://id.pinterest.com/', {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20000),
  });

  const cookies = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const csrf = cookies.match(/csrftoken=([^;]+)/)?.[1] ?? '';
  session = { cookies, csrf, at: Date.now() };
  return session;
}

async function pinResource(pinId) {
  const { cookies, csrf } = await getSession();
  const source = `/pin/${pinId}/`;
  const url = `https://id.pinterest.com/resource/PinResource/get/?${new URLSearchParams({
    source_url: source,
    data: JSON.stringify({ options: { id: pinId, field_set_key: 'detailed' }, context: {} }),
    _: String(Date.now()),
  })}`;

  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'application/json, text/javascript, */*, q=0.01',
      Referer: `https://id.pinterest.com${source}`,
      'X-Requested-With': 'XMLHttpRequest',
      'X-APP-VERSION': 'c056fb7',
      'X-Pinterest-AppState': 'active',
      'X-Pinterest-Source-Url': source,
      'X-Pinterest-PWS-Handler': 'www/[id].js',
      'X-CSRFToken': csrf,
      Cookie: cookies,
    },
    signal: AbortSignal.timeout(25000),
  });

  const json = await res.json().catch(() => null);
  const data = json?.resource_response?.data;

  if (!data || json?.resource_response?.error) {
    logger.warn(`[pinterest] resource api: ${json?.resource_response?.error?.message ?? 'tidak ada data'}`);
    return null;
  }

  const list = Object.values(data.videos?.video_list ?? {}).map((v) => ({
    url: v?.url || '',
    height: v?.height || 0,
  }));

  return {
    title: data.title || data.grid_title || '',
    image: data.images?.orig?.url || '',
    video: pickBest(
      [...list.map((v) => v.url).filter((u) => /\.mp4/i.test(u)), data.videos?.video_url].filter(Boolean),
    ),
    hls: list.map((v) => v.url).find((u) => /\.m3u8/i.test(u)) ?? '',
  };
}

/* ---------- util ---------- */

function pinIdFrom(url) {
  return url.match(/\/(?:pin|reel|ideas?)\/([A-Za-z0-9_-]+)/)?.[1] ?? '';
}

async function resolveShortLink(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20000),
  });
  return res.url || url;
}

async function fetchPage(pageUrl) {
  const res = await fetch(pageUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) throw new Error(`Pinterest merespons HTTP ${res.status}`);
  return res.text();
}

async function tryYtDlp(ctx, pageUrl, caption) {
  if (!hasYtDlp()) return false;

  let result;
  try {
    result = await downloadVideo(pageUrl, { maxHeight: 1080 });
  } catch (err) {
    logger.warn(`[pinterest] yt-dlp gagal: ${err.message}`);
    return false;
  }

  try {
    const buffer = fs.readFileSync(result.filePath);
    await sendVideo(ctx, buffer, caption, 'pinterest.mp4');
    logger.info(`[pinterest] video (yt-dlp) terkirim ke ${ctx.remoteJid}`);
    return true;
  } finally {
    result.cleanup();
  }
}

/* ---------- fitur ---------- */

export default {
  name: 'pinterest',
  test: (url) => /pinterest\.[a-z.]+|pin\.it/i.test(url),

  async run(ctx, url) {
    try {
      const pageUrl = /pin\.it/i.test(url) ? await resolveShortLink(url) : url;

      if (!/pinterest\.[a-z.]+/i.test(pageUrl) || !pinIdFrom(pageUrl)) {
        await ctx.reply('Link Pinterest-nya tidak valid. Kirim link pin (contoh: https://pin.it/xxxx atau https://www.pinterest.com/pin/123/).');
        return;
      }

      // 1) Baca HTML halaman pin
      let page = { video: '', hls: '', image: '', title: '' };
      try {
        page = extractMedia(await fetchPage(pageUrl));
        logger.info(
          `[pinterest] html: mp4=${Boolean(page.video)} hls=${Boolean(page.hls)} image=${Boolean(page.image)}`,
        );
      } catch (err) {
        logger.warn(`[pinterest] gagal baca halaman: ${err.message}`);
      }

      // 2) Resource API (lebih akurat untuk pin video)
      let api = null;
      if (!page.video && !page.hls) {
        try {
          api = await pinResource(pinIdFrom(pageUrl));
          if (api) logger.info(`[pinterest] api: mp4=${Boolean(api.video)} hls=${Boolean(api.hls)}`);
        } catch (err) {
          logger.warn(`[pinterest] resource api error: ${err.message}`);
        }
      }

      const media = {
        video: page.video || api?.video || '',
        hls: page.hls || api?.hls || '',
        image: page.image || api?.image || '',
        title: page.title || api?.title || '',
      };

      const caption = buildCaption('Pinterest', [['Judul', media.title]]);

      if (media.video) {
        const buffer = await fetchBuffer(media.video, { Referer: 'https://www.pinterest.com/' });
        await sendVideo(ctx, buffer, caption, 'pinterest.mp4');
        logger.info(`[pinterest] video mp4 terkirim ke ${ctx.remoteJid} (${formatSize(buffer.length)})`);
        return;
      }

      if (media.hls) {
        const buffer = await downloadHls(media.hls);
        await sendVideo(ctx, buffer, caption, 'pinterest.mp4');
        logger.info(`[pinterest] video hls terkirim ke ${ctx.remoteJid} (${formatSize(buffer.length)})`);
        return;
      }

      if (await tryYtDlp(ctx, pageUrl, caption)) return;

      if (media.image) {
        const original = media.image.replace(/\/\d+x\d*\//, '/originals/');
        const buffer = await fetchBuffer(original, { Referer: 'https://www.pinterest.com/' }).catch(() =>
          fetchBuffer(media.image, { Referer: 'https://www.pinterest.com/' }),
        );

        await sendImage(ctx, buffer, buildCaption('Pinterest (gambar)', [['Judul', media.title]]));
        await ctx.reply('_Catatan: dari link itu bot hanya menemukan gambar, bukan video._');
        logger.info(`[pinterest] gambar terkirim ke ${ctx.remoteJid}`);
        return;
      }

      await ctx.reply('Tidak ada foto/video yang bisa diambil dari pin itu. Pastikan link-nya link pin, bukan halaman profil/pencarian.');
    } catch (err) {
      logger.warn(`[pinterest] gagal: ${err.message}`);
      await ctx.reply(`Gagal mengunduh dari Pinterest.\n${err.message}`);
    }
  },
};
