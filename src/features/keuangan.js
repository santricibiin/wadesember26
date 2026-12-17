import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const DATA_FILE = path.join(config.dataDir, 'keuangan.json');
const MAX_ENTRIES = 1000;
const WIB_OFFSET = 7 * 60 * 60 * 1000;

/* ---------------- penyimpanan ---------------- */

function loadData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveData(data) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function userData(data, ctx) {
  const key = ctx.sender || ctx.senderJid;
  data[key] ??= { balance: 0, entries: [] };
  return data[key];
}

/* ---------------- format ---------------- */

const money = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

function rupiah(value) {
  const amount = Math.round(value || 0);
  return amount < 0 ? `-Rp${money.format(-amount)}` : `Rp${money.format(amount)}`;
}

/** Kunci tanggal & jam dalam WIB (UTC+7). */
function wibKey(ms = Date.now()) {
  return new Date(ms + WIB_OFFSET).toISOString().slice(0, 10);
}

function wibNow() {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
}

const MONTHS = {
  januari: 1, jan: 1,
  februari: 2, feb: 2,
  maret: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6,
  juli: 7, jul: 7,
  agustus: 8, agu: 8, agt: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10,
  november: 11, nov: 11,
  desember: 12, des: 12, dec: 12,
};

/** Pastikan tanggal benar-benar ada (menolak 31 Februari dan sejenisnya). */
function buildDate(year, month, day) {
  if (!year || !month || !day || month > 12 || day > 31) return null;
  const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const wib = new Date(new Date(`${key}T00:00:00+07:00`).getTime() + WIB_OFFSET);
  if (wib.getUTCDate() !== day || wib.getUTCMonth() + 1 !== month) return null;
  return { key };
}

/** Baca "18 desember 2026", "18 des 2026", atau "2026-12-18". */
function parseDate(text = '') {
  const raw = text.toLowerCase().trim();

  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return buildDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const parts = raw.split(/[\s,]+/).filter(Boolean);
  const day = Number(parts.find((p) => /^\d{1,2}$/.test(p)));
  const monthPart = parts.find((p) => MONTHS[p]);
  // Tahun opsional: kalau tidak diisi, pakai tahun berjalan (WIB).
  const year = Number(parts.find((p) => /^\d{4}$/.test(p))) || Number(wibKey().slice(0, 4));

  if (!day || !monthPart) return null;
  return buildDate(year, MONTHS[monthPart], day);
}

