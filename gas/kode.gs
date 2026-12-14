/**
 * NobarStudio — Backend Google Apps Script
 *
 * Urutan pemasangan:
 *   1. Jalankan setupSheets() sekali (aman diulang; hanya menambah yang belum ada).
 *   2. Project Settings > Script Properties:
 *        PROXY_SECRET      = string acak panjang (harus sama dengan di file .env)
 *        HOST_INVITE_CODE  = kode rahasia untuk mendaftar sebagai HOST (opsional)
 *   3. Deploy > Web app (Execute as: Me, Who has access: Anyone).
 *
 * Setelah memperbarui kode ini di spreadsheet lama, jalankan setupSheets() sekali lagi agar kolom
 * dan sheet baru (Playlists, kolom kind/playlist/track_index/cover di Studios, label/scope di Intros, dll.)
 * ditambahkan, lalu Deploy > Manage deployments > Edit > New version.
 *
 * Menjadikan akun lama sebagai HOST: ubah kolom `role` di sheet Users menjadi `host`,
 * lalu minta user tersebut login ulang.
 */

const SHEET_NAMES = {
  USERS: 'Users',
  CATALOG: 'Katalog',
  STUDIOS: 'Studios',
  CHATS: 'Chats',
  MEMBERS: 'Members',
  STICKERS: 'Stickers',
  INTROS: 'Intros',
  PLAYLISTS: 'Playlists'
};

const SCHEMAS = {
  Users: ['user_id', 'username', 'display_name', 'password_hash', 'salt', 'avatar', 'color',
    'token', 'token_expires', 'created_at', 'role'],
  Katalog: ['id', 'title', 'category', 'poster', 'video_url', 'video_type', 'duration', 'active',
    'description', 'imdb_score', 'year', 'backdrop', 'featured', 'subtitle_url'],
  Studios: ['room_code', 'room_name', 'host_id', 'host_name', 'movie_title', 'video_url',
    'video_type', 'is_playing', 'current_time', 'updated_at', 'control_mode', 'is_public',
    'room_id', 'poster', 'rev', 'status', 'created_at', 'subtitle_url', 'intro_queue', 'intro_start',
    'locked', 'chat_cleared', 'kind', 'playlist', 'track_index', 'cover'],
  Chats: ['timestamp', 'room_code', 'user_id', 'sender', 'avatar', 'type', 'message'],
  Members: ['room_code', 'user_id', 'name', 'avatar', 'color', 'is_host', 'peer_id', 'last_seen', 'kicked'],
  Stickers: ['sticker_id', 'name', 'file', 'active'],
  Intros: ['intro_id', 'host_id', 'type', 'url', 'duration', 'enabled', 'updated_at', 'label', 'scope'],
  Playlists: ['playlist_id', 'host_id', 'host_name', 'name', 'description', 'poster', 'tracks', 'active',
    'created_at', 'updated_at']
};

const LIMITS = {
  SESSION_MS: 7 * 24 * 60 * 60 * 1000,
  ONLINE_MS: 20000,
  CHAT_KEEP: 40,
  CHAT_MAX_CHARS: 300,
  CHAT_MAX_ROWS: 800,
  COUNTDOWN_MAX_S: 10,
  HERO_MAX: 5,           // slider banner beranda
  TRACKS_MAX: 40,        // lagu per playlist
  PLAYLISTS_MAX: 30,     // playlist per host
  CELL_MAX: 45000,       // batas aman 1 sel Sheets (50.000 karakter)
  INTRO_CUSTOM_MAX: 12
};

const REACTIONS = ['🍿', '😂', '😱', '😭', '❤️', '🔥', '👏'];
const REQUESTS = {
  pause: 'minta dijeda sebentar',
  rewind: 'minta diulang sedikit',
  volume: 'bilang suara filmnya bermasalah',
  ready: 'sudah siap menonton'
};
// Daftar emoticon yang boleh dipakai di profil (harus sama dengan AVATARS di public/js/utils.js)
const AVATARS = ['🍿', '🎬', '🦊', '🐼', '🚀', '🎧', '😎', '🤖', '👻', '🐱', '🐶', '🦁',
  '🐯', '🐸', '🦄', '🐙', '🦉', '🐧', '🌟', '🔥', '🍕', '🎮', '🎸', '👽'];

const INTRO_TYPES = {
  wait: { label: 'Menunggu penonton' },
  rating: { label: 'Rating film' },
  atmos: { label: 'Dolby Atmos' }
};
const INTRO_ORDER = ['wait', 'rating', 'atmos'];
const STICKER_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;

// =========================================================================
// 1. SETUP & MIGRASI SHEET (jalankan manual dari editor)
// =========================================================================
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  Object.keys(SCHEMAS).forEach(name => {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);

    const lastCol = sheet.getLastColumn();
    const headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    const missing = SCHEMAS[name].filter(h => headers.indexOf(h) === -1);
    if (missing.length) {
      sheet.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
    }
    sheet.getRange(1, 1, 1, headers.length + missing.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  });

  seedCatalog_();
  seedStickers_();
  CacheService.getScriptCache().removeAll(['catalog', 'stickers']);
}

function sampleCatalog_() {
  return [
    {
      id: 'MOV-01', title: 'Sintel (Trailer)', category: 'Fantasi',
      video_url: 'https://media.w3.org/2010/05/sintel/trailer.mp4', video_type: 'mp4',
      duration: '00:52', year: 2010, imdb_score: 7.4, featured: true,
      description: 'Seorang gadis pengembara mencari naga kecil sahabatnya yang direnggut darinya. Cuplikan film pendek buka-sumber dari Blender Foundation.',
      poster: 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8f/Sintel_poster.jpg/640px-Sintel_poster.jpg'
    },
    {
      id: 'MOV-02', title: 'Tears of Steel', category: 'Sci-Fi',
      video_url: 'https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov', video_type: 'mp4',
      duration: '12:14', year: 2012, imdb_score: 5.5, featured: false,
      description: 'Di Amsterdam masa depan, sekelompok pejuang dan ilmuwan mencoba memperbaiki kesalahan masa lalu demi menyelamatkan dunia dari pasukan robot.',
      poster: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/70/Tears_of_Steel_poster.jpg/640px-Tears_of_Steel_poster.jpg'
    },
    {
      id: 'MOV-03', title: 'Big Buck Bunny', category: 'Animasi',
      video_url: 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4', video_type: 'mp4',
      duration: '09:56', year: 2008, imdb_score: 6.4, featured: false,
      description: 'Kelinci raksasa yang baik hati akhirnya kehilangan kesabaran setelah diganggu tiga hewan pengerat jahil, lalu menyusun pembalasan yang kocak.',
      poster: 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c5/Big_buck_bunny_poster_big.jpg/640px-Big_buck_bunny_poster_big.jpg'
    },
    {
      id: 'MOV-04', title: 'Elephants Dream', category: 'Animasi',
      video_url: 'https://download.blender.org/ED/elephantsdream-720-h264-st-aac.mov', video_type: 'mp4',
      duration: '10:53', year: 2006, imdb_score: 5.6, featured: false,
      description: 'Dua tokoh menjelajahi dunia mesin raksasa yang ganjil, dan masing-masing melihat kenyataan dengan cara yang sangat berbeda.',
      poster: ''
    }
  ];
}

function seedCatalog_() {
  const t = table_(SHEET_NAMES.CATALOG);
  if (t.rows.length === 0) {
    sampleCatalog_().forEach(m => t.append(Object.assign({ active: true, backdrop: '' }, m)));
  }
}

/**
 * Opsional, untuk spreadsheet versi lama: link contoh gtv-videos-bucket sudah tidak
 * bisa diputar. Fungsi ini hanya memperbarui baris MOV-01..03 yang masih memakai link itu.
 */
function repairOldSampleCatalog() {
  const t = table_(SHEET_NAMES.CATALOG);
  sampleCatalog_().forEach(sample => {
    const row = t.rows.filter(r => r.id === sample.id)[0];
    if (row && String(row.video_url).indexOf('gtv-videos-bucket') !== -1) {
      t.update(row, sample);
    }
  });
  CacheService.getScriptCache().remove('catalog');
}

function seedStickers_() {
  const t = table_(SHEET_NAMES.STICKERS);
  if (t.rows.length) return;
  [
    ['STK-001', 'Popcorn', 'popcorn.svg'],
    ['STK-002', 'Ngakak', 'ngakak.svg'],
    ['STK-003', 'Kaget', 'kaget.svg'],
    ['STK-004', 'Sedih', 'sedih.svg'],
    ['STK-005', 'Cinta', 'cinta.svg'],
    ['STK-006', 'Keren', 'keren.svg'],
    ['STK-007', 'Ngantuk', 'ngantuk.svg'],
    ['STK-008', 'Sssst', 'sssst.svg']
  ].forEach(s => t.append({ sticker_id: s[0], name: s[1], file: s[2], active: true }));
}

// =========================================================================
// 2. HELPER SHEET (akses berdasarkan nama header, bukan nomor kolom)
// =========================================================================

