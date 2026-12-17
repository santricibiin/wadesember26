import { config } from '../config.js';
import { logger } from '../logger.js';
import { detectPlatform, findSupportedLink } from '../downloaders/index.js';

const HELP = `*Downloader*
Kirim link atau pakai perintah:

• .dl <link>      video/audio (TikTok/Threads/FB/YouTube/Pinterest/CapCut)
• .mp3 <link>     audio mp3 dari YouTube
• .dl mp3 <link>  sama saja
• .spotify <link> lagu Spotify (mp3)
• .mediafire <link> / .mf
• .gdrive <link>

Contoh:
.dl https://vt.tiktok.com/xxxx/
.dl https://youtu.be/xxxx
.mp3 https://youtu.be/xxxx
.spotify https://open.spotify.com/track/xxxx

Link yang dikirim tanpa perintah juga otomatis diproses.`;

async function handle(ctx, url, audioMode) {
  const platform = detectPlatform(url);

  if (!platform) {
    await ctx.reply(`Link itu belum didukung.\n\n${HELP}`);
    return false;
  }

  await ctx.reply('_Sedang diproses, mohon tunggu..._');
  logger.info(`[${platform.name}] ${ctx.sender} -> ${url}`);

  await platform.run(ctx, url, { audio: audioMode });
  return true;
}

function parseArgs(ctx) {
  const args = [...ctx.args];
  const audioFromCommand = ['mp3', 'ytmp3'].includes(ctx.command);
  const audioFromFlag = args[0]?.toLowerCase() === 'mp3';
  if (audioFromFlag) args.shift();

  const url = args.find((a) => /^https?:\/\//i.test(a)) ?? findSupportedLink(ctx.text);

  return { url, audioMode: audioFromCommand || audioFromFlag };
}

export default {
  name: 'dl',
  commands: [
    'dl',
    'tiktok',
    'tt',
    'threads',
    'threadsdl',
    'fb',
    'facebook',
    'yt',
    'youtube',
    'ytmp3',
    'mp3',
    'pin',
    'pinterest',
    'spotify',
    'spotifydl',
    'capcut',
    'mediafire',
    'mf',
    'gdrive',
  ],
  description: 'Unduh media dari TikTok, Threads, Facebook, YouTube, Pinterest, Spotify, CapCut, MediaFire, Google Drive',

  async run(ctx) {
    const { url, audioMode } = parseArgs(ctx);

    if (!url) {
      await ctx.reply(HELP);
      return;
    }

    await handle(ctx, url, audioMode);
  },

  /** Link yang dikirim tanpa prefix langsung diproses. */
  async onMessage(ctx) {
    if (!config.autoDownload) return false;

    const url = findSupportedLink(ctx.text);
    if (!url) return false;

    return handle(ctx, url, false);
  },
};
