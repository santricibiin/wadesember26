/**
 * Fitur: ping -> pong
 * Contoh: .ping
 */
export default {
  name: 'ping',
  commands: ['ping', 'p'],
  description: 'Membalas pesan dengan "pong"',
  usage: '.ping',

  async run(ctx) {
    const sentAt = Number(ctx.msg.messageTimestamp ?? 0) * 1000;
    const latency = sentAt ? Date.now() - sentAt : null;

    const lines = ['pong 🏓'];
    if (latency !== null) lines.push(`Latensi: ${Math.max(latency, 0)}ms`);

    await ctx.reply(lines.join('\n'));
  },
};