/** Mencegah teks dari user dibaca Sheets sebagai rumus, angka, atau tanggal. */
function safeCell_(value) {
  if (typeof value !== 'string') return value;
  return /^[=+\-@'0-9]|^(true|false)$/i.test(value) ? "'" + value : value;
}

function table_(name) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw new Error('Sheet "' + name + '" belum ada. Jalankan setupSheets().');

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(String);
  const rows = values.slice(1).map((r, i) => {
    const obj = { _row: i + 2 };
    headers.forEach((h, c) => { obj[h] = r[c]; });
    return obj;
  });

  return {
    sheet,
    rows,
    append(obj) {
      sheet.appendRow(headers.map(h => (obj[h] === undefined ? '' : safeCell_(obj[h]))));
    },
    update(row, changes) {
      Object.keys(changes).forEach(key => {
        const col = headers.indexOf(key);
        if (col === -1) return;
        sheet.getRange(row._row, col + 1).setValue(safeCell_(changes[key]));
        row[key] = changes[key];
      });
    }
  };
}

/** Menghapus semua baris yang cocok; baris berurutan dihapus sekaligus agar cepat. */
function deleteRowsWhere_(t, predicate) {
  const rows = t.rows.filter(predicate).map(r => r._row).sort((a, b) => b - a);
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] - 1) j++;
    t.sheet.deleteRows(rows[j], j - i + 1);
    i = j + 1;
  }
  return rows.length;
}

function isTrue_(v) {
  return v === true || String(v).toUpperCase() === 'TRUE';
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function fail_(message, code) {
  const err = new Error(message);
  err.expose = true;
  err.code = code;
  throw err;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) fail_('Server sedang sibuk. Coba lagi sebentar.', 'BUSY');
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

function cacheGet_(key) {
  const raw = CacheService.getScriptCache().get(key);
  return raw ? JSON.parse(raw) : null;
}

function cachePut_(key, value, seconds) {
  CacheService.getScriptCache().put(key, JSON.stringify(value), seconds);
}

/** Ambil dari cache; kalau kosong, bangun ulang di dalam lock agar tidak menimpa data baru. */
function cached_(key, seconds, build) {
  const hit = cacheGet_(key);
  if (hit !== null) return hit;
  return withLock_(() => {
    const again = cacheGet_(key);
    if (again !== null) return again;
    const value = build();
    if (value !== null) cachePut_(key, value, seconds);
    return value;
  });
}

// ----- Pembatas percobaan (anti tebak password / kode room) -----
function attempts_(key) {
  return Number(CacheService.getScriptCache().get('rl:' + key) || 0);
}

function guardAttempts_(key, max) {
  if (attempts_(key) >= max) fail_('Terlalu banyak percobaan. Tunggu 10 menit lalu coba lagi.');
}

function countAttempt_(key) {
  CacheService.getScriptCache().put('rl:' + key, String(attempts_(key) + 1), 600);
}

// =========================================================================
// 3. AUTENTIKASI
// =========================================================================
function hashPassword(password, salt) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + password,
    Utilities.Charset.UTF_8
  );
  return digest.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

function publicUser_(r) {
  return {
    id: String(r.user_id),
    username: String(r.username),
    name: String(r.display_name),
    avatar: String(r.avatar || '🍿'),
    role: String(r.role).toLowerCase() === 'host' ? 'host' : 'viewer',
    joined: Number(r.created_at) || 0
  };
}

function newToken_() {
  return Utilities.getUuid() + '-' + Utilities.getUuid();
}

function requireUser_(token) {
  token = String(token || '');
  if (token.length > 20 && token.length < 120) {
    const hit = cacheGet_('t:' + token);
    if (hit && hit.expires > Date.now()) return hit.user;

    const row = table_(SHEET_NAMES.USERS).rows.filter(
      r => r.token === token && Number(r.token_expires) > Date.now())[0];
    if (row) {
      const user = publicUser_(row);
      cachePut_('t:' + token, { user, expires: Number(row.token_expires) }, 300);
      return user;
    }
  }
  fail_('Sesi login telah berakhir. Silakan masuk kembali.', 'UNAUTHORIZED');
}

function actionRegister_(body) {
  const username = String(body.username || '').trim().toLowerCase();
  const displayName = String(body.display_name || '').trim().slice(0, 30);
  const password = String(body.password || '');
  const inviteCode = String(body.host_code || '').trim();

  if (!/^[a-z0-9_.]{3,24}$/.test(username)) {
    fail_('Username 3-24 karakter: huruf, angka, titik, atau garis bawah.');
  }
  if (!displayName || password.length < 6) {
    fail_('Nama tampilan wajib diisi dan password minimal 6 karakter.');
  }

  let role = 'viewer';
  if (inviteCode) {
    guardAttempts_('invite', 20);
    const expected = PropertiesService.getScriptProperties().getProperty('HOST_INVITE_CODE');
    if (!expected || inviteCode !== expected) {
      countAttempt_('invite');
      fail_('Kode undangan Host salah. Kosongkan untuk mendaftar sebagai penonton.');
    }
    role = 'host';
  }

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    if (t.rows.some(r => String(r.username).toLowerCase() === username)) {
      fail_('Username sudah terdaftar. Gunakan username lain.');
    }
    const salt = Utilities.getUuid();
    const token = newToken_();
    const row = {
      user_id: 'USR-' + Utilities.getUuid().slice(0, 8).toUpperCase(),
      username,
      display_name: displayName,
      password_hash: hashPassword(password, salt),
      salt,
      avatar: AVATARS.indexOf(body.avatar) !== -1 ? body.avatar : '🍿',
      color: '#e50914',
      token,
      token_expires: Date.now() + LIMITS.SESSION_MS,
      created_at: Date.now(),
      role
    };
    t.append(row);
    return { ok: true, token, user: publicUser_(row) };
  });
}

function actionLogin_(body) {
  const username = String(body.username || '').trim().toLowerCase().slice(0, 24);
  const password = String(body.password || '');
  guardAttempts_('login:' + username, 8);

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => String(r.username).toLowerCase() === username)[0];
    if (!row || hashPassword(password, row.salt) !== row.password_hash) {
      countAttempt_('login:' + username);
      fail_('Username atau password salah.');
    }
    if (row.token) CacheService.getScriptCache().remove('t:' + row.token);
    const token = newToken_();
    t.update(row, { token, token_expires: Date.now() + LIMITS.SESSION_MS });
    return { ok: true, token, user: publicUser_(row) };
  });
}

function actionLogout_(body) {
  const token = String(body.token || '');
  if (!token) return { ok: true };
  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => r.token === token)[0];
    if (row) t.update(row, { token: '', token_expires: 0 });
    CacheService.getScriptCache().remove('t:' + token);
    return { ok: true };
  });
}

// =========================================================================
// 4. KATALOG, STIKER, DAFTAR ROOM
// =========================================================================
function catalog_() {
  return cached_('catalog', 60, () => table_(SHEET_NAMES.CATALOG).rows
    .filter(r => isTrue_(r.active) && r.video_url)
    .map(r => ({
      id: String(r.id),
      title: String(r.title),
      category: String(r.category || 'Film'),
      description: String(r.description || ''),
      imdb_score: Number(r.imdb_score) || null,
      year: Number(r.year) || null,
      duration: durationText_(r.duration),
      poster: String(r.poster || ''),
      backdrop: String(r.backdrop || ''),
      featured: isTrue_(r.featured),
      video_url: String(r.video_url),
      video_type: String(r.video_type || ''),
      subtitle_url: String(r.subtitle_url || '')
    })));
}

/** Sheets bisa mengubah "09:56" menjadi tipe waktu. */
function durationText_(value) {
  return value instanceof Date
    ? Utilities.formatDate(value, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), 'HH:mm')
    : String(value || '');
}

function stickers_() {
  return cached_('stickers', 60, () => table_(SHEET_NAMES.STICKERS).rows
    .filter(r => isTrue_(r.active) && r.sticker_id && r.file)
    .map(r => ({ id: String(r.sticker_id), name: String(r.name), file: String(r.file) })));
}

/** Penonton tidak menerima video_url: link film baru diberikan setelah masuk room. */
function actionHome_(user) {
  const movies = catalog_().map(m => {
    const copy = Object.assign({}, m);
    if (user.role !== 'host') {
      delete copy.video_url;
      delete copy.video_type;
      delete copy.subtitle_url;
    }
    return copy;
  });
  const playlists = playlists_().map(p => {
    const copy = Object.assign({}, p, { mine: p.host_id === user.id });
    delete copy.host_id;
    return copy;
  });
  return { ok: true, user, movies, playlists, rooms: listRooms_(user) };
}

