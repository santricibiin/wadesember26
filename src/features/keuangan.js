import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const DATA_FILE = path.join(config.dataDir, 'keuangan.json');
const MAX_ENTRIES = 2000;
const WIB_OFFSET = 7 * 60 * 60 * 1000;

const money = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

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

/** Ambil (atau buat) data pengguna, sekaligus isi id transaksi yang belum punya. */
function userData(data, ctx) {
  const key = ctx.sender || ctx.senderJid;
  const user = (data[key] ??= {});
  user.balance ??= 0;
  user.entries ??= [];
  user.debts ??= [];
  user.budget ??= { daily: 0, monthly: 0 };

  if (!user.nextId) {
    user.nextId = user.entries.reduce((max, e) => Math.max(max, e.id || 0), 0) + 1;
  }
  for (const entry of user.entries) {
    if (!entry.id) entry.id = user.nextId++;
  }

  return user;
}

/* ---------------- format ---------------- */

function rupiah(value) {
  const amount = Math.round(value || 0);
  return amount < 0 ? `-Rp${money.format(-amount)}` : `Rp${money.format(amount)}`;
}

/** Ringkas: 1500 -> 1,5k, 1500000 -> 1,5jt. */
function shortRupiah(value) {
  const amount = Math.round(value || 0);
  if (amount >= 1_000_000) return `${(amount / 1_000_000).toFixed(1).replace('.', ',').replace(',0', '')}jt`;
  if (amount >= 1_000) return `${(amount / 1_000).toFixed(1).replace('.', ',').replace(',0', '')}k`;
  return String(amount);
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

/** Baca bulan: "desember 2026", "des", atau "2026-12". Kosong = bulan berjalan. */
function parseMonth(text = '') {
  const raw = text.toLowerCase().trim();
  if (!raw) return { key: wibKey().slice(0, 7) };

  const iso = raw.match(/^(\d{4})-(\d{1,2})$/);
  if (iso) {
    const month = Number(iso[2]);
    if (month < 1 || month > 12) return null;
    return { key: `${iso[1]}-${String(month).padStart(2, '0')}` };
  }

  const parts = raw.split(/[\s,]+/).filter(Boolean);
  const monthPart = parts.find((p) => MONTHS[p]);
  if (!monthPart) return null;

  const year = Number(parts.find((p) => /^\d{4}$/.test(p))) || Number(wibKey().slice(0, 4));
  return { key: `${year}-${String(MONTHS[monthPart]).padStart(2, '0')}` };
}

function formatDate(key) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${key}T00:00:00+07:00`));
}

function formatMonth(key) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'long',
    year: 'numeric',
  }).format(new Date(`${key}-01T00:00:00+07:00`));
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

/* ---------------- parsing nominal ---------------- */

/** Terima 5000, 5.000, 5rb, 50k, 1,5k, 2.5k, 1jt, Rp 5.000. */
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

/** Ambil nominal dari token terakhir yang berupa angka; token #kategori dipisah. */
function parseEntry(args = []) {
  const tokens = [...args];
  let category = '';

  const categoryIndex = tokens.findIndex((token) => /^#[\w-]+$/.test(token));
  if (categoryIndex >= 0) {
    category = tokens[categoryIndex].slice(1).toLowerCase();
    tokens.splice(categoryIndex, 1);
  }

  for (let i = tokens.length - 1; i >= 0; i--) {
    const amount = parseAmount(tokens[i]);
    if (Number.isFinite(amount) && amount > 0) {
      const note = tokens.slice(0, i).join(' ').replace(/[\s]*rp\.?$/i, '').trim();
      return { amount, note, category };
    }
  }

  return null;
}

/* ---------------- rekap ---------------- */

function summarize(entries) {
  let income = 0;
  let expense = 0;
  for (const entry of entries) {
    if (entry.type === 'in') income += entry.amount;
    else expense += entry.amount;
  }
  return { income, expense };
}

/** Total masuk/keluar pada hari ini (WIB). */
function todayTotals(entries) {
  const today = wibKey();
  return summarize(entries.filter((entry) => wibKey(entry.at) === today));
}

function monthEntries(entries, key) {
  return entries.filter((entry) => wibKey(entry.at).startsWith(key));
}

function budgetWarning(user) {
  const warnings = [];
  const { expense: todayExpense } = todayTotals(user.entries);
  const { expense: monthExpense } = summarize(monthEntries(user.entries, wibKey().slice(0, 7)));

  if (user.budget.daily > 0 && todayExpense > user.budget.daily) {
    warnings.push(`Budget harian terlampaui: ${rupiah(todayExpense)} / ${rupiah(user.budget.daily)}`);
  }
  if (user.budget.monthly > 0 && monthExpense > user.budget.monthly) {
    warnings.push(`Budget bulanan terlampaui: ${rupiah(monthExpense)} / ${rupiah(user.budget.monthly)}`);
  }

  return warnings;
}

/* ---------------- perintah: saldo & transaksi ---------------- */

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
    const example = type === 'in' ? '.in gaji 50000' : '.out makan #jajan 15000';
    await ctx.reply(`Format: ${example}`);
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  const entry = {
    id: user.nextId++,
    at: Date.now(),
    type,
    amount: parsed.amount,
    note: parsed.note,
    category: parsed.category,
  };

  user.balance += type === 'in' ? parsed.amount : -parsed.amount;
  user.entries.push(entry);
  if (user.entries.length > MAX_ENTRIES) user.entries = user.entries.slice(-MAX_ENTRIES);
  saveData(data);

  const lines = [
    `*${type === 'in' ? 'Pemasukan' : 'Pengeluaran'}* ${type === 'in' ? '+' : '-'}${rupiah(entry.amount)}`,
    entry.note ? `Alasan: ${entry.note}` : '',
    entry.category ? `Kategori: ${entry.category}` : '',
    `Saldo sekarang: ${rupiah(user.balance)}`,
  ].filter(Boolean);

  if (type === 'out') lines.push(...budgetWarning(user).map((w) => `\n⚠️ ${w}`));

  await ctx.reply(lines.join('\n'));
}

async function undo(ctx) {
  const data = loadData();
  const user = userData(data, ctx);
  const entry = user.entries.pop();

  if (!entry) {
    await ctx.reply('Belum ada transaksi untuk dibatalkan.');
    return;
  }

  user.balance += entry.type === 'in' ? -entry.amount : entry.amount;
  saveData(data);

  await ctx.reply(
    [
      '*Transaksi dibatalkan*',
      `${entry.type === 'in' ? '+' : '-'}${rupiah(entry.amount)}${entry.note ? ` — ${entry.note}` : ''}`,
      `Saldo sekarang: ${rupiah(user.balance)}`,
    ].join('\n'),
  );
}

async function deleteEntry(ctx) {
  const id = Number(ctx.args[0]);
  if (!id) {
    await ctx.reply('Format: .hapus <id>\nLihat id transaksi di .histori atau .total.');
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  const index = user.entries.findIndex((entry) => entry.id === id);

  if (index < 0) {
    await ctx.reply(`Transaksi #${id} tidak ditemukan.`);
    return;
  }

  const [entry] = user.entries.splice(index, 1);
  user.balance += entry.type === 'in' ? -entry.amount : entry.amount;
  saveData(data);

  await ctx.reply(
    [
      `*Transaksi #${id} dihapus*`,
      `${entry.type === 'in' ? '+' : '-'}${rupiah(entry.amount)}${entry.note ? ` — ${entry.note}` : ''}`,
      `Saldo sekarang: ${rupiah(user.balance)}`,
    ].join('\n'),
  );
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

  if (user.budget.daily > 0) lines.push(`Sisa budget harian: ${rupiah(user.budget.daily - expense)}`);
  if (user.budget.monthly > 0) {
    const { expense: monthExpense } = summarize(monthEntries(user.entries, wibKey().slice(0, 7)));
    lines.push(`Sisa budget bulanan: ${rupiah(user.budget.monthly - monthExpense)}`);
  }

  await ctx.reply(lines.join('\n'));
}

