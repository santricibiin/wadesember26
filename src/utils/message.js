/**
 * Mengambil teks dari berbagai tipe pesan umum.
 * @param {import('@whiskeysockets/baileys').proto.IMessage} message
 * @returns {string}
 */
export function extractText(message) {
  return (
    message.conversation ||
    message.extendedTextMessage?.text ||
    message.imageMessage?.caption ||
    message.videoMessage?.caption ||
    message.documentMessage?.caption ||
    message.buttonsResponseMessage?.selectedButtonId ||
    message.listResponseMessage?.singleSelectReply?.selectedRowId ||
    message.templateButtonReplyMessage?.selectedId ||
    ''
  ).trim();
}

/**
 * Mengubah JID WhatsApp menjadi nomor telepon.
 * @param {string} jid
 * @returns {string}
 */
export function jidToNumber(jid = '') {
  return jid.split('@')[0].split(':')[0];
}

/**
 * Chat pribadi bisa memakai JID nomor (@s.whatsapp.net) atau LID (@lid).
 * @param {string} jid
 */
export function isPrivateJid(jid = '') {
  return jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid');
}

/** @param {string} jid */
export function isGroupJid(jid = '') {
  return jid.endsWith('@g.us');
}