// =========================================================================
// 4b. PLAYLIST MUSIK (daftar lagu: YouTube atau link langsung MP3/MP4)
// =========================================================================
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)(?:$|[?#])/i;

function trackKind_(url) {
  if (/(youtube\.com|youtu\.be)\//i.test(url)) return 'youtube';
  return AUDIO_EXT.test(url) ? 'audio' : 'video';
}

function parseTracks_(raw) {
  let list = [];
  try { list = JSON.parse(String(raw || '[]')); } catch (err) { list = []; }
  return Array.isArray(list) ? list : [];
}

/** Memvalidasi daftar lagu kiriman klien dan memberi id yang unik. */
function cleanTracks_(input) {
  if (!Array.isArray(input)) fail_('Daftar lagu tidak valid.');
  if (input.length > LIMITS.TRACKS_MAX) fail_('Maksimal ' + LIMITS.TRACKS_MAX + ' lagu per playlist.');
  const seen = {};
  const tracks = input.map(function (t, i) {
    if (!t || typeof t !== 'object') fail_('Lagu #' + (i + 1) + ' tidak valid.');
    const title = String(t.title || '').trim().slice(0, 100);
    if (!title) fail_('Judul lagu #' + (i + 1) + ' wajib diisi.');
    const url = cleanUrl_(t.url, 'Link lagu #' + (i + 1), { required: true });
    let id = String(t.id || '').trim();
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(id) || seen[id]) id = 'T' + Utilities.getUuid().slice(0, 7);
    seen[id] = true;
    return {
      id: id,
      title: title,
      artist: String(t.artist || '').trim().slice(0, 80),
      album: String(t.album || '').trim().slice(0, 80),
      url: url,
      cover: cleanUrl_(t.cover, 'Link cover lagu #' + (i + 1), { relative: true }),
      kind: trackKind_(url)
    };
  });
  if (JSON.stringify(tracks).length > LIMITS.CELL_MAX) {
    fail_('Playlist terlalu panjang untuk disimpan. Kurangi jumlah lagu atau pakai link yang lebih pendek.');
  }
  return tracks;
}

/** Versi aman untuk penonton: tanpa link sumber. */
function publicTracks_(tracks) {
  return tracks.map(t => ({
    id: String(t.id), title: String(t.title), artist: String(t.artist || ''), album: String(t.album || ''),
    cover: String(t.cover || ''), kind: String(t.kind || 'audio')
  }));
}

function trackMedia_(track) {
  return {
    movie_title: track.title + (track.artist ? ' — ' + track.artist : ''),
    video_url: track.url,
    video_type: track.kind === 'youtube' ? 'youtube' : 'mp4',
    cover: track.cover || '',
    subtitle_url: ''
  };
}

function playlists_() {
  return cached_('playlists', 60, () => table_(SHEET_NAMES.PLAYLISTS).rows
    .filter(r => r.playlist_id && isTrue_(r.active))
    .map(r => {
      const tracks = parseTracks_(r.tracks);
      return {
        id: String(r.playlist_id),
        host_id: String(r.host_id),
        host_name: String(r.host_name || ''),
        name: String(r.name),
        description: String(r.description || ''),
        poster: String(r.poster || '') || (tracks[0] && tracks[0].cover) || '',
        count: tracks.length,
        tracks: publicTracks_(tracks)
      };
    })
    .filter(p => p.count));
}

function playlistAdminView_(r) {
  return {
    id: String(r.playlist_id),
    name: String(r.name),
    description: String(r.description || ''),
    poster: String(r.poster || ''),
    tracks: parseTracks_(r.tracks),
    active: isTrue_(r.active),
    updated_at: Number(r.updated_at) || 0
  };
}

function actionPlaylistList_(user) {
  requireHostRole_(user);
  const playlists = table_(SHEET_NAMES.PLAYLISTS).rows
    .filter(r => r.playlist_id && String(r.host_id) === user.id)
    .map(playlistAdminView_);
  return { ok: true, playlists };
}

/** Membuat playlist baru (tanpa id) atau memperbarui (dengan id; hanya kolom yang dikirim). */
function actionPlaylistSave_(user, body) {
  requireHostRole_(user);
  const input = body.playlist && typeof body.playlist === 'object' ? body.playlist : {};
  const id = String(input.id || '').trim();
  const changes = {};

  if (hasKey_(input, 'name')) {
    const name = String(input.name).trim().slice(0, 60);
    if (!name) fail_('Nama playlist wajib diisi.');
    changes.name = name;
  }
  if (hasKey_(input, 'description')) changes.description = String(input.description).trim().slice(0, 300);
  if (hasKey_(input, 'poster')) changes.poster = cleanUrl_(input.poster, 'Link poster', { relative: true });
  if (hasKey_(input, 'active')) changes.active = input.active === true;
  if (hasKey_(input, 'tracks')) changes.tracks = JSON.stringify(cleanTracks_(input.tracks));
  changes.updated_at = Date.now();

  return withLock_(() => {
    const t = table_(SHEET_NAMES.PLAYLISTS);
    const mine = t.rows.filter(r => r.playlist_id && String(r.host_id) === user.id);
    let row;
    if (id) {
      row = mine.filter(r => String(r.playlist_id) === id)[0];
      if (!row) fail_('Playlist tidak ditemukan.');
      t.update(row, changes);
    } else {
      if (!changes.name) fail_('Nama playlist wajib diisi.');
      if (mine.length >= LIMITS.PLAYLISTS_MAX) fail_('Maksimal ' + LIMITS.PLAYLISTS_MAX + ' playlist per host.');
      row = Object.assign({ active: true, tracks: '[]', description: '' }, changes, {
        playlist_id: 'PL-' + Utilities.getUuid().slice(0, 6).toUpperCase(),
        host_id: user.id,
        host_name: user.name,
        created_at: Date.now()
      });
      t.append(row);
    }
    CacheService.getScriptCache().remove('playlists');
    return { ok: true, playlist: playlistAdminView_(row) };
  });
}

function actionPlaylistDelete_(user, body) {
  requireHostRole_(user);
  const id = String(body.id || '').trim();
  return withLock_(() => {
    const t = table_(SHEET_NAMES.PLAYLISTS);
    const row = t.rows.filter(r => String(r.playlist_id) === id && String(r.host_id) === user.id)[0];
    if (!row) fail_('Playlist tidak ditemukan.');
    t.sheet.deleteRow(row._row);
    CacheService.getScriptCache().remove('playlists');
    return { ok: true };
  });
}

/** Salinan playlist (milik host) untuk room musik baru. */
function resolveMusic_(user, body) {
  const id = String(body.playlist_id || '').trim();
  const row = table_(SHEET_NAMES.PLAYLISTS).rows
    .filter(r => String(r.playlist_id) === id && String(r.host_id) === user.id)[0];
  if (!row) fail_('Playlist tidak ditemukan. Buat playlist lebih dulu di Dashboard Host.');
  const tracks = parseTracks_(row.tracks);
  if (!tracks.length) fail_('Playlist masih kosong. Tambahkan lagu di Dashboard Host › Playlist Musik.');
  const media = trackMedia_(tracks[0]);
  return {
    tracks: tracks,
    poster: String(row.poster || '') || tracks[0].cover || '',
    media: media,
    name: String(row.name)
  };
}

/** Kode room TIDAK pernah dikirim ke siapa pun selain host pemiliknya. */
function listRooms_(user) {
  const studios = table_(SHEET_NAMES.STUDIOS).rows
    .filter(s => s.status === 'active' && s.room_id)
    .filter(s => s.host_id === user.id || isTrue_(s.is_public));
  if (!studios.length) return [];

  const members = table_(SHEET_NAMES.MEMBERS).rows;
  return studios.map(s => {
    const keys = members
      .filter(m => String(m.room_code) === String(s.room_code) && !isTrue_(m.kicked))
      .map(m => presenceKey_(s.room_code, m.user_id));
    const online = keys.length
      ? Object.keys(CacheService.getScriptCache().getAll(keys)).length : 0;
    const mine = s.host_id === user.id;
    return {
      room_id: String(s.room_id),
      room_name: String(s.room_name),
      host_name: String(s.host_name),
      movie_title: String(s.movie_title),
      poster: String(s.poster || ''),
      kind: String(s.kind || 'movie'),
      viewers: online,
      mine,
      room_code: mine ? String(s.room_code) : undefined
    };
  }).filter(r => r.mine || r.viewers > 0);
}

// =========================================================================
// 5. ROOM: STATE, KEANGGOTAAN, KEHADIRAN
// =========================================================================
function studioView_(s) {
  return {
    room_id: String(s.room_id),
    room_code: String(s.room_code),
    room_name: String(s.room_name),
    host_id: String(s.host_id),
    host_name: String(s.host_name),
    movie_title: String(s.movie_title),
    video_url: String(s.video_url),
    video_type: String(s.video_type),
    poster: String(s.poster || ''),
    cover: String(s.cover || ''),
    kind: String(s.kind || 'movie'),
    track_index: Number(s.track_index) || 0,
    playlist: s.kind === 'music' ? publicTracks_(parseTracks_(s.playlist)) : [],
    is_playing: isTrue_(s.is_playing),
    position: Number(s.current_time) || 0,
    updated_at: Number(s.updated_at) || 0,
    rev: Number(s.rev) || 0,
    status: String(s.status || 'closed'),
    subtitle_url: String(s.subtitle_url || ''),
    intro: introView_(s),
    // Waktu terakhir host menghapus percakapan; klien yang melihat nilai baru ikut mengosongkan chat-nya
    chat_cleared: Number(s.chat_cleared) || 0
  };
}

function introView_(s) {
  let queue = [];
  try { queue = JSON.parse(String(s.intro_queue || '[]')); } catch (err) { queue = []; }
  if (!Array.isArray(queue)) queue = [];
  return { queue, start: Number(s.intro_start) || 0 };
}

function findStudioRow_(t, code) {
  return t.rows.filter(s => String(s.room_code) === code)[0];
}

function getStudio_(code) {
  return cached_('s:' + code, 600, () => {
    const row = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
    return row ? studioView_(row) : null;
  });
}

function getMembers_(code) {
  return cached_('m:' + code, 600, () => table_(SHEET_NAMES.MEMBERS).rows
    .filter(m => String(m.room_code) === code)
    .map(m => ({
      user_id: String(m.user_id),
      name: String(m.name),
      avatar: String(m.avatar),
      kicked: isTrue_(m.kicked)
    })));
}

function presenceKey_(code, userId) {
  return 'p:' + code + ':' + userId;
}

function normalizeCode_(value) {
  return String(value || '').trim().toUpperCase().slice(0, 20);
}

/** Memastikan user sudah bergabung dengan kode yang sah dan tidak dikeluarkan. */
function requireMember_(user, code) {
  const studio = getStudio_(code);
  if (!studio || studio.status !== 'active') fail_('Room sudah ditutup oleh host.', 'ROOM_CLOSED');
  const members = getMembers_(code);
  const me = members.filter(m => m.user_id === user.id)[0];
  if (!me) fail_('Anda belum bergabung ke room ini.', 'NOT_MEMBER');
  if (me.kicked) fail_('Anda dikeluarkan dari room ini oleh host.', 'KICKED');
  return { studio, members };
}

function addMember_(code, user, isHost) {
  const t = table_(SHEET_NAMES.MEMBERS);
  const row = t.rows.filter(m => String(m.room_code) === code && m.user_id === user.id)[0];
  if (row) {
    if (isTrue_(row.kicked)) fail_('Anda dikeluarkan dari room ini oleh host.', 'KICKED');
    t.update(row, { name: user.name, avatar: user.avatar, last_seen: Date.now() });
  } else {
    t.append({
      room_code: code, user_id: user.id, name: user.name, avatar: user.avatar,
      color: '', is_host: isHost, peer_id: '', last_seen: Date.now(), kicked: false
    });
  }
  CacheService.getScriptCache().remove('m:' + code);
}

function actionJoinRoom_(user, body) {
  const code = normalizeCode_(body.room_code);
  const roomId = String(body.room_id || '');
  guardAttempts_('join:' + user.id, 8);

  return withLock_(() => {
    const row = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
    const valid = code && row && row.status === 'active' && (!roomId || row.room_id === roomId);
    if (!valid) {
      countAttempt_('join:' + user.id);
      fail_(roomId ? 'Kode tidak cocok dengan room ini.' : 'Kode room tidak ditemukan.');
    }
    if (isTrue_(row.locked) && row.host_id !== user.id) {
      const known = table_(SHEET_NAMES.MEMBERS).rows
        .some(m => String(m.room_code) === code && m.user_id === user.id);
      if (!known) fail_('Room ini dikunci host dan tidak menerima penonton baru.', 'LOCKED');
    }
    addMember_(code, user, row.host_id === user.id);
    return { ok: true, studio: studioView_(row) };
  });
}

function generateCode_(existing) {
  // Tanpa huruf/angka yang mirip (0/O, 1/I/L)
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code;
  do {
    const hex = Utilities.getUuid().replace(/-/g, '');
    let chars = '';
    // Lewati digit ke-13 UUID karena nilainya selalu sama
    [0, 2, 4, 6, 20, 22].forEach(i => {
      chars += alphabet[parseInt(hex.substr(i, 2), 16) % alphabet.length];
    });
    code = 'NB-' + chars;
  } while (existing.indexOf(code) !== -1);
  return code;
}

function requireHostRole_(user) {
  if (user.role !== 'host') fail_('Fitur ini hanya untuk akun HOST.', 'FORBIDDEN');
}

/** Film diambil dari katalog (berdasarkan id) atau link manual milik host. */
function resolveMedia_(body) {
  if (body.movie_id) {
    const movie = catalog_().filter(m => m.id === String(body.movie_id))[0];
    if (!movie) fail_('Film tidak ditemukan di katalog.');
    return {
      movie_title: movie.title,
      video_url: movie.video_url,
      video_type: movie.video_type || detectType_(movie.video_url),
      poster: movie.poster,
      subtitle_url: movie.subtitle_url || ''
    };
  }
  const url = String(body.video_url || '').trim();
  if (!/^https?:\/\/\S+$/i.test(url) || url.length > 600) {
    fail_('Masukkan link video yang diawali http:// atau https://');
  }
  return {
    movie_title: String(body.movie_title || '').trim().slice(0, 100) || 'Tayangan Kustom',
    video_url: url,
    video_type: detectType_(url),
    poster: '',
    subtitle_url: cleanUrl_(body.subtitle_url, 'Link subtitle', { relative: true })
  };
}

function detectType_(url) {
  return /(youtube\.com|youtu\.be)\//i.test(url) ? 'youtube' : 'mp4';
}

function actionCreateRoom_(user, body) {
  requireHostRole_(user);
  const music = body.kind === 'music' ? resolveMusic_(user, body) : null;
  const media = music ? music.media : resolveMedia_(body);
  const roomName = String(body.room_name || '').trim().slice(0, 60);
  if (!roomName) fail_('Nama room wajib diisi.');

  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const code = generateCode_(t.rows.map(r => String(r.room_code)));
    const row = Object.assign({
      room_code: code,
      room_id: 'RM-' + Utilities.getUuid().slice(0, 8),
      room_name: roomName,
      host_id: user.id,
      host_name: user.name,
      is_playing: false,
      current_time: 0,
      updated_at: Date.now(),
      control_mode: 'host',
      is_public: Boolean(body.is_public),
      locked: false,
      intro_queue: '',
      intro_start: 0,
      rev: 1,
      status: 'active',
      created_at: Date.now(),
      kind: music ? 'music' : 'movie',
      playlist: music ? JSON.stringify(music.tracks) : '',
      track_index: 0
    }, media, music ? { poster: music.poster } : {});
    t.append(row);
    addMember_(code, user, true);
    cachePut_('s:' + code, studioView_(row), 600);
    return { ok: true, studio: studioView_(row) };
  });
}

