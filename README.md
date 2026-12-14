# NobarStudio

Nonton bareng dengan satu timeline. Host mengendalikan film, penonton masuk dengan kode.

## Struktur
```
public/            file yang diterima browser
  index.html
  sw.js            cache potongan film (service worker)
  pages/           About, Privasi, Syarat, Disclaimer, DMCA, Kontak
  css/             base, auth, catalog, studio
  js/              main, api, route, auth, catalog, studio, player, subtitles, timeline, members, chat,
                   profile, viewport, dashboard (+ dash-rooms, dash-catalog, dash-stickers, dash-intros, manager, dialogs), utils
  assets/stickers/ gambar stiker
gas/kode.gs        backend Google Apps Script
lib/proxy.js       penerus request ke Apps Script (membaca .env)
api/gas.js         serverless function untuk Vercel
api/sub.js         serverless function proxy subtitle (Vercel)
server.js          server lokal / VPS tanpa dependency
.env               RAHASIA (jangan di-commit)
```

## 1. Pasang Apps Script
1. Cadangkan spreadsheet (File > Buat salinan) bila sudah berisi data.
2. Buka spreadsheet > Extensions > Apps Script, ganti seluruh isi dengan `gas/kode.gs`.
3. Jalankan `setupSheets` sekali (juga setelah memperbarui dari versi lama). Sheet `Intros` dan kolom baru
   (`subtitle_url`, `intro_queue`, `intro_start`, `locked`, `chat_cleared`) ditambahkan; data lama tidak dihapus.
   **Tanpa langkah ini intro, subtitle, dan kunci room tidak akan berfungsi.**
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

## Profil (semua pengguna)
Menu di pojok kanan atas > **Profil Saya**: ganti nama tampilan, **emoticon** (24 pilihan), dan password.

## Dashboard Host (khusus akun host)
Menu > **Dashboard Host**, dengan empat tab:
- **Room**: semua room milik Anda. Aktifkan/nonaktifkan room (room nonaktif tidak bisa dimasuki siapa pun dan
  penonton di dalamnya keluar), ubah nama, tampil/sembunyi dari daftar, **kunci room** (tolak penonton baru),
  hapus room (aktif maupun nonaktif), **Edit / Reset** (ganti film dari katalog atau link, reset pemutaran, hapus isi
  percakapan). Buka daftar anggota untuk melihat siapa yang online, **keluarkan** atau **izinkan lagi**.
- **Katalog Film**: tambah, edit, hapus, dan aktif/nonaktifkan film (judul, genre, tahun, skor IMDb, durasi,
  deskripsi, link video, subtitle, poster, backdrop, banner utama). Katalog dipakai bersama semua host.
- **Stiker**: tambah, edit, hapus, aktif/nonaktifkan stiker. Format **PNG, JPG, GIF (animasi), WEBP, SVG**.
  Isi `File gambar` dengan nama file di `public/assets/stickers/` atau link https berakhiran ekstensi tersebut.
  Peladen ini tidak menyimpan unggahan; taruh file di folder itu (lalu deploy ulang) atau pakai link gambar.
- **Intro**: lihat bagian berikut.

## Slider banner beranda
Banner utama di beranda adalah slider otomatis (geser jari / panah / titik) berisi **maksimal 5 film**.
Host memilihnya di Dashboard Host > Katalog Film > Edit > centang **Tampilkan di slider banner**.
Bila lebih dari 5 film dicentang, hanya 5 pertama yang tampil, dan dashboard menolak centang ke-6.
Jika tidak ada yang dicentang, slider menampilkan film pertama. (Perbarui `gas/kode.gs` agar batas 5 juga dijaga di server.)

## Pemuatan film di muka (anti-buffering)
- Sebelum film mulai, pemutar memuat sumber film lebih dulu dan menampilkan **progres** (persen, menit film yang sudah
  termuat, dan ukuran data yang terunduh). Film dianggap siap setelah ±60 detik termuat.
