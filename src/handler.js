import { config } from './config.js';
import { logger } from './logger.js';
import { loadFeatures } from './features/index.js';
import { extractText, jidToNumber } from './utils/message.js';

/**
 * Menyiapkan pemrosesan pesan masuk dan meneruskannya ke fitur yang cocok.
 */
export async function registerMessageHandler(sock) {
  const features = await loadFeatures();
  logger.info(`Fitur dimuat (${features.length}): ${features.map((f) => f.name).join(', ')}`);

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;

    for (const msg of messages) {
      try {
        await handleMessage(sock, features, msg);
      } catch (err) {
        logger.error(err, 'Gagal memproses pesan');
      }
    }
  });
}

async function handleMessage(sock, features, msg) {
  if (!msg.message || msg.key.fromMe) return;

  const remoteJid = msg.key.remoteJid;
  if (!remoteJid || remoteJid === 'status@broadcast') return;

  const text = extractText(msg.message);
  if (!text) return;

  const senderJid = msg.key.participant || remoteJid;
  const prefix = config.prefixes.find((p) => text.startsWith(p));

  let command;
  let args = [];
  if (prefix) {
    const [rawCommand, ...rest] = text.slice(prefix.length).trim().split(/\s+/);
    command = rawCommand?.toLowerCase();
    args = rest;
  }

  const isAdmin = isAdminMessage(msg);

  const ctx = {
    sock,
    msg,
    text,
    command,
    args,
    features,
    prefix: prefix ?? config.prefixes[0],
    sender: jidToNumber(senderJid),
    senderJid,
    remoteJid,
    isGroup: remoteJid.endsWith('@g.us'),
    isAdmin,
    reply: (content, options = {}) => sendReply(sock, remoteJid, msg, content, options),
  };

  // Semua fitur hanya untuk admin.
  if (!isAdmin) {
    if (command) {
      logger.warn(`[akses] bukan admin: ${candidateIds(msg).join(' | ') || senderJid} -> ${prefix}${command}`);
      await ctx.reply('Bot ini khusus admin.');
    }
    return;
  }

  const feature = command ? features.find((f) => f.commands.includes(command)) : undefined;

  if (feature) {
    logger.info(`[${feature.name}] ${ctx.sender} -> ${prefix}${command} ${args.join(' ')}`.trim());
    await feature.run(ctx);
    return;
  }

  // Pesan biasa (tanpa prefix / bukan perintah): beri kesempatan ke fitur yang punya onMessage
  for (const candidate of features) {
    if (typeof candidate.onMessage !== 'function') continue;
    const handled = await candidate.onMessage(ctx);
    if (handled) return;
  }
}

/** Semua ID yang mungkin menempel di pesan (nomor asli maupun LID). */
function candidateIds(msg) {
  const key = msg.key || {};
  return [key.senderPn, key.participantPn, key.remoteJid, key.participant, key.senderLid, key.participantLid]
    .filter(Boolean)
    .map(jidToNumber);
}

function isAdminMessage(msg) {
  const allowed = [...config.adminNumbers, ...config.adminLids];
  return candidateIds(msg).some((id) => allowed.includes(id));
}

function sendReply(sock, jid, msg, content, options) {
  return sock.sendMessage(
    jid,
    { text: typeof content === 'string' ? content : String(content), ...options },
    { quoted: msg },
  );
}