/** Semua perubahan state room hanya boleh dilakukan host pemilik room. */
function mutateStudio_(user, code, makeChanges) {
  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const row = findStudioRow_(t, code);
    if (!row || row.status !== 'active') fail_('Room sudah ditutup.', 'ROOM_CLOSED');
    if (row.host_id !== user.id) fail_('Hanya host yang bisa mengontrol pemutaran.', 'FORBIDDEN');

    const changes = makeChanges(row);
    changes.rev = (Number(row.rev) || 0) + 1;
    t.update(row, changes);
    const view = studioView_(row);
    cachePut_('s:' + code, view, 600);
    return { ok: true, studio: view, serverTime: Date.now() };
  });
}

function actionControl_(user, body) {
  const position = Math.max(0, Number(body.position) || 0);
  // `at` = waktu server (perkiraan klien host) saat tombol ditekan, agar timeline tidak mundur
  const now = Date.now();
  const at = Number(body.at);
  const base = at && Math.abs(now - at) < 15000 ? Math.min(at, now) : now;
  // Hitung mundur: pemutaran baru berjalan saat updated_at (di masa depan) tercapai
  const delay = Math.min(LIMITS.COUNTDOWN_MAX_S, Math.max(0, Number(body.countdown) || 0)) * 1000;
  return mutateStudio_(user, normalizeCode_(body.room_code), () => ({
    is_playing: body.is_playing === true,
    current_time: position,
    updated_at: delay ? Date.now() + delay : base,
    intro_queue: '',
    intro_start: 0
  }));
}

function actionChangeMedia_(user, body) {
  const media = resolveMedia_(body);
  return mutateStudio_(user, normalizeCode_(body.room_code), () => Object.assign({
    is_playing: false,
    current_time: 0,
    updated_at: Date.now(),
    intro_queue: '',
    intro_start: 0
  }, media));
}

/** Pindah lagu (index / next / prev). Dipakai host, juga otomatis saat lagu selesai (from = lagu yang selesai). */
function actionRoomTrack_(user, body) {
  return mutateStudio_(user, normalizeCode_(body.room_code), row => {
    if (row.kind !== 'music') fail_('Room ini bukan room musik.');
    const tracks = parseTracks_(row.playlist);
    if (!tracks.length) fail_('Playlist kosong.');
    const current = Number(row.track_index) || 0;
    // Perintah otomatis dari lagu yang sudah tidak aktif diabaikan (mencegah loncat dua kali)
    if (body.from !== undefined && Number(body.from) !== current) return {};

    let index = Number(body.index);
    if (body.next === true) index = current + 1;
    if (body.prev === true) index = current - 1;
    if (body.next === true && index >= tracks.length) {
      if (body.loop !== true) {
        return { is_playing: false, current_time: 0, updated_at: Date.now(), intro_queue: '', intro_start: 0 };
      }
      index = 0;
    }
    if (body.prev === true && index < 0) index = 0;
    if (!Number.isInteger(index) || index < 0 || index >= tracks.length) fail_('Nomor lagu tidak valid.');

    return Object.assign({
      track_index: index,
      is_playing: body.play !== false,
      current_time: 0,
      updated_at: Date.now(),
      intro_queue: '',
      intro_start: 0
    }, trackMedia_(tracks[index]));
  });
}

