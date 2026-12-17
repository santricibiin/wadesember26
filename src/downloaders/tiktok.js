import { logger } from '../logger.js';
import { buildCaption, fetchBuffer, sendAudio, sendImage, sendVideo } from './common.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absoluteUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.startsWith('/') ? `https://www.tikwm.com${raw}` : raw;
}

async function fetchMedia(url) {
  let res;
  try {
    res = await fetch('https://www.tikwm.com/api/', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({ url, hd: '1' }),
      signal: AbortSignal.timeout(25000),
    });
  } catch (err) {
    throw new Error(`Tidak bisa menghubungi server TikTok: ${err.message}`);
  }

  if (!res.ok) throw new Error(`Server TikTok merespons ${res.status}`);

  const data = await res.json().catch(() => null);
  if (!data || data.code !== 0 || !data.data) {
    throw new Error(data?.msg ? `Gagal: ${data.msg}` : 'Gagal mengambil media dari link tersebut.');
  }

  const d = data.data;
  const images = Array.isArray(d.images) ? d.images.map(absoluteUrl).filter(Boolean) : [];

  return {
    title: d.title || '',
    author: d.author?.nickname || d.author?.unique_id || '',
    video: absoluteUrl(d.hdplay || d.play || ''),
    music: absoluteUrl(d.music || d.music_info?.play || ''),
    images,
  };
}

export default {
  name: 'tiktok',
  test: (url) => /tiktok\.com/i.test(url),

  async run(ctx, url) {
    let media;
    try {
      media = await fetchMedia(url);
    } catch (err) {
      logger.warn(`[tiktok] gagal ambil media: ${err.message}`);
      await ctx.reply(`Gagal memproses link TikTok.\n${err.message}`);
      return;
    }

    const caption = buildCaption('TikTok Downloader', [
      ['Author', media.author],
      ['Judul', media.title],
    ]);

    try {
      if (media.images.length > 0) {
        for (let i = 0; i < media.images.length; i++) {
          const buffer = await fetchBuffer(media.images[i]);
          await sendImage(ctx, buffer, i === 0 ? buildCaption('TikTok Slide', [['Foto', `${media.images.length}`], ['Author', media.author]]) : '');
        }
      } else if (media.video) {
        const buffer = await fetchBuffer(media.video);
        await sendVideo(ctx, buffer, caption, 'tiktok.mp4');
      } else {
        await ctx.reply('Tidak ada video atau foto di link itu.');
        return;
      }
    } catch (err) {
      logger.warn(`[tiktok] gagal kirim media: ${err.message}`);
      await ctx.reply('Media gagal diunduh dari server TikTok. Coba link lain ya.');
      return;
    }

    if (media.music) {
      try {
        await sendAudio(ctx, await fetchBuffer(media.music), 'tiktok.mp3');
      } catch (err) {
        logger.warn(`[tiktok] gagal kirim audio: ${err.message}`);
      }
    }

    logger.info(`[tiktok] terkirim ke ${ctx.remoteJid}`);
  },
};
