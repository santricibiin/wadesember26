import fs from 'node:fs';
import path from 'node:path';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { runFfmpeg } from '../lib/ffmpeg.js';
import { imageToPdf } from '../lib/pdf.js';

/* ---------------- Gambar -> PDF ---------------- */

function quotedMessage(msg) {
  const context = msg.message?.extendedTextMessage?.contextInfo;
  return context?.quotedMessage ? { message: context.quotedMessage, key: msg.key } : null;
}

function mediaMessage(msg) {
  const inner = msg.message ?? {};
  if (inner.imageMessage || inner.stickerMessage || inner.documentMessage) {
    return { message: inner, key: msg.key };
  }
  return quotedMessage(msg);
}

function mediaInfo(inner) {
  const image = inner.imageMessage;
  if (image) return { mimetype: image.mimetype || 'image/jpeg', type: 'image' };

  const sticker = inner.stickerMessage;
  if (sticker) return { mimetype: sticker.mimetype || 'image/webp', type: 'sticker' };

  const doc = inner.documentMessage;
  if (doc) return { mimetype: doc.mimetype || '', type: 'document' };

  return null;
}

function tmpPath(extension) {
  fs.mkdirSync(config.tmpDir, { recursive: true });
  return path.join(config.tmpDir, `imgpdf_${Date.now()}.${extension}`);
}

async function convertToJpeg(buffer, mimetype) {
  if (/jpe?g/i.test(mimetype)) return buffer;

  const inputPath = tmpPath('input');
  const outputPath = tmpPath('jpg');

  try {
    fs.writeFileSync(inputPath, buffer);
    await runFfmpeg(['-y', '-i', inputPath, '-frames:v', '1', '-q:v', '2', outputPath]);
    return fs.readFileSync(outputPath);
  } finally {
    fs.rmSync(inputPath, { force: true });
    fs.rmSync(outputPath, { force: true });
  }
}

async function handleImageToPdf(ctx) {
  const media = mediaMessage(ctx.msg);
  const info = media ? mediaInfo(media.message) : null;

  if (!media || !info) {
    await ctx.reply('Kirim gambar dengan caption *.imgpdf*, atau reply gambar lalu kirim *.imgpdf*.');
    return;
  }

  if (info.type === 'document' && !/^image\//i.test(info.mimetype)) {
    await ctx.reply('File itu bukan gambar. Kirim/reply foto (jpg, png, webp).');
    return;
  }

  await ctx.reply('_Sedang mengonversi gambar ke PDF..._');

  let buffer;
  try {
    buffer = await downloadMediaMessage(media, 'buffer', {}, { logger });
  } catch (err) {
    logger.warn(`[imgpdf] gagal unduh gambar: ${err.message}`);
    await ctx.reply('Gagal mengambil gambar dari pesan itu. Coba kirim ulang gambarnya.');
    return;
  }

  try {
    const jpeg = await convertToJpeg(buffer, info.mimetype);
    const pdf = imageToPdf(jpeg);
    const fileName = `gambar-${Date.now()}.pdf`;

    await ctx.sock.sendMessage(
      ctx.remoteJid,
      { document: pdf, fileName, mimetype: 'application/pdf', caption: 'Gambar berhasil diubah ke PDF.' },
      { quoted: ctx.msg },
    );
    logger.info(`[imgpdf] PDF terkirim ke ${ctx.remoteJid}`);
  } catch (err) {
    logger.warn(`[imgpdf] gagal: ${err.message}`);
    await ctx.reply(`Gagal membuat PDF.\n${err.message}`);
  }
}

/* ---------------- Teks -> Suara (TTS) ---------------- */

const TTS_LANGS = new Set(
  (
    'af sq ar hy ca zh zh-cn zh-tw zh-yue hr cs da nl en en-au en-uk en-us eo fi fr de el ht hi hu is id it ja ko la lv mk no pl pt pt-br ro ru sr sk es es-es es-us sw sv ta th tr vi cy'
  ).split(' '),
);