/** Daftar lagu lengkap (dengan link) untuk host pemilik room. */
function actionRoomPlaylist_(user, body) {
  const row = ownedStudio_(user, normalizeCode_(body.room_code));
  if (row.kind !== 'music') fail_('Room ini bukan room musik.');
  return { ok: true, tracks: parseTracks_(row.playlist), track_index: Number(row.track_index) || 0 };
}

/**
 * Host menambah / menghapus / mengubah / mengurutkan lagu saat room sedang berjalan.
 * Lagu yang sedang diputar tetap berjalan tanpa putus selama link-nya tidak berubah.
 */
function actionRoomPlaylistSave_(user, body) {
  const tracks = cleanTracks_(body.tracks);
  if (!tracks.length) fail_('Playlist minimal berisi 1 lagu.');
  return mutateStudio_(user, normalizeCode_(body.room_code), row => {
    if (row.kind !== 'music') fail_('Room ini bukan room musik.');
    const old = parseTracks_(row.playlist);
    const oldIndex = Number(row.track_index) || 0;
    const playing = old[oldIndex];
    let index = playing ? tracks.findIndex(t => t.id === playing.id) : -1;
    const changes = { playlist: JSON.stringify(tracks) };

    if (index === -1) {
      // Lagu yang sedang diputar dihapus: lanjut ke lagu yang menggantikan posisinya
      index = Math.min(oldIndex, tracks.length - 1);
      Object.assign(changes, trackMedia_(tracks[index]), { current_time: 0, updated_at: Date.now(), intro_queue: '', intro_start: 0 });
    } else if (tracks[index].url !== playing.url) {
      Object.assign(changes, trackMedia_(tracks[index]), { current_time: 0, updated_at: Date.now() });
    } else {
      // Hanya judul / cover yang berubah: tampilan diperbarui, pemutaran tidak diganggu
      const media = trackMedia_(tracks[index]);
      changes.movie_title = media.movie_title;
      changes.cover = media.cover;
    }
    changes.track_index = index;
    return changes;
  });
}

function actionCloseRoom_(user, body) {
  return mutateStudio_(user, normalizeCode_(body.room_code), () => ({
    status: 'closed',
    is_playing: false,
    updated_at: Date.now(),
    intro_queue: '',
    intro_start: 0
  }));
}

function actionKick_(user, body) {
  const code = normalizeCode_(body.room_code);
  const targetId = String(body.user_id || '');
  return withLock_(() => {
    const studio = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
    if (!studio || studio.host_id !== user.id) fail_('Hanya host yang bisa mengeluarkan penonton.', 'FORBIDDEN');
    if (targetId === user.id) fail_('Host tidak bisa mengeluarkan dirinya sendiri.');

    const t = table_(SHEET_NAMES.MEMBERS);
    t.rows.filter(m => String(m.room_code) === code && m.user_id === targetId)
      .forEach(m => t.update(m, { kicked: true }));
    CacheService.getScriptCache().removeAll(['m:' + code, presenceKey_(code, targetId)]);
    return { ok: true };
  });
}

function actionLeaveRoom_(user, body) {
  CacheService.getScriptCache().remove(presenceKey_(normalizeCode_(body.room_code), user.id));
  return { ok: true };
}

// =========================================================================
// 6. SINKRONISASI (timeline room + timeline setiap penonton + chat)
// =========================================================================
function cleanPlayback_(raw, now) {
  raw = raw || {};
  const states = ['playing', 'paused', 'buffering', 'blocked', 'loading', 'ended', 'error'];
  const at = Number(raw.at);
  return {
    pos: Math.max(0, Number(raw.pos) || 0),
    state: states.indexOf(raw.state) !== -1 ? raw.state : 'loading',
    // `at` = waktu server (perkiraan klien) saat posisi diambil
    at: at && Math.abs(now - at) < 15000 ? at : now,
    seen: now
  };
}

function actionSync_(user, body) {
  const code = normalizeCode_(body.room_code);
  const found = requireMember_(user, code);
  const now = Date.now();

  // Heartbeat disimpan di cache (bukan sheet) supaya cepat dan hemat kuota
  cachePut_(presenceKey_(code, user.id), cleanPlayback_(body.playback, now), 30);

  const active = found.members.filter(m => !m.kicked);
  const presence = CacheService.getScriptCache()
    .getAll(active.map(m => presenceKey_(code, m.user_id)));

  const members = [];
  active.forEach(m => {
    const raw = presence[presenceKey_(code, m.user_id)];
    if (!raw) return;
    const p = JSON.parse(raw);
    if (now - p.seen > LIMITS.ONLINE_MS) return;
    members.push({
      user_id: m.user_id,
      name: m.name,
      avatar: m.avatar,
      is_host: m.user_id === found.studio.host_id,
      playback: { pos: p.pos, state: p.state, at: p.at }
    });
  });

  const since = Number(body.since) || 0;
  const chats = getChats_(code).filter(c => c.timestamp > since);

  const studio = getStudio_(code);
  return { ok: true, serverTime: Date.now(), studio, members, chats };
}

// =========================================================================
// 7. CHAT, STIKER, REAKSI, PERMINTAAN PENONTON
// =========================================================================
function chatView_(c) {
  return {
    timestamp: Number(c.timestamp),
    user_id: String(c.user_id),
    sender: String(c.sender),
    avatar: String(c.avatar),
    type: String(c.type),
    message: String(c.message)
  };
}

function getChats_(code) {
  return cached_('c:' + code, 600, () => table_(SHEET_NAMES.CHATS).rows
    .filter(c => String(c.room_code) === code)
    .slice(-LIMITS.CHAT_KEEP)
    .map(chatView_));
}

function actionSendChat_(user, body) {
  const code = normalizeCode_(body.room_code);
  requireMember_(user, code);

  const type = String(body.type || 'chat');
  let message = String(body.message || '').trim();

  if (type === 'chat') {
    message = message.slice(0, LIMITS.CHAT_MAX_CHARS);
    if (!message) fail_('Pesan kosong.');
  } else if (type === 'sticker') {
    if (!stickers_().some(s => s.id === message)) fail_('Stiker tidak tersedia.');
  } else if (type === 'reaction') {
    if (REACTIONS.indexOf(message) === -1) fail_('Reaksi tidak dikenal.');
  } else if (type === 'request') {
    if (!Object.prototype.hasOwnProperty.call(REQUESTS, message)) fail_('Permintaan tidak dikenal.');
  } else {
    fail_('Jenis pesan tidak dikenal.');
  }

  const cache = CacheService.getScriptCache();
  if (cache.get('flood:' + user.id)) fail_('Terlalu cepat. Tunggu sebentar.', 'SLOW_DOWN');
  cache.put('flood:' + user.id, '1', 1);

  const history = getChats_(code);

  return withLock_(() => {
    const list = cacheGet_('c:' + code) || history;
    const last = list.length ? list[list.length - 1].timestamp : 0;
    const chat = {
      // Selalu naik supaya tidak ada pesan terlewat oleh kursor `since`
      timestamp: Math.max(Date.now(), last + 1),
      room_code: code,
      user_id: user.id,
      sender: user.name,
      avatar: user.avatar,
      type,
      message
    };
    const t = table_(SHEET_NAMES.CHATS);
    t.append(chat);
    if (t.rows.length + 1 > LIMITS.CHAT_MAX_ROWS) t.sheet.deleteRows(2, 200);

    cachePut_('c:' + code, list.concat(chatView_(chat)).slice(-LIMITS.CHAT_KEEP), 600);
    return { ok: true, timestamp: chat.timestamp };
  });
}

// =========================================================================
// 8. VALIDASI INPUT UNTUK DASHBOARD
// =========================================================================

/** Link http(s); bila opts.relative, path "assets/..." milik website ini juga diterima. */
function cleanUrl_(value, label, opts) {
  opts = opts || {};
  const v = String(value === undefined || value === null ? '' : value).trim();
  if (!v) {
    if (opts.required) fail_(label + ' wajib diisi.');
    return '';
  }
  const absolute = /^https?:\/\/[^\s]+$/i.test(v);
  const relative = opts.relative && /^assets\/[\w\-.\/]+$/.test(v) && v.indexOf('..') === -1;
  if ((!absolute && !relative) || v.length > 600) {
    fail_(label + ' tidak valid. Gunakan link yang diawali http:// atau https://' +
      (opts.relative ? ' (atau path assets/...)' : ''));
  }
  return v;
}