function entryLine(entry, withDate = false) {
  const sign = entry.type === 'in' ? '+' : '-';
  const category = entry.category ? ` [${entry.category}]` : '';
  const date = withDate ? `${formatDate(wibKey(entry.at))} ` : '';
  return `${date}${formatTime(entry.at)}  ${sign}${rupiah(entry.amount)}${category}${entry.note ? `  ${entry.note}` : ''}`;
}

async function showHistory(ctx) {
  const input = ctx.args.join(' ').trim();
  const target = input ? parseDate(input) : { key: wibKey() };

  if (!target) {
    await ctx.reply(
      'Format: .histori 18 desember 2026\nBoleh juga .histori 18 des 2026 atau .histori 2026-12-18. Tanpa tanggal = hari ini.',
    );
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  const entries = user.entries.filter((entry) => wibKey(entry.at) === target.key).sort((a, b) => a.at - b.at);
  const { income, expense } = summarize(entries);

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
      lines.push(`#${entry.id}  ${entryLine(entry)}`);
    }
    if (entries.length > 40) lines.push(`...dan ${entries.length - 40} transaksi lain`);
  }

  await ctx.reply(lines.join('\n'));
}

/* ---------------- rekap bulanan ---------------- */

async function showRecap(ctx) {
  const target = parseMonth(ctx.args.join(' '));
  if (!target) {
    await ctx.reply('Format: .rekap desember 2026 / .rekap des / .rekap 2026-12\nTanpa argumen = bulan ini.');
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  const entries = monthEntries(user.entries, target.key);
  const { income, expense } = summarize(entries);

  const biggest = entries
    .filter((entry) => entry.type === 'out')
    .sort((a, b) => b.amount - a.amount)[0];

  const days = new Set(entries.map((entry) => wibKey(entry.at))).size;

  const lines = [
    `*Rekap ${formatMonth(target.key)}* (WIB)`,
    '',
    `Pemasukan: ${rupiah(income)}`,
    `Pengeluaran: ${rupiah(expense)}`,
    `Selisih: ${rupiah(income - expense)}`,
    `Transaksi: ${entries.length}`,
  ];

  if (days) lines.push(`Rata-rata keluar/hari aktif: ${rupiah(expense / days)}`);
  if (biggest) lines.push(`Pengeluaran terbesar: ${rupiah(biggest.amount)}${biggest.note ? ` — ${biggest.note}` : ''}`);

  await ctx.reply(lines.join('\n'));
}

/* ---------------- kategori ---------------- */

async function showReport(ctx) {
  const target = parseMonth(ctx.args.join(' '));
  if (!target) {
    await ctx.reply('Format: .laporan desember 2026 / .laporan des\nTanpa argumen = bulan ini.');
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  const entries = monthEntries(user.entries, target.key).filter((entry) => entry.type === 'out');

  if (entries.length === 0) {
    await ctx.reply(`Belum ada pengeluaran pada ${formatMonth(target.key)}.`);
    return;
  }

  const totals = new Map();
  for (const entry of entries) {
    const key = entry.category || 'tanpa kategori';
    totals.set(key, (totals.get(key) || 0) + entry.amount);
  }

  const total = [...totals.values()].reduce((sum, value) => sum + value, 0);
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);

  const lines = [`*Laporan ${formatMonth(target.key)}*`, '', `Total pengeluaran: ${rupiah(total)}`, ''];

  for (const [category, amount] of sorted) {
    const percent = Math.round((amount / total) * 100);
    lines.push(`• ${category}: ${rupiah(amount)} (${percent}%)`);
  }

  await ctx.reply(lines.join('\n'));
}

/* ---------------- budget ---------------- */

async function manageBudget(ctx) {
  const data = loadData();
  const user = userData(data, ctx);
  const first = (ctx.args[0] || '').toLowerCase();

  if (!first) {
    const { expense: todayExpense } = todayTotals(user.entries);
    const { expense: monthExpense } = summarize(monthEntries(user.entries, wibKey().slice(0, 7)));

    const lines = ['*Budget*', ''];
    if (user.budget.daily > 0) {
      lines.push(`Harian: ${rupiah(user.budget.daily)} | terpakai ${rupiah(todayExpense)} | sisa ${rupiah(user.budget.daily - todayExpense)}`);
    } else {
      lines.push('Harian: belum diset');
    }
    if (user.budget.monthly > 0) {
      lines.push(`Bulanan: ${rupiah(user.budget.monthly)} | terpakai ${rupiah(monthExpense)} | sisa ${rupiah(user.budget.monthly - monthExpense)}`);
    } else {
      lines.push('Bulanan: belum diset');
    }
    lines.push('', 'Atur: .budget harian 50k / .budget bulanan 2jt / .budget off');
    await ctx.reply(lines.join('\n'));
    return;
  }

  if (first === 'off' || first === 'reset') {
    user.budget = { daily: 0, monthly: 0 };
    saveData(data);
    await ctx.reply('Budget dihapus.');
    return;
  }

  const isDaily = first === 'harian' || first === 'daily' || first === 'hari';
  const isMonthly = first === 'bulanan' || first === 'monthly' || first === 'bulan';

  if (!isDaily && !isMonthly) {
    await ctx.reply('Format: .budget harian 50k / .budget bulanan 2jt / .budget off');
    return;
  }

  const amount = parseAmount(ctx.args[1] ?? '');
  if (!Number.isFinite(amount) || amount <= 0) {
    await ctx.reply('Nominalnya belum valid. Contoh: .budget harian 50k');
    return;
  }

  if (isDaily) user.budget.daily = amount;
  else user.budget.monthly = amount;
  saveData(data);

  await ctx.reply(`Budget ${isDaily ? 'harian' : 'bulanan'} diset: ${rupiah(amount)}`);
}

/* ---------------- utang & piutang ---------------- */

function debtLine(debt) {
  return `#${debt.id}  ${debt.name} — ${rupiah(debt.amount)} (${formatDate(wibKey(debt.at))})`;
}

async function manageDebt(ctx, type) {
  const parsed = parseEntry(ctx.args);

  // Tanpa nominal: tampilkan daftar.
  if (!parsed) {
    const data = loadData();
    const user = userData(data, ctx);
    const list = user.debts.filter((debt) => debt.type === type && !debt.paid);

    const title = type === 'utang' ? 'Utang (saya berhutang)' : 'Piutang (orang berhutang ke saya)';
    if (list.length === 0) {
      await ctx.reply(`*${title}*\n\nBelum ada catatan.`);
      return;
    }

    const total = list.reduce((sum, debt) => sum + debt.amount, 0);
    const lines = [`*${title}*`, '', ...list.map(debtLine), '', `Total: ${rupiah(total)}`, 'Tandai lunas: .lunas <id>'];
    await ctx.reply(lines.join('\n'));
    return;
  }

  if (!parsed.note) {
    await ctx.reply(`Sertakan nama. Contoh: .${type} budi 50k`);
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  user.nextDebtId ??= user.debts.reduce((max, debt) => Math.max(max, debt.id || 0), 0) + 1;

  const debt = {
    id: user.nextDebtId++,
    at: Date.now(),
    type,
    name: parsed.note,
    amount: parsed.amount,
    paid: false,
  };

  user.debts.push(debt);
  saveData(data);

  await ctx.reply(`Dicatat: #${debt.id} ${debt.name} — ${rupiah(debt.amount)} (${type})`);
}

async function settleDebt(ctx) {
  const id = Number(ctx.args[0]);
  if (!id) {
    await ctx.reply('Format: .lunas <id>\nLihat id di .utang atau .piutang.');
    return;
  }

  const data = loadData();
  const user = userData(data, ctx);
  const debt = user.debts.find((item) => item.id === id && !item.paid);

  if (!debt) {
    await ctx.reply(`Catatan #${id} tidak ditemukan atau sudah lunas.`);
    return;
  }

  debt.paid = true;
  debt.paidAt = Date.now();
  saveData(data);

  await ctx.reply(`Lunas: #${debt.id} ${debt.name} — ${rupiah(debt.amount)}`);
}

/* ---------------- export CSV ---------------- */

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

async function exportCsv(ctx) {
  const data = loadData();
  const user = userData(data, ctx);

  if (user.entries.length === 0) {
    await ctx.reply('Belum ada transaksi untuk diekspor.');
    return;
  }

  const rows = ['id,tanggal,jam,jenis,kategori,alasan,nominal'];
  for (const entry of [...user.entries].sort((a, b) => a.at - b.at)) {
    rows.push(
      [
        entry.id,
        wibKey(entry.at),
        formatTime(entry.at),
        entry.type === 'in' ? 'masuk' : 'keluar',
        entry.category || '',
        entry.note || '',
        entry.amount,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  const fileName = `keuangan-${wibKey()}.csv`;
  await ctx.sock.sendMessage(
    ctx.remoteJid,
    {
      document: Buffer.from(rows.join('\n'), 'utf8'),
      fileName,
      mimetype: 'text/csv',
      caption: `Export ${user.entries.length} transaksi. Saldo saat ini: ${rupiah(user.balance)}`,
    },
    { quoted: ctx.msg },
  );
}

/* ---------------- grafik ---------------- */

async function showChart(ctx) {
  const days = Math.min(Math.max(Number(ctx.args[0]) || 7, 1), 30);
  const data = loadData();
  const user = userData(data, ctx);

  const today = new Date(Date.now() + WIB_OFFSET);
  const buckets = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - i);
    const key = date.toISOString().slice(0, 10);
    buckets.push({ key, amount: 0 });
  }

  const index = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  for (const entry of user.entries) {
    if (entry.type !== 'out') continue;
    const bucket = index.get(wibKey(entry.at));
    if (bucket) bucket.amount += entry.amount;
  }

  const max = Math.max(...buckets.map((bucket) => bucket.amount), 0);
  const lines = [`*Grafik pengeluaran ${days} hari* (WIB)`, ''];

  for (const bucket of buckets) {
    const width = max === 0 ? 0 : Math.round((bucket.amount / max) * 10);
    const label = `${bucket.key.slice(8, 10)}/${bucket.key.slice(5, 7)}`;
    lines.push(`${label}  ${'█'.repeat(width) || '-'} ${bucket.amount ? shortRupiah(bucket.amount) : ''}`.trimEnd());
  }

  const total = buckets.reduce((sum, bucket) => sum + bucket.amount, 0);
  lines.push('', `Total: ${rupiah(total)}`);
  await ctx.reply(lines.join('\n'));
}

/* ---------------- fitur ---------------- */

export default {
  name: 'keuangan',
  commands: [
    'saldonow',
    'in',
    'out',
    'total',
    'saldo',
    'histori',
    'rekap',
    'laporan',
    'budget',
    'utang',
    'piutang',
    'lunas',
    'undo',
    'hapus',
    'export',
    'grafik',
  ],
  description: 'Catatan keuangan: saldo, transaksi, rekap, budget, utang, export',
  usage:
    '.saldonow / .in / .out / .total / .histori / .rekap / .laporan / .budget / .utang / .piutang / .lunas / .undo / .hapus / .export / .grafik',

  async run(ctx) {
    switch (ctx.command) {
      case 'saldonow':
        return setBalance(ctx);
      case 'in':
        return addEntry(ctx, 'in');
      case 'out':
        return addEntry(ctx, 'out');
      case 'undo':
        return undo(ctx);
      case 'hapus':
        return deleteEntry(ctx);
      case 'histori':
        return showHistory(ctx);
      case 'rekap':
        return showRecap(ctx);
      case 'laporan':
        return showReport(ctx);
      case 'budget':
        return manageBudget(ctx);
      case 'utang':
        return manageDebt(ctx, 'utang');
      case 'piutang':
        return manageDebt(ctx, 'piutang');
      case 'lunas':
        return settleDebt(ctx);
      case 'export':
        return exportCsv(ctx);
      case 'grafik':
        return showChart(ctx);
      default:
        return showTotal(ctx);
    }
  },
};