const MAX_TTS_CHARS = 100;

function chunkText(text) {
  const parts = text.split(/[\n.!?;,]+/).filter((p) => p.trim());
  const output = [];
  let current = '';

  for (const part of parts) {
    const pieces = part.length > MAX_TTS_CHARS ? part.match(new RegExp(`.{1,${MAX_TTS_CHARS}}`, 'g')) ?? [] : [part];

    for (const piece of pieces) {
      const candidate = current ? `${current} ${piece.trim()}` : piece.trim();
      if (candidate.length <= MAX_TTS_CHARS) {
        current = candidate;
      } else {
        if (current) output.push(current);
        current = piece.trim();
      }
    }
  }

  if (current) output.push(current);
  return output;
}

async function googleTts(text, lang) {
  const chunks = chunkText(text.slice(0, 1000));
  if (chunks.length === 0) throw new Error('Teks kosong.');

  const buffers = [];
  for (const [index, chunk] of chunks.entries()) {
    const params = new URLSearchParams({
      ie: 'UTF-8',
      tl: lang,
      q: chunk,
      total: String(chunks.length),
      idx: String(index),
      client: 'tw-ob',
      textlen: String(chunk.length),
    });

    const res = await fetch(`https://translate.google.com/translate_tts?${params.toString()}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) throw new Error(`Google TTS merespons HTTP ${res.status}`);
    buffers.push(Buffer.from(await res.arrayBuffer()));
  }

  return Buffer.concat(buffers);
}

async function mp3ToOpus(mp3) {
  const inputPath = tmpPath('mp3');
  const outputPath = tmpPath('ogg');

  try {
    fs.writeFileSync(inputPath, mp3);
    await runFfmpeg(['-y', '-i', inputPath, '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1', outputPath]);
    return fs.readFileSync(outputPath);
  } finally {
    fs.rmSync(inputPath, { force: true });
    fs.rmSync(outputPath, { force: true });
  }
}

async function handleTts(ctx) {
  const args = [...ctx.args];
  let lang = 'id';

  if (args[0] && args[0].length === 2 && TTS_LANGS.has(args[0].toLowerCase())) {
    lang = args.shift().toLowerCase();
  }

  let text = args.join(' ').trim();
  if (!text) {
    const quoted = ctx.msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    text = (quoted?.conversation || quoted?.extendedTextMessage?.text || '').trim();
  }

  if (!text) {
    await ctx.reply('Contoh:\n*.tts Halo apa kabar?*\n*.tts en Hello world*\n\nBalas pesan teks dengan *.tts* juga bisa.');
    return;
  }

  let audio;
  try {
    audio = await googleTts(text, lang);
  } catch (err) {
    logger.warn(`[tts] gagal: ${err.message}`);
    await ctx.reply(`Gagal membuat suara.\n${err.message}`);
    return;
  }

  try {
    const opus = await mp3ToOpus(audio);
    await ctx.sock.sendMessage(
      ctx.remoteJid,
      { audio: opus, mimetype: 'audio/ogg; codecs=opus', ptt: true },
      { quoted: ctx.msg },
    );
  } catch (err) {
    logger.warn(`[tts] konversi opus gagal, kirim mp3: ${err.message}`);
    await ctx.sock.sendMessage(
      ctx.remoteJid,
      { audio, mimetype: 'audio/mpeg', ptt: false },
      { quoted: ctx.msg },
    );
  }

  logger.info(`[tts] audio terkirim ke ${ctx.remoteJid} (${lang})`);
}

/* ---------------- fitur ---------------- */

export default {
  name: 'maker',
  commands: ['imgpdf', 'topdf', 'tts', 'gtts'],
  description: 'Gambar ke PDF dan teks ke suara',
  usage: '.imgpdf (caption foto) / .tts <teks>',

  async run(ctx) {
    if (['imgpdf', 'topdf'].includes(ctx.command)) {
      await handleImageToPdf(ctx);
      return;
    }

    await handleTts(ctx);
  },
};
