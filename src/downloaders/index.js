import facebook from './facebook.js';
import pinterest from './pinterest.js';
import tiktok from './tiktok.js';
import youtube from './youtube.js';

/** Urutan penting: platform yang lebih spesifik dicek lebih dulu. */
export const platforms = [tiktok, pinterest, facebook, youtube];

const LINK_RE = /https?:\/\/[^\s<>"']+/gi;

export function detectPlatform(url = '') {
  return platforms.find((p) => p.test(url)) ?? null;
}

/** Ambil link pertama di dalam teks yang platformnya didukung. */
export function findSupportedLink(text = '') {
  const links = text.match(LINK_RE) ?? [];
  for (const link of links) {
    const clean = link.replace(/[.,;!?)]+$/, '');
    if (detectPlatform(clean)) return clean;
  }
  return null;
}
