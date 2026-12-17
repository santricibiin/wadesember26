import fs from 'node:fs';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { downloadAudio, hasYtDlp } from '../lib/ytdlp.js';
import { buildCaption, fetchBuffer, sendAudio, sendImage } from './common.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

function trackId(url) {
  return url.match(/track\/([A-Za-z0-9]{16,})/)?.[1] ?? '';
}

async function apiTrack(id) {
  const basic = Buffer.from(`${config.spotifyClientId}:${config.spotifyClientSecret}`).toString('base64');
  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(20000),
  });

  const tokenJson = await tokenRes.json().catch(() => null);
  if (!tokenJson?.access_token) throw new Error('Gagal mengambil token Spotify');

  const res = await fetch(`https://api.spotify.com/v1/tracks/${id}`, {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    signal: AbortSignal.timeout(20000),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.name) throw new Error(json?.error?.message || `Spotify merespons ${res.status}`);

  return {
    title: json.name,
    artists: (json.artists ?? []).map((a) => a.name).join(', '),
    album: json.album?.name ?? '',
    cover: json.album?.images?.[0]?.url ?? '',
    duration: Math.round((json.duration_ms ?? 0) / 1000),
    preview: json.preview_url ?? '',
  };
}

/** Cadangan tanpa API resmi: oEmbed + halaman embed Spotify. */
async function embedTrack(id) {
  const oembedRes = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${id}`)}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20000),
  });

  if (!oembedRes.ok) throw new Error(`Spotify merespons ${oembedRes.status}`);
  const oembed = await oembedRes.json().catch(() => null);
  if (!oembed?.title) throw new Error('Info lagu Spotify tidak terbaca');

  const embedRes = await fetch(`https://open.spotify.com/embed/track/${id}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20000),
  });
  const html = embedRes.ok ? await embedRes.text() : '';

  const artists = [...html.matchAll(/"name":"((?:[^"\\]|\\.)*)","uri":"spotify:artist:/g)]
    .map((m) => JSON.parse(`"${m[1]}"`))
    .join(', ');

  const durationMs = Number(html.match(/"duration":(\d+)/)?.[1] || 0);
  const preview = html.match(/"audioPreview":\{"url":"([^"]+)"/)?.[1] ?? '';

  return {
    title: oembed.title.replace(/^Spotify Embed:\s*/i, ''),
    artists,
    album: '',
    cover: oembed.thumbnail_url ?? '',
    duration: Math.round(durationMs / 1000),
    preview,
  };
}

async function getTrack(id) {
  try {
    return await apiTrack(id);
  } catch (err) {
    logger.warn(`[spotify] API resmi gagal (${err.message}), pakai data embed`);
    return embedTrack(id);
  }
}

function formatDuration(seconds) {
  const total = Math.round(seconds || 0);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Cadangan kalau yt-dlp tidak ada: pakai preview resmi Spotify (30 detik). */
async function previewAudio(track) {
  if (!track.preview) throw new Error('Preview Spotify tidak tersedia untuk lagu ini.');
  return fetchBuffer(track.preview);
}

export default {
  name: 'spotify',
  test: (url) => /open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\//i.test(url),

  async run(ctx, url) {
    const id = trackId(url);
    if (!id) {
      await ctx.reply('Link Spotify tidak valid. Kirim link lagu, contoh:\nhttps://open.spotify.com/track/xxxxxxxx');
      return;
    }

    let track;
    try {
      track = await getTrack(id);
    } catch (err) {
      logger.warn(`[spotify] metadata gagal: ${err.message}`);
      await ctx.reply(`Gagal mengambil info lagu Spotify.\n${err.message}`);
      return;
    }

    const caption = buildCaption('Spotify', [
      ['Judul', track.title],
      ['Artis', track.artists],
      ['Album', track.album],
      ['Durasi', track.duration ? formatDuration(track.duration) : ''],
    ]);

    if (track.cover) {
      try {
        const cover = await fetchBuffer(track.cover);
        await sendImage(ctx, cover, caption);
      } catch (err) {
        logger.warn(`[spotify] cover gagal: ${err.message}`);
      }
    }

    await ctx.reply('_Sedang mengunduh audio Spotify, mohon tunggu..._');

    let buffer;
    try {
      if (hasYtDlp()) {
        const query = [track.artists, track.title].filter(Boolean).join(' ');
        const result = await downloadAudio(`scsearch1:${query}`);
        try {
          buffer = fs.readFileSync(result.filePath);
        } finally {
          result.cleanup();
        }
      } else {
        buffer = await previewAudio(track);
      }
    } catch (err) {
      logger.warn(`[spotify] audio gagal: ${err.message}`);
      try {
        buffer = await previewAudio(track);
      } catch {
        await ctx.reply(`Gagal mengunduh audio Spotify.\n${err.message}`);
        return;
      }
    }

    await sendAudio(ctx, buffer, `${track.artists || 'Spotify'} - ${track.title}.mp3`);
    logger.info(`[spotify] audio terkirim ke ${ctx.remoteJid}`);
  },
};