function hasKey_(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/** Nama file stiker (di assets/stickers/) atau link https. Format: png, jpg, gif, webp, svg. */
function cleanStickerFile_(value) {
  const v = String(value || '').trim();
  if (!v) fail_('File stiker wajib diisi.');
  if (/^https:\/\//i.test(v)) {
    if (/\s/.test(v) || v.length > 600) fail_('Link stiker tidak valid.');
    const path = v.replace(/[?#].*$/, '');
    if (!STICKER_EXT.test(path)) fail_('Link stiker harus berakhiran .png, .jpg, .jpeg, .gif, .webp, atau .svg');
    return v;
  }
  if (!/^[\w\-. ]{1,80}$/.test(v) || v.indexOf('..') !== -1 || !STICKER_EXT.test(v)) {
    fail_('Nama file stiker harus berakhiran .png, .jpg, .jpeg, .gif, .webp, atau .svg (tanpa folder), atau berupa link https.');
  }
  return v;
}

// =========================================================================
// 9. PROFIL (semua user)
// =========================================================================
function actionUpdateProfile_(user, body) {
  const name = String(body.display_name === undefined ? user.name : body.display_name).trim().slice(0, 30);
  const avatar = body.avatar === undefined ? user.avatar : String(body.avatar);
  if (!name) fail_('Nama tampilan tidak boleh kosong.');
  if (AVATARS.indexOf(avatar) === -1) fail_('Emoticon tidak tersedia.');

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => String(r.user_id) === user.id)[0];
    if (!row) fail_('Akun tidak ditemukan.', 'UNAUTHORIZED');
    t.update(row, { display_name: name, avatar });

    // Nama host di daftar room ikut diperbarui
    if (name !== user.name) {
      const studios = table_(SHEET_NAMES.STUDIOS);
      const cache = CacheService.getScriptCache();
      studios.rows.filter(s => s.host_id === user.id).forEach(s => {
        studios.update(s, { host_name: name });
        cache.remove('s:' + String(s.room_code));
      });
    }
    CacheService.getScriptCache().remove('t:' + String(body.token || ''));
    return { ok: true, user: publicUser_(row) };
  });
}

function actionChangePassword_(user, body) {
  const oldPassword = String(body.old_password || '');
  const newPassword = String(body.new_password || '');
  if (newPassword.length < 6) fail_('Password baru minimal 6 karakter.');
  guardAttempts_('pw:' + user.id, 8);

  return withLock_(() => {
    const t = table_(SHEET_NAMES.USERS);
    const row = t.rows.filter(r => String(r.user_id) === user.id)[0];
    if (!row) fail_('Akun tidak ditemukan.', 'UNAUTHORIZED');
    if (hashPassword(oldPassword, row.salt) !== row.password_hash) {
      countAttempt_('pw:' + user.id);
      fail_('Password lama salah.');
    }
    const salt = Utilities.getUuid();
    t.update(row, { salt, password_hash: hashPassword(newPassword, salt) });
    return { ok: true };
  });
}

// =========================================================================
// 10. DASHBOARD HOST: ROOM & ANGGOTA
// =========================================================================
function ownedStudio_(user, code) {
  const row = findStudioRow_(table_(SHEET_NAMES.STUDIOS), code);
  if (!row || row.host_id !== user.id) fail_('Room tidak ditemukan atau bukan milik Anda.', 'FORBIDDEN');
  return row;
}

function actionHostRooms_(user) {
  requireHostRole_(user);
  const studios = table_(SHEET_NAMES.STUDIOS).rows
    .filter(s => s.host_id === user.id && s.room_id)
    .sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0))
    .slice(0, 50);
  if (!studios.length) return { ok: true, rooms: [] };

  const members = table_(SHEET_NAMES.MEMBERS).rows;
  const cache = CacheService.getScriptCache();
  const rooms = studios.map(s => {
    const code = String(s.room_code);
    const list = members.filter(m => String(m.room_code) === code);
    const keys = list.map(m => presenceKey_(code, m.user_id));
    const present = keys.length ? cache.getAll(keys) : {};
    return {
      room_code: code,
      room_id: String(s.room_id),
      room_name: String(s.room_name),
      movie_title: String(s.movie_title),
      poster: String(s.poster || ''),
      kind: String(s.kind || 'movie'),
      status: s.status === 'active' ? 'active' : 'closed',
      is_public: isTrue_(s.is_public),
      locked: isTrue_(s.locked),
      created_at: Number(s.created_at) || 0,
      members: list.map(m => ({
        user_id: String(m.user_id),
        name: String(m.name),
        avatar: String(m.avatar),
        is_host: String(m.user_id) === user.id,
        kicked: isTrue_(m.kicked),
        online: Boolean(present[presenceKey_(code, m.user_id)])
      }))
    };
  });
  return { ok: true, rooms };
}

/** Mengaktifkan / menonaktifkan room. Room nonaktif tidak bisa dimasuki siapa pun. */
function actionSetRoomStatus_(user, body) {
  requireHostRole_(user);
  const code = normalizeCode_(body.room_code);
  const active = body.active === true;
  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const row = findStudioRow_(t, code);
    if (!row || row.host_id !== user.id) fail_('Room tidak ditemukan atau bukan milik Anda.', 'FORBIDDEN');
    t.update(row, {
      status: active ? 'active' : 'closed',
      is_playing: false,
      updated_at: Date.now(),
      rev: (Number(row.rev) || 0) + 1,
      intro_queue: '',
      intro_start: 0
    });
    const view = studioView_(row);
    cachePut_('s:' + code, view, 600);
    if (!active) {
      CacheService.getScriptCache().remove('m:' + code);
    }
    return { ok: true, studio: view };
  });
}

/** Ubah nama room, tampil di daftar publik, dan kunci room (tidak menerima penonton baru). */
function actionUpdateRoom_(user, body) {
  requireHostRole_(user);
  const code = normalizeCode_(body.room_code);
  const changes = {};
  if (hasKey_(body, 'room_name')) {
    const name = String(body.room_name).trim().slice(0, 60);
    if (!name) fail_('Nama room wajib diisi.');
    changes.room_name = name;
  }
  if (hasKey_(body, 'is_public')) changes.is_public = body.is_public === true;
  if (hasKey_(body, 'locked')) changes.locked = body.locked === true;
  if (!Object.keys(changes).length) fail_('Tidak ada perubahan.');

  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const row = findStudioRow_(t, code);
    if (!row || row.host_id !== user.id) fail_('Room tidak ditemukan atau bukan milik Anda.', 'FORBIDDEN');
    t.update(row, changes);
    cachePut_('s:' + code, studioView_(row), 600);
    return { ok: true };
  });
}

/** Menghapus room (aktif maupun nonaktif) beserta daftar anggota dan seluruh percakapannya. */
function actionDeleteRoom_(user, body) {
  requireHostRole_(user);
  const code = normalizeCode_(body.room_code);
  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const row = findStudioRow_(t, code);
    if (!row || row.host_id !== user.id) fail_('Room tidak ditemukan atau bukan milik Anda.', 'FORBIDDEN');

    deleteRowsWhere_(table_(SHEET_NAMES.MEMBERS), m => String(m.room_code) === code);
    deleteRowsWhere_(table_(SHEET_NAMES.CHATS), c => String(c.room_code) === code);
    t.sheet.deleteRow(row._row);
    CacheService.getScriptCache().removeAll(['s:' + code, 'm:' + code, 'c:' + code]);
    // Penonton yang masih di dalam menerima "room ditutup" pada sinkronisasi berikutnya
    return { ok: true };
  });
}

/**
 * Edit room dari dashboard (juga untuk room nonaktif): ganti film (katalog atau link),
 * reset pemutaran ke awal, dan/atau hapus seluruh isi percakapan, dalam satu langkah.
 */
function actionEditRoom_(user, body) {
  requireHostRole_(user);
  const code = normalizeCode_(body.room_code);
  const changeFilm = Boolean(String(body.movie_id || '').trim()) || Boolean(String(body.video_url || '').trim());
  const media = changeFilm ? resolveMedia_(body) : null;
  // Mengganti film selalu mengembalikan pemutaran ke awal
  const resetPlayback = changeFilm || body.reset_playback === true;
  const clearChat = body.clear_chat === true;
  if (!changeFilm && !resetPlayback && !clearChat) fail_('Pilih salah satu: ganti film, reset pemutaran, atau hapus percakapan.');

  return withLock_(() => {
    const t = table_(SHEET_NAMES.STUDIOS);
    const row = findStudioRow_(t, code);
    if (!row || row.host_id !== user.id) fail_('Room tidak ditemukan atau bukan milik Anda.', 'FORBIDDEN');

    const changes = {};
    if (media) Object.assign(changes, media);
    if (resetPlayback) {
      Object.assign(changes, { is_playing: false, current_time: 0, updated_at: Date.now(), intro_queue: '', intro_start: 0 });
    }
    if (clearChat) {
      deleteRowsWhere_(table_(SHEET_NAMES.CHATS), c => String(c.room_code) === code);
      CacheService.getScriptCache().remove('c:' + code);
      changes.chat_cleared = Date.now();
    }
    changes.rev = (Number(row.rev) || 0) + 1;
    t.update(row, changes);
    const view = studioView_(row);
    cachePut_('s:' + code, view, 600);
    return { ok: true, studio: view };
  });
}