function formatDate(key) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${key}T00:00:00+07:00`));
}

function formatTime(ms) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(new Date(ms))
    .replace(/\./g, ':');
}

/** Terima 5000, 5.000, 5rb, 50k, 1jt, Rp 5.000. */
function parseAmount(raw = '') {
  let text = raw.toLowerCase().replace(/rp\.?/g, '');
  let multiplier = 1;

  if (/juta|jt$/.test(text)) {
    multiplier = 1_000_000;
    text = text.replace(/juta|jt$/, '');
  } else if (/ribu|rb$/.test(text)) {
    multiplier = 1_000;
    text = text.replace(/ribu|rb$/, '');
  } else if (/k$/.test(text)) {
    multiplier = 1_000;
    text = text.replace(/k$/, '');
  }

  // Dengan satuan: koma = desimal, titik = desimal hanya jika 1-2 digit di belakang.
  // Tanpa satuan: titik/koma adalah pemisah ribuan.
  if (multiplier > 1) {
    text = text.includes(',')
      ? text.replace(/\./g, '').replace(',', '.')
      : /\.\d{1,2}$/.test(text)
        ? text
        : text.replace(/\./g, '');
  } else {
    text = text.replace(/[.,]/g, '');
  }
  text = text.replace(/[^\d.]/g, '');

  const value = Number(text);
  return Number.isFinite(value) && text !== '' ? Math.round(value * multiplier) : NaN;
}

/** Ambil nominal dari token terakhir yang berbentuk angka, sisanya jadi alasan. */
function parseEntry(args = []) {
  for (let i = args.length - 1; i >= 0; i--) {
    const amount = parseAmount(args[i]);
    if (Number.isFinite(amount) && amount > 0) {
      const note = args.slice(0, i).join(' ').replace(/[\s]*rp\.?$/i, '').trim();
      return { amount, note };
    }
  }
  return null;
}

/** Total masuk/keluar pada hari ini (WIB). */
function todayTotals(entries) {
  const today = wibKey();
  let income = 0;
  let expense = 0;

  for (const entry of entries) {
    if (wibKey(entry.at) !== today) continue;
    if (entry.type === 'in') income += entry.amount;
    else expense += entry.amount;
  }

  return { income, expense };
}

/* ---------------- perintah ---------------- */

async function setBalance(ctx) {
  const amount = parseAmount(ctx.args[0] ?? '');
  if (!Number.isFinite(amount) || amount < 0) {
    await ctx.reply(`Format: .saldonow 50000\nSekarang saldo: ${rupiah(currentBalance(ctx))}`);
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  user.balance = amount;
  saveData(data);

  await ctx.reply(`Saldo diset: ${rupiah(user.balance)}`);
}

function currentBalance(ctx) {
  const data = loadData();
  const key = ctx.sender || ctx.senderJid;
  return data[key]?.balance ?? 0;
}

async function addEntry(ctx, type) {
  const parsed = parseEntry(ctx.args);
  if (!parsed) {
    const example = type === 'in' ? '.in gaji 50000' : '.out makan 15000';
    await ctx.reply(`Format: ${example}`);
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  user.balance += type === 'in' ? parsed.amount : -parsed.amount;
  user.entries.push({ at: Date.now(), type, amount: parsed.amount, note: parsed.note });
  if (user.entries.length > MAX_ENTRIES) user.entries = user.entries.slice(-MAX_ENTRIES);
  saveData(data);

  const lines = [
    `*${type === 'in' ? 'Pemasukan' : 'Pengeluaran'}* ${type === 'in' ? '+' : '-'}${rupiah(parsed.amount)}`,
    parsed.note ? `Alasan: ${parsed.note}` : '',
    `Saldo sekarang: ${rupiah(user.balance)}`,
  ].filter(Boolean);

  await ctx.reply(lines.join('\n'));
}

async function showTotal(ctx) {
  const data = loadData();
  const user = userData(data, ctx);
  const { income, expense } = todayTotals(user.entries);

  const lines = [
    `*Keuangan* (${wibNow()} WIB)`,
    '',
    `Saldo sekarang: ${rupiah(user.balance)}`,
    `Pemasukan hari ini: ${rupiah(income)}`,
    `Pengeluaran hari ini: ${rupiah(expense)}`,
  ];

  await ctx.reply(lines.join('\n'));
}

async function showHistory(ctx) {
  const input = ctx.args.join(' ').trim();
  const target = input ? parseDate(input) : { key: wibKey() };

  if (!target) {
    await ctx.reply('Format: .histori 18 desember 2026\nBoleh juga .histori 18 des 2026 atau .histori 2026-12-18. Tanpa tanggal = hari ini.');
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  const entries = user.entries.filter((e) => wibKey(e.at) === target.key).sort((a, b) => a.at - b.at);

  let income = 0;
  let expense = 0;
  for (const entry of entries) {
    if (entry.type === 'in') income += entry.amount;
    else expense += entry.amount;
  }

  const lines = [
    `*Histori ${formatDate(target.key)}* (WIB)`,
    '',
    `Pemasukan: ${rupiah(income)}`,
    `Pengeluaran: ${rupiah(expense)}`,
    `Selisih: ${rupiah(income - expense)}`,
  ];

  if (entries.length === 0) {
    lines.push('', 'Tidak ada transaksi di tanggal itu.');
  } else {
    lines.push('', '*Rincian:*');
    for (const entry of entries.slice(-40)) {
      const sign = entry.type === 'in' ? '+' : '-';
      const note = entry.note ? `  ${entry.note}` : '';
      lines.push(`${formatTime(entry.at)}  ${sign}${rupiah(entry.amount)}${note}`);
    }
    if (entries.length > 40) lines.push(`...dan ${entries.length - 40} transaksi lain`);
  }

  await ctx.reply(lines.join('\n'));
}

export default {
  name: 'keuangan',
  commands: ['saldonow', 'in', 'out', 'total', 'saldo', 'histori'],
  description: 'Catat pemasukan/pengeluaran, lihat saldo dan histori',
  usage: '.saldonow <saldo> / .in <alasan> <nominal> / .out <alasan> <nominal> / .total / .histori <tanggal>',

  async run(ctx) {
    switch (ctx.command) {
      case 'saldonow':
        await setBalance(ctx);
        return;
      case 'in':
        await addEntry(ctx, 'in');
        return;
      case 'out':
        await addEntry(ctx, 'out');
        return;
      case 'histori':
        await showHistory(ctx);
        return;
      default:
        await showTotal(ctx);
    }
  },
};
