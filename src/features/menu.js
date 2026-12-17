import { config } from '../config.js';

function buildMenu(features, prefix) {
  const lines = features.map((feature) => {
    const usage = feature.usage || `${prefix}${feature.commands[0]}`;
    const description = feature.description ? ` — ${feature.description}` : '';
    return `• ${usage}${description}`;
  });

  return [`*Menu ${config.botName}*`, '', ...lines, '', 'Kirim link tanpa perintah juga otomatis diproses.'].join('\n');
}

export default {
  name: 'menu',
  commands: ['menu', 'help', 'perintah'],
  description: 'Menampilkan daftar menu',
  usage: '.menu',

  async run(ctx) {
    // ctx.features diisi handler dengan semua fitur yang sudah dimuat.
    const features = ctx.features ?? [];
    await ctx.reply(buildMenu(features, ctx.prefix));
  },
};
