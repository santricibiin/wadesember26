import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../config.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const MAX_INLINE_BYTES = 64 * 1024 * 1024;

/** Batas atas file yang dikirim sebagai dokumen WhatsApp. */
export const MAX_DOCUMENT_BYTES = 1900 * 1024 * 1024;

/**
 * Unduh URL ke Buffer.
 * @param {string} url
 * @param {Record<string,string>} [headers]
 */
export async function fetchBuffer(url, headers = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...headers },
    signal: AbortSignal.timeout(120000),
  });

  if (!res.ok) throw new Error(`Gagal mengunduh media (HTTP ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export function formatSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDuration(seconds) {
  if (!seconds || !Number.isFinite(seconds)) return '-';
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function buildCaption(title, rows = []) {
  const lines = [];
  if (title) lines.push(`*${title}*`);
  for (const row of rows) {
    if (row?.[1]) lines.push(`${row[0]}: ${row[1]}`);
  }
  return lines.join('\n');
}

export async function sendVideo(ctx, buffer, caption = '', fileName = 'video.mp4') {
  const tooBig = buffer.length > MAX_INLINE_BYTES;

  await ctx.sock.sendMessage(
    ctx.remoteJid,
    tooBig
      ? {
          document: buffer,
          mimetype: 'video/mp4',
          fileName,
          caption: `${caption}\n_Ukuran ${formatSize(buffer.length)}, dikirim sebagai dokumen._`.trim(),
        }
      : { video: buffer, mimetype: 'video/mp4', caption, fileName: 'video.mp4' },
    { quoted: ctx.msg },
  );
}

export async function sendAudio(ctx, buffer, fileName = 'audio.mp3') {
  await ctx.sock.sendMessage(
    ctx.remoteJid,
    { audio: buffer, mimetype: 'audio/mpeg', fileName, ptt: false },
    { quoted: ctx.msg },
  );
}

export async function sendImage(ctx, buffer, caption = '') {
  await ctx.sock.sendMessage(ctx.remoteJid, { image: buffer, caption }, { quoted: ctx.msg });
}

function safeFileName(name = 'file') {
  return name.replace(/[\\/:*?"<>|\n\r]/g, '_').slice(0, 120) || 'file';
}

function fileNameFromDisposition(header = '') {
  const utf8 = header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (utf8) {
    try {
      return decodeURIComponent(utf8);
    } catch {
      return utf8;
    }
  }
  const plain = header.match(/filename="?([^";]+)"?/i)?.[1];
  return plain ? decodeURIComponent(plain) : '';
}

/**
 * Unduh URL ke file sementara (cocok untuk file besar).
 * @returns {Promise<{filePath: string, fileName: string, mimetype: string, size: number, cleanup: Function}>}
 */
export async function downloadToFile(url, headers = {}, fallbackName = 'file') {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });

  if (!res.ok) throw new Error(`Gagal mengunduh file (HTTP ${res.status})`);
  return saveResponseToFile(res, fallbackName);
}

/** Simpan body response HTTP ke file sementara. */
export async function saveResponseToFile(res, fallbackName = 'file') {
  if (!res.body) throw new Error('Server tidak mengirim isi file.');

  const dispositionName = fileNameFromDisposition(res.headers.get('content-disposition') || '');
  const fileName = safeFileName(dispositionName || fallbackName);
  const mimetype = (res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();

  fs.mkdirSync(config.tmpDir, { recursive: true });
  const filePath = path.join(config.tmpDir, `dl_${Date.now()}_${fileName}`);

  try {
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(filePath));
  } catch (err) {
    fs.rmSync(filePath, { force: true });
    throw err;
  }

  const size = fs.statSync(filePath).size;
  const cleanup = () => fs.rmSync(filePath, { force: true });

  return { filePath, fileName, mimetype, size, cleanup };
}

/** Kirim file dari disk sebagai dokumen WhatsApp. */
export async function sendDocument(ctx, filePath, fileName, mimetype = 'application/octet-stream', caption = '') {
  await ctx.sock.sendMessage(
    ctx.remoteJid,
    {
      document: { url: filePath },
      fileName,
      mimetype,
      caption,
    },
    { quoted: ctx.msg },
  );
}
