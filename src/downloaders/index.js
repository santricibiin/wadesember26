import capcut from './capcut.js';
import facebook from './facebook.js';
import gdrive from './gdrive.js';
import mediafire from './mediafire.js';
import pinterest from './pinterest.js';
import spotify from './spotify.js';
import threads from './threads.js';
import tiktok from './tiktok.js';
import youtube from './youtube.js';

/** Urutan penting: platform yang lebih spesifik dicek lebih dulu. */
export const platforms = [tiktok, threads, pinterest, facebook, youtube, spotify, capcut, mediafire, gdrive];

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
