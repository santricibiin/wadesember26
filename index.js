import { config } from './src/config.js';
import { logger } from './src/logger.js';
import { connect } from './src/connection.js';

process.on('uncaughtException', (err) => logger.error(err, 'Uncaught exception'));
process.on('unhandledRejection', (err) => {
  // Retry-request internal Baileys kadang gagal (bad-request) saat dekripsi pesan; cukup debug.
  if (err?.message === 'bad-request') {
    logger.debug('Retry request Baileys gagal (bad-request), diabaikan');
    return;
  }
  logger.error(err, 'Unhandled rejection');
});

logger.info(`Menjalankan ${config.botName}...`);

connect((sock) => {
  const self = sock.user?.id ? ` (${sock.user.id.split('@')[0].split(':')[0]})` : '';
  logger.info(`${config.botName} siap menerima perintah${self}`);
}).catch((err) => {
  logger.error(err, 'Gagal memulai koneksi');
  process.exit(1);
});
