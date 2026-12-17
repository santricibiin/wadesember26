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
│   │   └── ytdlp.js      # Wrapper yt-dlp (Facebook & YouTube)
│   ├── downloaders/      # Modul per platform
│   │   ├── index.js      # Deteksi platform dari link
│   │   ├── common.js     # Kirim video/audio/gambar
│   │   ├── tiktok.js
│   │   ├── facebook.js
│   │   ├── youtube.js
│   │   └── pinterest.js
│   └── features/
│       ├── index.js      # Auto-loader semua fitur
│       ├── ping.js       # Fitur .ping -> "pong"
│       └── dl.js         # Perintah .dl / link otomatis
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
.ping
```

Balasan: `pong 🏓` beserta latensi.

Prefix default: `.` `!` `/` (atur lewat `PREFIX` di `.env`).

### Downloader: TikTok, Facebook, YouTube, Pinterest

Satu perintah untuk semua: `.dl <link>`. Bot kirim *"Sedang diproses..."* lalu medianya.

```
.dl https://vt.tiktok.com/xxxx/        -> video + mp3
.dl https://fb.watch/xxxx/             -> video mp4
.dl https://youtu.be/xxxx              -> video mp4 (maks YT_MAX_HEIGHT)
.mp3 https://youtu.be/xxxx             -> mp3 128k
.dl mp3 https://youtu.be/xxxx          -> sama, mp3
.dl https://www.pinterest.com/pin/123/ -> foto/video pin
```

Alias perintah: `.tiktok .tt .facebook .fb .youtube .yt .ytmp3 .mp3 .pinterest .pin`.

**Link tanpa perintah juga otomatis diproses**, termasuk yang diselipkan di tengah kalimat:

```
https://www.tiktok.com/@user/video/123 nih videonya
```

Matikan deteksi otomatis dengan `AUTO_DL=off` di `.env` (perintah `.dl` tetap jalan).

Catatan teknis:

- TikTok memakai TikWM API (video HD + audio mp3, mendukung slide foto).
- Pinterest membaca link pin (termasuk `pin.it`). Kalau halaman pin tidak memuat video (Pinterest menyembunyikannya dari pengunjung tanpa login), bot memakai Pinterest resource API untuk mengambil daftar video, lalu stream HLS-nya dikonversi ke MP4 dengan `ffmpeg`. Kalau pin-nya memang gambar, bot kirim gambar dan memberi catatan bahwa itu bukan video.
- Facebook & YouTube memakai `yt-dlp` yang ada di `bin/yt-dlp`; perbarui dengan `npm run setup:ytdlp`. Butuh `ffmpeg` untuk menggabung video+audio dan konversi mp3.
- Video di atas 64 MB dikirim sebagai dokumen agar tidak gagal.
- YouTube dari server ini kadang diblokir Google ("Sign in to confirm you're not a bot"). Kalau itu muncul, isi `YT_COOKIES=cookies.txt` (export cookies dari browser) atau `YT_PROXY=http://user:pass@host:port` di `.env`, lalu restart bot. Pengaturan lain: `YT_MAX_HEIGHT=720`.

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

Fitur juga bisa bereaksi pada pesan biasa (tanpa prefix) dengan menambahkan `onMessage(ctx)`. Kembalikan `true` jika pesan sudah ditangani, contohnya seperti `src/features/tiktok.js`.
