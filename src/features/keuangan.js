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
  return `Rp${money.format(Math.round(value || 0))}`;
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

  // Dengan satuan: titik = pemisah ribuan, koma = desimal. Tanpa satuan: keduanya pemisah ribuan.
  text = multiplier > 1 ? text.replace(/\./g, '').replace(',', '.') : text.replace(/[.,]/g, '');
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

export default {
  name: 'keuangan',
  commands: ['saldonow', 'in', 'out', 'total', 'saldo'],
  description: 'Catat pemasukan/pengeluaran dan lihat saldo',
  usage: '.saldonow <saldo> / .in <alasan> <nominal> / .out <alasan> <nominal> / .total',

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
      default:
        await showTotal(ctx);
    }
  },
};