- Selama menonton, ringkasan di bawah timeline menampilkan berapa menit ke depan yang sudah termuat; garis abu-abu pada
  timeline menunjukkan bagian film yang sudah ada di buffer.
- Link **HLS (`.m3u8`)** dikenali otomatis dari ekstensinya (walau tipe video di katalog tertulis `mp4`) dan diputar dengan
  hls.js (dimuat dari jsDelivr) dengan buffer ±2,5 menit ke depan. Safari/iOS memakai HLS bawaan.
- `sw.js` (service worker) menyimpan potongan HLS di cache browser, sehingga refresh, seek, dan tonton ulang tidak
  mengunduh ulang. Hanya aktif di HTTPS atau localhost.
- Ukuran data (MB) untuk MP4 biasa hanya tampil bila server video mengizinkan CORS; menit yang termuat selalu tampil.

## Room Musik & Playlist
- **Beranda** punya dua tab: **🎬 Film** (slider, room film, katalog) dan **🎵 Musik** (room musik aktif + playlist). Tab tersimpan di URL (`?home=music`).
- **Dashboard Host › 🎵 Playlist Musik**: buat playlist (nama, deskripsi, poster), lalu **Kelola lagu**: tambah (satu per satu atau tempel banyak link sekaligus), edit judul/artis/album,
  ganti link MP3 dan **cover album dengan link gambar mana pun**, ubah urutan (▲▼), dan hapus. Link boleh YouTube atau file MP3/M4A/MP4 langsung
  (judul & cover YouTube diisi otomatis lewat oEmbed). Maksimal 40 lagu per playlist dan 30 playlist per host.
- **Buat Room Musik**: tombol "+ Buat Room" › Jenis room › Room Musik, atau dari kartu playlist. Lagu audio tampil dengan sampul album; lagu YouTube/MP4 tampil sebagai video.
- **Saat room berjalan** host bisa menambah, menghapus, mengedit, dan mengurutkan lagu di tab **🎵 Playlist** tanpa memutus lagu yang sedang diputar, memilih lagu (▶), lanjut/kembali (⏮ ⏭), dan mengulang playlist (🔁). Lagu selesai → otomatis lanjut ke berikutnya (dijalankan oleh browser host, jadi tab host harus tetap terbuka).
- **Penonton** melihat tab Playlist (hanya-baca): lagu **sebelumnya**, **sedang diputar** (dengan progres), dan **berikutnya**. Link sumber tidak dikirim ke penonton.
- Intro: selain 3 intro bawaan, host bisa membuat sampai **12 intro kustom** (Dashboard › Intro) dan membatasinya untuk room film, room musik, atau keduanya.

## Pop up & pemberitahuan
- Semua konfirmasi (`confirm`) dan salin-teks (`prompt`) memakai pop up NobarStudio (`js/modal.js`), bukan dialog bawaan browser. Gunakan `await confirmAction(...)`.
- Di atas video: **komentar chat** muncul seperti stiker, dan pop up **masuk / keluar / buffering** penonton (juga untuk buffering sendiri). Tetap terlihat saat layar penuh.
- **Persetujuan pertama kali** (`#consentDialog`, disimpan di localStorage `nobar_consent_v1`) menjelaskan bahwa NobarStudio bukan situs streaming ilegal dan sumber video berasal dari pihak ketiga.
- **Footer** + halaman `public/pages/`: Tentang, Kontak, Privasi, Syarat, Disclaimer, Hak Cipta (DMCA). **Ganti `kontak@domain-anda.com`** di `contact.html`, `privacy.html`, dan `dmca.html` dengan email Anda; tinjau isinya sebelum dipublikasikan.

## YouTube: teks (CC) bawaan
Teks bawaan YouTube kini dimatikan paksa (`cc_load_policy=0` + `unloadModule('captions')`). Tombol **CC YouTube** di bar kontrol menyalakannya bila penonton mau (preferensi per perangkat).
Subtitle `.srt/.vtt` milik host (tombol CC biasa) tidak terpengaruh.

