# WA Bot (Baileys)

Bot WhatsApp sederhana berbasis [Baileys](https://github.com/WhiskeySockets/Baileys) dengan login memakai **pairing code** (nomor WhatsApp, tanpa scan QR). Setiap fitur punya file sendiri di `src/features/`.

## Struktur

```
.
├── index.js              # Entry point: menjalankan koneksi
├── .env.example          # Contoh konfigurasi
├── src/
│   ├── config.js         # Baca .env + konfigurasi global
│   ├── logger.js         # Logger (pino)
│   ├── connection.js     # Socket Baileys, pairing code, auto-reconnect
│   ├── handler.js        # Router pesan -> fitur
│   ├── utils/
│   │   └── message.js    # Helper ambil teks & JID
│   ├── lib/
│   │   ├── ytdlp.js      # Wrapper yt-dlp (Facebook & YouTube)
│   │   ├── ffmpeg.js     # Cari & jalankan ffmpeg
│   │   ├── hls.js        # Stream HLS (m3u8) -> mp4
│   │   └── pdf.js        # Gambar JPEG -> PDF (tanpa dependency)
│   ├── downloaders/      # Modul per platform
│   │   ├── index.js      # Deteksi platform dari link
│   │   ├── common.js     # Kirim video/audio/gambar/dokumen
│   │   ├── tiktok.js
│   │   ├── threads.js
│   │   ├── facebook.js
│   │   ├── youtube.js
│   │   ├── pinterest.js
│   │   ├── spotify.js
│   │   ├── capcut.js
│   │   ├── mediafire.js
│   │   └── gdrive.js
│   └── features/
│       ├── index.js      # Auto-loader semua fitur
│       ├── ping.js       # Fitur .ping -> "pong"
│       ├── menu.js       # Fitur .menu -> daftar perintah
│       ├── keuangan.js   # Fitur .in/.out/.saldonow/.total/.histori
│       ├── dl.js         # Perintah .dl / link otomatis
│       ├── maker.js      # .imgpdf dan .tts
│       └── lirik.js      # .lirik dan .lirik chord
├── bin/yt-dlp            # Binary yt-dlp (ambil ulang: npm run setup:ytdlp)
├── tmp/                  # File sementara unduhan (dibuat otomatis)
└── sessions/             # Sesi login (dibuat otomatis, jangan di-commit)
```

## Instalasi

```bash
npm install
cp .env.example .env
# edit .env, isi BOT_PHONE dengan nomor WhatsApp bot
npm start
```

## Login (pairing code)

1. Jalankan `npm start` (atau `npm run dev`).
2. Di terminal akan muncul kode 8 digit, misalnya `ABCD-EFGH`.
3. Buka WhatsApp di HP nomor tersebut:
   **Perangkat Tertaut → Tautkan perangkat → Tautkan dengan nomor telepon**.
4. Masukkan kode tadi. Sesi tersimpan di folder `sessions/`, jadi login berikutnya otomatis.

Jika ingin logout total: hapus folder `sessions/`, lalu jalankan ulang.

## Mode pengembangan (hot reload)

```bash
npm run dev
```

Memakai `node --watch` dan memantau `index.js` serta seluruh isi `src/`. Setiap kali menyimpan file — termasuk **membuat file fitur baru** atau menghapusnya — proses otomatis restart dan fitur dimuat ulang. Karena sesi login tersimpan di `sessions/`, restart tidak perlu pairing code lagi, hanya menyambung ulang (± 2 detik).

## Pemakaian

Kirim pesan ke nomor bot (atau di grup tempat bot berada):

```
.menu
```

Menampilkan semua perintah yang tersedia. Daftarnya dibuat otomatis dari fitur yang dimuat.

```
.ping
```

Balasan: `pong 🏓` beserta latensi.

Prefix default: `.` `!` `/` (atur lewat `PREFIX` di `.env`).

### Downloader: TikTok, Threads, Facebook, YouTube, Pinterest, Spotify, CapCut, MediaFire, Google Drive

Satu perintah untuk semua: `.dl <link>`. Bot kirim *"Sedang diproses..."* lalu medianya.

```
.dl https://vt.tiktok.com/xxxx/        -> video + mp3
.dl https://www.threads.net/@user/post/xxx -> video/foto Threads
.dl https://fb.watch/xxxx/             -> video mp4
.dl https://youtu.be/xxxx              -> video mp4 (maks YT_MAX_HEIGHT)
.mp3 https://youtu.be/xxxx             -> mp3 128k
.dl mp3 https://youtu.be/xxxx          -> sama, mp3
.dl https://www.pinterest.com/pin/123/ -> foto/video pin
.dl https://open.spotify.com/track/xxx -> cover + mp3
.dl https://www.capcut.com/template-detail/xxx -> video template
.dl https://www.mediafire.com/file/xxx -> file (dokumen)
.dl https://drive.google.com/file/d/xxx/view -> file (dokumen)
```

Alias perintah: `.tiktok .tt .facebook .fb .youtube .yt .ytmp3 .mp3 .pinterest .pin`.

**Link tanpa perintah juga otomatis diproses**, termasuk yang diselipkan di tengah kalimat:

```
https://www.tiktok.com/@user/video/123 nih videonya
```

Matikan deteksi otomatis dengan `AUTO_DL=off` di `.env` (perintah `.dl` tetap jalan).

Catatan teknis:

- TikTok memakai TikWM API (video HD + audio mp3, mendukung slide foto).
- Threads membaca data postingan dari halaman publik (video, carousel foto).
- Pinterest membaca link pin (termasuk `pin.it`). Kalau halaman pin tidak memuat video (Pinterest menyembunyikannya dari pengunjung tanpa login), bot memakai Pinterest resource API untuk mengambil daftar video, lalu stream HLS-nya dikonversi ke MP4 dengan `ffmpeg`. Kalau pin-nya memang gambar, bot kirim gambar dan memberi catatan bahwa itu bukan video.
- Spotify mengambil info lagu lewat API/embed publik, lalu audionya dicari di SoundCloud memakai `yt-dlp`. Kalau tidak ketemu, dipakai preview resmi 30 detik.
- CapCut membaca meta video dari halaman template (`capcut.com/template-detail/...`).
- MediaFire membaca tombol unduh di halaman file, lalu file dikirim sebagai dokumen.
- Google Drive memakai endpoint `drive.usercontent.google.com`; file harus dibagikan sebagai **Anyone with the link**.
- Facebook & YouTube memakai `yt-dlp` yang ada di `bin/yt-dlp`; perbarui dengan `npm run setup:ytdlp`. Butuh `ffmpeg` untuk menggabung video+audio dan konversi mp3.
- Video di atas 64 MB dikirim sebagai dokumen agar tidak gagal.
- YouTube dari server ini kadang diblokir Google ("Sign in to confirm you're not a bot"). Kalau itu muncul, isi `YT_COOKIES=cookies.txt` (export cookies dari browser) atau `YT_PROXY=http://user:pass@host:port` di `.env`, lalu restart bot. Pengaturan lain: `YT_MAX_HEIGHT=720`.

### Gambar ke PDF: `.imgpdf`

Kirim foto dengan caption `.imgpdf`, atau reply sebuah foto lalu kirim `.imgpdf`. Bot mengubahnya menjadi PDF A4 satu halaman.

```
.imgpdf          (caption pada foto / reply foto)
```

Alias: `.topdf`. Format jpg, png, webp, dan stiker didukung (dikonversi lewat `ffmpeg`).

### Teks ke suara: `.tts`

```
.tts Halo apa kabar?
.tts en Hello world
.tts ja こんにちは
```

Argumen pertama berupa kode bahasa 2 huruf (opsional, default `id`). Bisa juga membalas pesan teks dengan `.tts`. Hasilnya voice note (ogg/opus); kalau konversi gagal dikirim sebagai mp3.

### Lirik & chord: `.lirik`

```
.lirik melukis senja
.lirik never gonna give you up
.lirik chord melukis senja
```

- `.lirik <judul>`: cari lagu lewat iTunes, ambil lirik dari LRCLIB (fallback lyrics.ovh).
- `.lirik chord <judul>` (atau `.chord`): ambil chord gitar + lirik dari Chordzilla.

### Catatan keuangan

```
.saldonow 50000              -> set saldo saat ini
.in gaji 500000              -> saldo +500.000, alasan "gaji"
.out makan siang 15000       -> saldo -15.000, alasan "makan siang"
.out kopi #jajan 15k         -> sekaligus kategori "jajan"
.total                       -> saldo + pemasukan/pengeluaran hari ini (WIB)
.histori 18 desember 2026    -> rincian tanggal itu (juga .histori 18 des / .histori 2026-12-18)
.histori                     -> hari ini
.rekap desember 2026         -> total masuk/keluar sebulan + pengeluaran terbesar
.laporan                     -> pengeluaran bulan ini per kategori
.budget harian 50k           -> set budget harian (ada peringatan saat .out melewati batas)
.budget bulanan 2jt          -> set budget bulanan
.budget                      -> lihat sisa budget
.budget off                  -> hapus budget
.undo                        -> batalkan transaksi terakhir
.hapus 12                    -> hapus transaksi #12 (id tampil di .histori)
.utang budi 50k              -> catat saya berhutang ke budi
.piutang siti 25k            -> catat siti berhutang ke saya
.utang / .piutang            -> daftar yang belum lunas
.lunas 1                     -> tandai catatan #1 lunas
.export                      -> kirim CSV semua transaksi
.grafik 7                    -> grafik pengeluaran 7 hari terakhir (maks 30)
```

Nominal bisa ditulis `5000`, `5.000`, `5rb`, `1k`, `1,5k` (= 1500), `2,5jt`, atau `Rp 5.000`. Nominal diambil dari angka terakhir, sisanya jadi alasan. Kategori opsional ditulis `#nama`. Data disimpan per nomor pengirim di `data/keuangan.json`.

### Khusus admin

Semua fitur hanya bisa dipakai nomor admin. Default: `6281546567173`.

```
ADMIN_NUMBERS=6281546567173     # pisahkan dengan koma kalau lebih dari satu
ADMIN_LIDS=                     # opsional, isi ID @lid bila pesan tidak membawa nomor asli
```

Pesan dari nomor lain diabaikan; kalau mengirim perintah, bot membalas "Bot ini khusus admin."

## Menambah fitur baru

Buat file baru di `src/features/`, misalnya `halo.js`:

```js
export default {
  name: 'halo',
  commands: ['halo', 'hi'],
  description: 'Sapaan sederhana',

  async run(ctx) {
    // ctx: { sock, msg, text, command, args, prefix, sender, senderJid, remoteJid, isGroup, reply }
    await ctx.reply(`Halo, ${ctx.sender}! Ketik ${ctx.prefix}ping untuk tes.`);
  },
};
```

Tidak perlu registrasi manual — file otomatis dimuat saat startup, dan perintah yang bentrok akan dilewati dengan peringatan di log.

Fitur juga bisa bereaksi pada pesan biasa (tanpa prefix) dengan menambahkan `onMessage(ctx)`. Kembalikan `true` jika pesan sudah ditangani, contohnya seperti `src/features/dl.js`.
