import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { logger } from '../logger.js';

const featuresDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Memuat semua file fitur di folder ini secara otomatis.
 * Setiap fitur wajib punya default export:
 *   { name, commands: string[], description?: string, run(ctx) }
 *
 * @returns {Promise<Array<{name: string, commands: string[], description?: string, run: Function}>>}
 */
export async function loadFeatures() {
  const files = fs
    .readdirSync(featuresDir)
    .filter((file) => file.endsWith('.js') && file !== 'index.js')
    .sort();

  const features = [];

  for (const file of files) {
    try {
      const mod = await import(pathToFileURL(path.join(featuresDir, file)).href);
      const feature = mod.default;

      if (!feature || typeof feature.run !== 'function' || !Array.isArray(feature.commands)) {
        logger.warn(`File fitur ${file} tidak valid, dilewati`);
        continue;
      }

      const normalized = {
        ...feature,
        name: feature.name || path.basename(file, '.js'),
        commands: feature.commands.map((c) => c.toLowerCase()),
      };

      const conflict = features.find((f) => f.commands.some((c) => normalized.commands.includes(c)));
      if (conflict) {
        logger.warn(`Perintah bentrok antara "${normalized.name}" dan "${conflict.name}", ${file} dilewati`);
        continue;
      }

      features.push(normalized);
    } catch (err) {
      logger.error(err, `Gagal memuat fitur ${file}`);
    }
  }

  return features;
}