## Intro saat film dimulai
Di tab **Intro** (Dashboard) atur tiga intro milik akun Anda:
1. **Menunggu penonton**: link file video, durasi tetap 1 menit.
2. **Rating film**: link video dan durasi bebas (1-600 detik).
3. **Dolby Atmos**: link video dan durasi bebas, terpisah dari intro 2.

Link boleh `https://...` (MP4/WebM/YouTube) atau `assets/intros/namafile.mp4` bila file ada di folder `public/`.
Video lebih panjang dari durasi dipotong; lebih pendek ditahan di frame terakhir.

Di ruang nonton, host mencentang intro yang diinginkan lalu menekan **Mulai Film** (atau Putar/Mulai 5 dtk dari
awal film). Intro diputar berurutan (menunggu > rating > Atmos) pada jam server yang sama di semua perangkat,
lalu film otomatis dimulai. Penonton yang masuk di tengah intro langsung menyusul posisinya. Host bisa menekan
**Lewati intro**. Intro yang belum diatur tidak bisa dicentang.

## Subtitle
Format `.srt` atau `.vtt` (UTF-8). Isi `subtitle_url` di katalog, saat membuat room dengan link manual, atau
lewat panel **Subtitle** di ruang nonton (host, berlaku langsung untuk semua penonton). Berlaku untuk MP4 maupun
YouTube. Hanya host yang punya kontrol subtitle (tombol CC atau tombol `C`, ukuran, geser waktu; berlaku di layar host
saja). Penonton selalu melihat subtitle standar tanpa tombol pengaturan. Jika link tidak mengizinkan CORS, file diambil lewat server (`/api/sub`, hanya untuk pengguna
login, menolak alamat internal, maks. 1,5 MB). Paling aman: simpan di `public/assets/` atau host dengan CORS.

## URL parameter
| Parameter | Fungsi |
|---|---|
| `?join=NB-ABC123` (atau `?room=`) | buka dialog gabung dengan kode terisi |
| `?movie=MOV-01` | buka detail film |
| `?q=sintel` | isi pencarian katalog |
| `?page=profile` | halaman profil |
| `?page=dashboard&tab=rooms` | dashboard host; `tab` = `rooms`, `catalog`, `stickers`, `intros` |

Bisa digabung, mis. `?page=dashboard&tab=catalog`. Tombol Back/Forward browser mengikuti parameter ini.
Akun non-host yang membuka `?page=dashboard` dikembalikan ke katalog.

## Katalog (sheet `Katalog`)
| Kolom | Isi |
|---|---|
| id | unik, mis. MOV-05 |
| title, category, description | judul, genre, deskripsi |
| imdb_score, year | angka, mis. 7.4 (pakai format angka sesuai lokal spreadsheet) dan 2010 |
| duration | mis. 12:14 |
| poster, backdrop | URL https atau path `assets/...` (backdrop opsional) |
| video_url, video_type | link video; `mp4` atau `youtube` |
| active, featured | TRUE / FALSE (featured = tampil di slider banner beranda, maksimal 3 film) |

Kolom tambahan `subtitle_url` (opsional, link .srt/.vtt). Semua kolom bisa dikelola dari Dashboard Host, tanpa
membuka spreadsheet. Skor IMDb diisi manual (data contoh diambil November 2026), tidak diperbarui otomatis.
Perubahan di sheet terlihat setelah sekitar 1 menit.

## Menambah stiker
Cara termudah: Dashboard Host > **Stiker** (lihat di atas). Cara manual lewat spreadsheet:
1. Taruh gambar (PNG/JPG/WEBP/GIF/SVG, disarankan persegi dan di bawah 300 KB) di `public/assets/stickers/`.
2. Tambah baris di sheet `Stickers`:

| sticker_id | name | file | active |
|---|---|---|---|
| STK-009 | Tepuk Tangan | tepuk.png | TRUE |

3. Deploy ulang website bila online.

Chat hanya menyimpan `sticker_id`. Jangan memakai ulang ID lama untuk gambar lain.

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