/** Keluarkan (kicked=true) atau izinkan kembali (kicked=false) seorang anggota room. */
function actionSetMemberKicked_(user, body) {
  requireHostRole_(user);
  const code = normalizeCode_(body.room_code);
  const targetId = String(body.user_id || '');
  const kicked = body.kicked === true;
  return withLock_(() => {
    ownedStudio_(user, code);
    if (targetId === user.id) fail_('Host tidak bisa mengeluarkan dirinya sendiri.');
    const t = table_(SHEET_NAMES.MEMBERS);
    const rows = t.rows.filter(m => String(m.room_code) === code && m.user_id === targetId);
    if (!rows.length) fail_('Anggota tidak ditemukan.');
    rows.forEach(m => t.update(m, { kicked }));
    CacheService.getScriptCache().removeAll(['m:' + code, presenceKey_(code, targetId)]);
    return { ok: true };
  });
}

// =========================================================================
// 11. DASHBOARD HOST: KATALOG FILM
// =========================================================================
function movieAdminView_(r) {
  return {
    id: String(r.id),
    title: String(r.title),
    category: String(r.category || 'Film'),
    description: String(r.description || ''),
    imdb_score: r.imdb_score === '' || r.imdb_score === undefined ? '' : Number(r.imdb_score),
    year: r.year === '' || r.year === undefined ? '' : Number(r.year),
    duration: durationText_(r.duration),
    poster: String(r.poster || ''),
    backdrop: String(r.backdrop || ''),
    video_url: String(r.video_url || ''),
    video_type: String(r.video_type || ''),
    subtitle_url: String(r.subtitle_url || ''),
    active: isTrue_(r.active),
    featured: isTrue_(r.featured)
  };
}

function actionCatalogList_(user) {
  requireHostRole_(user);
  const movies = table_(SHEET_NAMES.CATALOG).rows.filter(r => r.id).map(movieAdminView_);
  return { ok: true, movies };
}

/** Membuat film baru (tanpa id) atau memperbarui film lama (dengan id; hanya kolom yang dikirim). */
function actionCatalogSave_(user, body) {
  requireHostRole_(user);
  const input = body.movie && typeof body.movie === 'object' ? body.movie : {};
  const id = String(input.id || '').trim();
  const changes = {};

  if (hasKey_(input, 'title')) {
    const title = String(input.title).trim().slice(0, 100);
    if (!title) fail_('Judul wajib diisi.');
    changes.title = title;
  }
  if (hasKey_(input, 'category')) changes.category = String(input.category).trim().slice(0, 30) || 'Film';
  if (hasKey_(input, 'description')) changes.description = String(input.description).trim().slice(0, 600);
  if (hasKey_(input, 'imdb_score')) {
    const raw = String(input.imdb_score).trim().replace(',', '.');
    const n = Number(raw);
    if (raw !== '' && !(n >= 0 && n <= 10)) fail_('Skor IMDb harus antara 0 dan 10.');
    changes.imdb_score = raw === '' ? '' : Math.round(n * 10) / 10;
  }
  if (hasKey_(input, 'year')) {
    const raw = String(input.year).trim();
    const n = Number(raw);
    if (raw !== '' && !(Number.isInteger(n) && n >= 1888 && n <= 2100)) fail_('Tahun tidak valid.');
    changes.year = raw === '' ? '' : n;
  }
  if (hasKey_(input, 'duration')) {
    const d = String(input.duration).trim();
    if (d && !/^\d{1,2}(:\d{2}){1,2}$/.test(d)) fail_('Durasi harus berformat mm:ss atau jj:mm:ss, mis. 12:14.');
    changes.duration = d;
  }
  if (hasKey_(input, 'poster')) changes.poster = cleanUrl_(input.poster, 'Link poster', { relative: true });
  if (hasKey_(input, 'backdrop')) changes.backdrop = cleanUrl_(input.backdrop, 'Link backdrop', { relative: true });
  if (hasKey_(input, 'video_url')) changes.video_url = cleanUrl_(input.video_url, 'Link video', { required: true });
  if (hasKey_(input, 'video_type')) {
    const type = String(input.video_type).trim().toLowerCase();
    if (['', 'mp4', 'youtube'].indexOf(type) === -1) fail_('Tipe video harus mp4 atau youtube.');
    changes.video_type = type;
  }
  if (hasKey_(input, 'subtitle_url')) changes.subtitle_url = cleanUrl_(input.subtitle_url, 'Link subtitle', { relative: true });
  if (hasKey_(input, 'active')) changes.active = input.active === true;
  if (hasKey_(input, 'featured')) changes.featured = input.featured === true;

  return withLock_(() => {
    const t = table_(SHEET_NAMES.CATALOG);
    // Slider banner beranda: maksimal LIMITS.HERO_MAX film
    if (changes.featured === true) {
      const others = t.rows.filter(r => r.id && String(r.id) !== id && isTrue_(r.featured)).length;
      if (others >= LIMITS.HERO_MAX) fail_('Slider banner penuh (maksimal ' + LIMITS.HERO_MAX + ' film). Matikan slider pada film lain dulu.');
    }
    if (id) {
      const row = t.rows.filter(r => String(r.id) === id)[0];
      if (!row) fail_('Film tidak ditemukan.');
      if (changes.video_url && !changes.video_type) changes.video_type = detectType_(changes.video_url);
      t.update(row, changes);
      CacheService.getScriptCache().remove('catalog');
      return { ok: true, movie: movieAdminView_(row) };
    }
    if (!changes.title) fail_('Judul wajib diisi.');
    if (!changes.video_url) fail_('Link video wajib diisi.');
    const row = Object.assign({
      category: 'Film', active: true, featured: false,
      video_type: detectType_(changes.video_url)
    }, changes, { id: 'MOV-' + Utilities.getUuid().slice(0, 6).toUpperCase() });
    if (!row.video_type) row.video_type = detectType_(row.video_url);
    t.append(row);
    CacheService.getScriptCache().remove('catalog');
    return { ok: true, movie: movieAdminView_(row) };
  });
}

function actionCatalogDelete_(user, body) {
  requireHostRole_(user);
  const id = String(body.id || '').trim();
  return withLock_(() => {
    const t = table_(SHEET_NAMES.CATALOG);
    const row = t.rows.filter(r => String(r.id) === id)[0];
    if (!row) fail_('Film tidak ditemukan.');
    t.sheet.deleteRow(row._row);
    CacheService.getScriptCache().remove('catalog');
    return { ok: true };
  });
}

// =========================================================================
// 12. DASHBOARD HOST: STIKER
// =========================================================================
function stickerAdminView_(r) {
  return { id: String(r.sticker_id), name: String(r.name), file: String(r.file), active: isTrue_(r.active) };
}

function actionStickerList_(user) {
  requireHostRole_(user);
  const stickers = table_(SHEET_NAMES.STICKERS).rows.filter(r => r.sticker_id).map(stickerAdminView_);
  return { ok: true, stickers };
}

function actionStickerSave_(user, body) {
  requireHostRole_(user);
  const input = body.sticker && typeof body.sticker === 'object' ? body.sticker : {};
  const id = String(input.id || '').trim();
  const changes = {};

  if (hasKey_(input, 'name')) {
    const name = String(input.name).trim().slice(0, 30);
    if (!name) fail_('Nama stiker wajib diisi.');
    changes.name = name;
  }
  if (hasKey_(input, 'file')) changes.file = cleanStickerFile_(input.file);
  if (hasKey_(input, 'active')) changes.active = input.active === true;

  return withLock_(() => {
    const t = table_(SHEET_NAMES.STICKERS);
    if (id) {
      const row = t.rows.filter(r => String(r.sticker_id) === id)[0];
      if (!row) fail_('Stiker tidak ditemukan.');
      t.update(row, changes);
      CacheService.getScriptCache().remove('stickers');
      return { ok: true, sticker: stickerAdminView_(row) };
    }
    if (!changes.name) fail_('Nama stiker wajib diisi.');
    if (!changes.file) fail_('File stiker wajib diisi.');
    // ID acak (bukan nomor urut) supaya ID stiker yang sudah dihapus tidak pernah dipakai ulang
    const row = Object.assign({ active: true }, changes, { sticker_id: 'STK-' + Utilities.getUuid().slice(0, 6).toUpperCase() });
    t.append(row);
    CacheService.getScriptCache().remove('stickers');
    return { ok: true, sticker: stickerAdminView_(row) };
  });
}

function actionStickerDelete_(user, body) {
  requireHostRole_(user);
  const id = String(body.id || '').trim();
  return withLock_(() => {
    const t = table_(SHEET_NAMES.STICKERS);
    const row = t.rows.filter(r => String(r.sticker_id) === id)[0];
    if (!row) fail_('Stiker tidak ditemukan.');
    t.sheet.deleteRow(row._row);
    CacheService.getScriptCache().remove('stickers');
    return { ok: true };
  });
}

// =========================================================================
// 13. INTRO FILM (3 jenis, diatur per host) & MULAI FILM
// =========================================================================
const INTRO_SCOPES = ['movie', 'music', 'all'];

function introView_cfg_(type, row) {
  const builtin = hasKey_(INTRO_TYPES, type);
  const scope = row && INTRO_SCOPES.indexOf(String(row.scope)) !== -1 ? String(row.scope) : (builtin ? 'movie' : 'all');
  return {
    type,
    label: builtin ? INTRO_TYPES[type].label : String((row && row.label) || 'Intro kustom'),
    custom: !builtin,
    scope,
    url: row ? String(row.url || '') : '',
    duration: row ? Number(row.duration) || 0 : 0,
    fixed_duration: false,
    enabled: row ? isTrue_(row.enabled) : true
  };
}

