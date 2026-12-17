import fs from 'node:fs';
import path from 'node:path';
import {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import { config } from './config.js';
import { logger } from './logger.js';
import { registerMessageHandler } from './handler.js';

const silentLogger = pino({ level: 'silent' });

/**
 * Membuat koneksi WhatsApp dan mengelola login memakai pairing code.
 * @param {(sock: import('@whiskeysockets/baileys').WASocket) => void} onReady
 */
export async function connect(onReady) {
  fs.mkdirSync(config.sessionDir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(config.sessionDir);

  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    logger.warn('Gagal mengambil versi WhatsApp terbaru, memakai versi bawaan Baileys');
  }

  const sock = makeWASocket({
    ...(version ? { version } : {}),
    auth: state,
    logger: silentLogger,
    printQRInTerminal: false,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
  });

  sock.ev.on('creds.update', saveCreds);
  await registerMessageHandler(sock);

  // Pairing code: minta kode koneksi jika sesi belum terdaftar
  if (!state.creds.registered) {
    if (!config.phoneNumber) {
      logger.error('BOT_PHONE belum diisi di .env — tidak bisa meminta pairing code');
    } else {
      requestPairingCode(sock);
    }
  }

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      logger.info('QR diterima. Login memakai pairing code, bukan QR.');
    }

    if (connection === 'open') {
      logger.info(`Terhubung ke WhatsApp sebagai ${sock.user?.id ?? 'unknown'}`);
      onReady?.(sock);
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      const restartRequired = statusCode === DisconnectReason.restartRequired;

      if (loggedOut) {
        logger.warn(`Sesi logout (kode ${statusCode}). Hapus folder ${config.sessionDir} lalu login ulang.`);
        return;
      }

      const delay = restartRequired ? 0 : 3000;
      logger.warn(`Koneksi tertutup (kode ${statusCode ?? 'unknown'}), menyambung ulang dalam ${delay}ms`);
      setTimeout(() => connect(onReady).catch((err) => logger.error(err, 'Gagal menyambung ulang')), delay);
    }
  });

  return sock;
}

/**
 * Meminta pairing code 8 digit untuk login lewat menu "Perangkat Tertaut".
 */
async function requestPairingCode(sock) {
  try {
    // Tunggu socket siap sebelum meminta kode
    await new Promise((resolve) => setTimeout(resolve, 3000));
    const code = await sock.requestPairingCode(config.phoneNumber);
    const formatted = code.match(/.{1,4}/g)?.join('-') ?? code;

    logger.info('====================================================');
    logger.info(`Masukkan kode pairing berikut di WhatsApp ${config.phoneNumber}:`);
    logger.info(`  >> ${formatted} <<`);
    logger.info('WhatsApp > Perangkat Tertaut > Tautkan perangkat > Tautkan dengan nomor telepon');
    logger.info('====================================================');
  } catch (err) {
    logger.error(err, 'Gagal meminta pairing code');
  }
}
