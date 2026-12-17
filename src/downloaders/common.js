const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const MAX_INLINE_BYTES = 64 * 1024 * 1024;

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