function customIntroRows_(rows) {
  return rows.filter(r => r.type && !hasKey_(INTRO_TYPES, String(r.type)));
}

function actionIntros_(user) {
  requireHostRole_(user);
  const rows = table_(SHEET_NAMES.INTROS).rows.filter(r => r.host_id === user.id);
  const builtin = INTRO_ORDER.map(type => introView_cfg_(type, rows.filter(r => r.type === type)[0]));
  const custom = customIntroRows_(rows).map(r => introView_cfg_(String(r.type), r));
  return { ok: true, intros: builtin.concat(custom) };
}

/** Menyimpan intro bawaan (wait/rating/atmos) atau intro kustom (type kosong = buat baru). */
function actionSaveIntro_(user, body) {
  requireHostRole_(user);
  const type = String(body.type || '');
  const builtin = hasKey_(INTRO_TYPES, type);
  const isNew = type === '' || type === 'new';
  if (!builtin && !isNew && !/^X[A-Z0-9]{6}$/.test(type)) fail_('Jenis intro tidak dikenal.');

  const url = cleanUrl_(body.url, 'Link intro', { relative: true });
  if (!builtin && !url) fail_('Link intro wajib diisi.');
  let duration = 0;
  if (url) {
    duration = Number(body.duration);
    if (!Number.isInteger(duration) || duration < 1 || duration > 600) {
      fail_('Durasi intro harus bilangan bulat 1-600 detik.');
    }
  }
  const label = String(body.label || '').trim().slice(0, 40);
  if (!builtin && !label) fail_('Nama intro wajib diisi.');
  const scopeInput = String(body.scope || '');
  const enabled = body.enabled !== false;

  return withLock_(() => {
    const t = table_(SHEET_NAMES.INTROS);
    const mine = t.rows.filter(r => r.host_id === user.id);
    let id = type;
    let row = mine.filter(r => r.type === type)[0];
    if (isNew) {
      if (customIntroRows_(mine).length >= LIMITS.INTRO_CUSTOM_MAX) {
        fail_('Maksimal ' + LIMITS.INTRO_CUSTOM_MAX + ' intro kustom.');
      }
      id = 'X' + Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
      row = undefined;
    } else if (!builtin && !row) {
      fail_('Intro tidak ditemukan.');
    }

    const data = { url, duration: url ? duration : '', enabled, updated_at: Date.now() };
    if (!builtin) data.label = label;
    if (INTRO_SCOPES.indexOf(scopeInput) !== -1) data.scope = scopeInput;
    if (row) t.update(row, data);
    else t.append(Object.assign({ intro_id: 'INT-' + Utilities.getUuid().slice(0, 8).toUpperCase(), host_id: user.id, type: id }, data));
    return { ok: true, intro: introView_cfg_(id, Object.assign({}, row || {}, data)) };
  });
}

function actionDeleteIntro_(user, body) {
  requireHostRole_(user);
  const type = String(body.type || '');
  if (hasKey_(INTRO_TYPES, type) || !/^X[A-Z0-9]{6}$/.test(type)) fail_('Hanya intro kustom yang bisa dihapus.');
  return withLock_(() => {
    const t = table_(SHEET_NAMES.INTROS);
    const row = t.rows.filter(r => r.host_id === user.id && r.type === type)[0];
    if (!row) fail_('Intro tidak ditemukan.');
    t.sheet.deleteRow(row._row);
    return { ok: true };
  });
}

/** Menyusun antrean intro dari jenis yang dicentang host. Jenis yang belum diatur dilewati. */
function buildIntroQueue_(hostId, types) {
  const rows = table_(SHEET_NAMES.INTROS).rows.filter(r => r.host_id === hostId);
  const order = INTRO_ORDER.concat(customIntroRows_(rows).map(r => String(r.type)));
  const queue = [];
  const skipped = [];
  order.forEach(type => {
    if (types.indexOf(type) === -1) return;
    const row = rows.filter(r => r.type === type)[0];
    const label = introView_cfg_(type, row).label;
    const duration = Math.min(600, Math.max(0, Number(row && row.duration) || 0));
    const url = row ? String(row.url || '') : '';
    if (!url || !duration) {
      skipped.push(label);
      return;
    }
    queue.push({ type, label, url, video_type: detectType_(url), duration });
  });
  return { queue, skipped };
}

/**
 * Host memulai film dari awal. Intro yang dicentang diputar berurutan di semua perangkat
 * (mengacu pada jam server), lalu film otomatis jalan tepat setelah intro terakhir selesai.
 */
function actionStartFilm_(user, body) {
  requireHostRole_(user);
  const types = Array.isArray(body.intros) ? body.intros.map(String) : [];
  const countdown = Math.min(LIMITS.COUNTDOWN_MAX_S, Math.max(0, Number(body.countdown) || 0)) * 1000;
  const built = buildIntroQueue_(user.id, types);
  const total = built.queue.reduce((sum, seg) => sum + seg.duration, 0) * 1000;

  const result = mutateStudio_(user, normalizeCode_(body.room_code), row => {
    const start = Date.now() + countdown;
    const changes = {
      is_playing: true,
      current_time: 0,
      intro_queue: built.queue.length ? JSON.stringify(built.queue) : '',
      intro_start: built.queue.length ? start : 0,
      // Film mulai tepat saat intro selesai
      updated_at: start + total
    };
    // Room musik: boleh memulai dari lagu tertentu (mis. lagu pertama)
    if (row.kind === 'music' && body.track_index !== undefined) {
      const tracks = parseTracks_(row.playlist);
      const index = Number(body.track_index);
      if (Number.isInteger(index) && tracks[index]) {
        Object.assign(changes, trackMedia_(tracks[index]), { track_index: index });
      }
    }
    return changes;
  });
  result.skipped = built.skipped;
  return result;
}

function actionSetSubtitle_(user, body) {
  const url = cleanUrl_(body.subtitle_url, 'Link subtitle', { relative: true });
  return mutateStudio_(user, normalizeCode_(body.room_code), () => ({ subtitle_url: url }));
}

// =========================================================================
// 14. ROUTER
// =========================================================================
function doGet() {
  return jsonResponse({ ok: true, service: 'NobarStudio API' });
}

function doPost(e) {
  const receivedAt = Date.now();
  try {
    const body = JSON.parse(e.postData.contents);

    // Jika PROXY_SECRET diisi, hanya server proxy yang boleh memanggil API ini
    const secret = PropertiesService.getScriptProperties().getProperty('PROXY_SECRET');
    if (secret && body.proxy_secret !== secret) {
      return jsonResponse({ ok: false, code: 'BAD_PROXY', error: 'PROXY_SECRET tidak cocok.' });
    }

    const publicActions = { register: actionRegister_, login: actionLogin_, logout: actionLogout_ };
    const userActions = {
      me: user => ({ ok: true, user }),
      home: actionHome_,
      stickers: () => ({ ok: true, stickers: stickers_() }),
      join_room: actionJoinRoom_,
      create_room: actionCreateRoom_,
      sync: actionSync_,
      control: actionControl_,
      change_media: actionChangeMedia_,
      close_room: actionCloseRoom_,
      kick: actionKick_,
      leave_room: actionLeaveRoom_,
      send_chat: actionSendChat_,
      start_film: actionStartFilm_,
      set_subtitle: actionSetSubtitle_,
      update_profile: actionUpdateProfile_,
      change_password: actionChangePassword_,
      host_rooms: actionHostRooms_,
      set_room_status: actionSetRoomStatus_,
      update_room: actionUpdateRoom_,
      delete_room: actionDeleteRoom_,
      edit_room: actionEditRoom_,
      set_member_kicked: actionSetMemberKicked_,
      catalog_list: actionCatalogList_,
      catalog_save: actionCatalogSave_,
      catalog_delete: actionCatalogDelete_,
      sticker_list: actionStickerList_,
      sticker_save: actionStickerSave_,
      sticker_delete: actionStickerDelete_,
      intros: actionIntros_,
      save_intro: actionSaveIntro_,
      delete_intro: actionDeleteIntro_,
      playlist_list: actionPlaylistList_,
      playlist_save: actionPlaylistSave_,
      playlist_delete: actionPlaylistDelete_,
      room_track: actionRoomTrack_,
      room_playlist: actionRoomPlaylist_,
      room_playlist_save: actionRoomPlaylistSave_
    };

    const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
    if (has(publicActions, body.action)) return jsonResponse(publicActions[body.action](body));
    if (has(userActions, body.action)) {
      const user = requireUser_(body.token);
      const result = userActions[body.action](user, body);
      // Dipakai klien untuk menyamakan jam (metode 4 timestamp seperti NTP)
      if (body.action === 'sync') result.receivedAt = receivedAt;
      return jsonResponse(result);
    }
    return jsonResponse({ ok: false, error: 'Aksi tidak dikenali.' });
  } catch (err) {
    if (!err.expose) console.error(err && err.stack ? err.stack : err);
    return jsonResponse({
      ok: false,
      code: err.code,
      error: err.expose ? err.message : 'Terjadi kesalahan di server. Cek log Apps Script.'
    });
  }
}