# NobarStudio

Nonton bareng dengan satu timeline. Host mengendalikan film, penonton masuk dengan kode.

## Struktur
```
public/            file yang diterima browser
  index.html
  css/             base, auth, catalog, studio
  js/              main, api, auth, catalog, studio, player, timeline, members, chat, utils
  assets/stickers/ gambar stiker
gas/kode.gs        backend Google Apps Script
lib/proxy.js       penerus request ke Apps Script (membaca .env)
api/gas.js         serverless function untuk Vercel
server.js          server lokal / VPS tanpa dependency
.env               RAHASIA (jangan di-commit)
```

## 1. Pasang Apps Script
1. Cadangkan spreadsheet (File > Buat salinan) bila sudah berisi data.
2. Buka spreadsheet > Extensions > Apps Script, ganti seluruh isi dengan `gas/kode.gs`.
3. Jalankan `setupSheets` sekali. Sheet dan kolom baru ditambahkan; data lama tidak dihapus.
4. Hanya untuk spreadsheet lama: jalankan `repairOldSampleCatalog` untuk mengganti link contoh
   `gtv-videos-bucket` yang sudah mati. Baris film buatan Anda tidak diubah.
5. Project Settings > Script Properties:
   - `PROXY_SECRET`: salin persis dari file `.env`
   - `HOST_INVITE_CODE`: buat kode rahasia Anda sendiri
6. Deploy > Manage deployments > Edit > Version: **New version** > Deploy (URL tetap sama).
   Untuk pemasangan baru: Deploy > New deployment > Web app, Execute as **Me**, access **Anyone**.

Room yang dibuat di versi lama tidak muncul lagi; buat room baru.

## 2. Jalankan website
Butuh Node.js 18 atau lebih baru. Tidak perlu `npm install`.
```
cp .env.example .env     # lewati bila .env sudah ada
node server.js           # buka http://localhost:3000
```

### Online dengan Vercel
Push ke GitHub (`.env` otomatis diabaikan), import di Vercel dengan preset "Other", lalu isi
Environment Variables `GAS_WEBAPP_URL` dan `PROXY_SECRET`, kemudian deploy.

Hosting statis murni (GitHub Pages, atau membuka index.html langsung) **tidak bisa dipakai**,
karena `.env` hanya bisa dirahasiakan kalau ada server.

## Akun Host
- Saat daftar, buka "Saya punya kode undangan Host" dan isi `HOST_INVITE_CODE`, atau
- ubah kolom `role` di sheet `Users` menjadi `host`, lalu login ulang.

## Profil
- Semua user bisa membuka menu **Profil** (klik nama/avatar di navbar) untuk mengganti nama tampilan dan emoticon avatar.

## Dashboard Host
Host punya tombol **Dashboard Host** untuk:
- **Room aktif**: lihat room milik host, aktif/nonaktifkan listing room, lihat anggota yang bergabung, dan keluarkan anggota.
- **Katalog film**: tambah/edit/hapus film (termasuk link subtitle `.vtt`).
- **Stiker**: tambah/edit/hapus stiker.

## Katalog (sheet `Katalog`)
| Kolom | Isi |
|---|---|
| id | unik, mis. MOV-05 |
| title, category, description | judul, genre, deskripsi |
| imdb_score, year | angka, mis. 7.4 dan 2010 |
| duration | mis. 12:14 |
| poster, backdrop | URL https atau path `assets/...` (backdrop opsional) |
| video_url, video_type | link video; `mp4` atau `youtube` |
| subtitle_url | URL subtitle `.vtt` (opsional, untuk video mp4) |
| active, featured | TRUE / FALSE (featured = tampil di banner) |

Host juga bisa mengelola katalog langsung dari Dashboard Host.

## Menambah stiker
Stiker bisa berupa file **PNG/JPG/GIF/WEBP/SVG**.
1. Taruh gambar di `public/assets/stickers/`, atau gunakan URL https.
2. Tambah lewat **Dashboard Host > Stiker**, atau manual di sheet `Stickers`:

| sticker_id | name | file | active |
|---|---|---|---|
| STK-009 | Tepuk Tangan | tepuk.png | TRUE |

Chat hanya menyimpan `sticker_id`. Jangan memakai ulang ID lama untuk gambar lain.

## Intro saat host memulai film
Saat membuat room, host bisa mencentang intro (URL + durasi):
1. **Menunggu penonton** (default 60 detik)
2. **Rating film** (URL & durasi custom)
3. **Dolby Atmos** (URL & durasi custom)

Intro diputar berurutan sebelum film saat host memulai tayangan dari awal.

## Cara kerja sinkronisasi
- Server menyimpan posisi, status putar, dan waktu perubahan terakhir. Tiap perangkat menghitung
  posisi seharusnya dari jam server.
- Polling tiap 2,5 detik. Selisih kecil dikejar dengan mengubah kecepatan putar (video file),
  selisih lebih dari 1,5 detik membuat pemutar melompat.
- Perintah host sampai ke penonton setelah jeda polling ditambah waktu respons Apps Script.
  Gunakan "Mulai 5 dtk" supaya semua mulai bersamaan.

## Batasan
- Apps Script membatasi eksekusi bersamaan (sekitar 30 per akun), jadi cocok untuk kelompok kecil.
  Uji dulu dengan jumlah penonton sebenarnya. Untuk ratusan penonton, ganti ke server WebSocket.
- Penonton tidak punya tombol kontrol dan server menolak perintah dari mereka. Namun orang yang
  paham DevTools tetap bisa mengubah pemutar di perangkatnya sendiri (tidak memengaruhi orang lain),
  dan penonton yang sudah masuk room bisa melihat link videonya.
- YouTube: iklan bisa membuat penonton tertinggal sementara, dan sebagian video melarang diputar
  di situs lain.
- Format MOV/MKV tidak didukung semua browser. Paling aman MP4 (H.264 + AAC).
- Putar hanya konten yang Anda punya hak untuk menayangkannya.

## Shortcut
F layar penuh, M bisukan. Khusus host: Spasi/K putar-jeda, panah kiri/kanan ±10 detik.
