import { logger } from '../logger.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAX_TEXT = 8000;

function slugify(text = '') {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

async function getJson(url, timeout = 20000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeout),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* ---------------- Lirik ---------------- */

async function findSong(query) {
  const json = await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=5`);
  const tracks = json?.results ?? [];
  if (tracks.length === 0) throw new Error('Lagu tidak ditemukan.');

  return tracks.map((t) => ({
    title: t.trackName,
    artist: t.artistName,
    album: t.collectionName || '',
  }));
}

async function fetchLyrics(artist, title) {
  // LRCLIB punya banyak lagu Indonesia dan tidak butuh API key.
  try {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    const results = await getJson(`https://lrclib.net/api/search?${params.toString()}`, 25000);
    const match = (results ?? []).find((r) => r?.plainLyrics);
    if (match) return match.plainLyrics.trim();
  } catch (err) {
    logger.warn(`[lirik] lrclib gagal: ${err.message}`);
  }

  const res = await fetch(
    `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
    { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) },
  );

  if (!res.ok) return '';
  const json = await res.json().catch(() => null);
  return (json?.lyrics ?? '').trim();
}

async function handleLyrics(ctx, query) {
  let songs;
  try {
    songs = await findSong(query);
  } catch (err) {
    await ctx.reply(`Lirik tidak ditemukan untuk "${query}".\n${err.message}`);
    return;
  }

  for (const song of songs.slice(0, 3)) {
    let lyrics = '';
    try {
      lyrics = await fetchLyrics(song.artist, song.title);
    } catch (err) {
      logger.warn(`[lirik] ${song.artist} - ${song.title}: ${err.message}`);
    }

    if (!lyrics) continue;

    const text = [
      `*${song.title}*`,
      `Artis: ${song.artist}`,
      song.album ? `Album: ${song.album}` : '',
      '',
      lyrics.slice(0, MAX_TEXT),
    ]
      .filter((line) => line !== '')
      .join('\n');

    await ctx.reply(text);
    return;
  }

  await ctx.reply(`Lirik untuk "${query}" tidak tersedia. Coba tulis "artis judul lagu".`);
}

/* ---------------- Chord ---------------- */

function parseChordPage(html) {
  const scripts = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];

  for (const script of scripts) {
    let data;
    try {
      data = JSON.parse(script[1]);
    } catch {
      continue;
    }

    const found = findMusicComposition(data);
    if (found?.text) {
      return { name: found.name ?? '', text: found.text };
    }
  }

  return null;
}

function findMusicComposition(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findMusicComposition(item);
      if (found) return found;
    }
    return null;
  }

  if (node['@type'] === 'MusicComposition' && node.text) return node;
  return findMusicComposition(node['@graph'] ?? node.itemListElement ?? null);
}

async function fetchChordPage(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) return null;
  return parseChordPage(await res.text());
}

async function handleChord(ctx, query) {
  const slug = slugify(query);
  if (!slug) {
    await ctx.reply('Contoh: *.lirik chord melukis senja*');
    return;
  }

  const candidates = [`https://chordzilla.id/chord/${slug}`];

  // Coba juga pola artis/lagu kalau pencarian pertama gagal.
  const words = slug.split('-');
  if (words.length > 2) {
    candidates.push(`https://chordzilla.id/chord/${words.slice(0, 2).join('-')}/${words.slice(2).join('-')}`);
  }

  for (const url of candidates) {
    let chord = null;
    try {
      chord = await fetchChordPage(url);
    } catch (err) {
      logger.warn(`[lirik] chord ${url}: ${err.message}`);
    }

    if (chord?.text) {
      const text = [`*Chord: ${chord.name || query}*`, '', chord.text.slice(0, MAX_TEXT)].join('\n');
      await ctx.reply(text);
      return;
    }
  }

  await ctx.reply(
    `Chord "${query}" tidak ditemukan. Coba tulis judulnya lebih spesifik, misalnya:\n*.lirik chord melukis senja*`,
  );
}

/* ---------------- fitur ---------------- */

export default {
  name: 'lirik',
  commands: ['lirik', 'lyrics', 'lyric', 'chord', 'kunci'],
  description: 'Cari lirik lagu dan chord gitar',
  usage: '.lirik <judul> / .lirik chord <judul>',

  async run(ctx) {
    const args = [...ctx.args];
    const wantsChord = ctx.command === 'chord' || ctx.command === 'kunci' || ['chord', 'kunci'].includes(args[0]?.toLowerCase());

    if (['chord', 'kunci'].includes(args[0]?.toLowerCase())) args.shift();

    const query = args.join(' ').trim();
    if (!query) {
      await ctx.reply(
        wantsChord
          ? 'Contoh: *.lirik chord melukis senja*'
          : 'Contoh: *.lirik never gonna give you up*\n*.lirik chord melukis senja*',
      );
      return;
    }

    if (wantsChord) {
      await handleChord(ctx, query);
      return;
    }

    await handleLyrics(ctx, query);
  },
};
