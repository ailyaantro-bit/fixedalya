// Halaman setelah login: katalog ala Netflix, daftar room, dan dialog gabung/buat room.
import { api } from './api.js';
import { writeRoute } from './route.js';
import { $, el, showError, toast, withBusy } from './utils.js';
import { trackCover } from './tracks.js';

const REFRESH_MS = 30000;

let user = null;
let movies = [];
let rooms = [];
let playlists = [];
let homeTab = 'film'; // 'film' | 'music'
let onEnterRoom = () => {};
let refreshTimer = null;
let joinRoomId = '';

export const getMovies = () => movies;

/** Parameter URL beranda: kata kunci, tab musik, dan film yang dibuka. */
const routeState = (extra = {}) => ({ q: $('searchInput').value.trim(), home: homeTab === 'music' ? 'music' : '', ...extra });

export function initCatalog(options) {
  onEnterRoom = options.onEnterRoom;

  let searchTimer;
  $('searchInput').addEventListener('input', () => {
    renderHome();
    // Simpan kata kunci di URL (?q=) tanpa menambah riwayat browser
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => writeRoute(routeState(), { replace: true }), 400);
  });
  document.querySelectorAll('[data-home-tab]').forEach(button => {
    button.addEventListener('click', () => {
      setHomeTab(button.dataset.homeTab);
      writeRoute(routeState(), { replace: true });
    });
  });
  $('btnRefreshMusic').addEventListener('click', e => withBusy(e.currentTarget, 'Memuat…', refresh));
  $('createKind').addEventListener('change', updateCreateKind);
  $('movieDialog').addEventListener('close', () => {
    // Hanya saat masih di halaman katalog (dialog juga ditutup otomatis saat pindah halaman)
    if (!$('catalogView').hidden) writeRoute(routeState(), { replace: true });
  });
  $('btnRefresh').addEventListener('click', e => withBusy(e.currentTarget, 'Memuat…', refresh));
  $('btnOpenJoin').addEventListener('click', () => openJoin());
  $('btnOpenCreate').addEventListener('click', () => openCreate());
  $('createMovie').addEventListener('change', () => {
    $('createCustom').hidden = $('createMovie').value !== '';
  });
  $('joinForm').addEventListener('submit', submitJoin);
  $('createForm').addEventListener('submit', submitCreate);

  document.querySelectorAll('dialog:not(#consentDialog)').forEach(dialog => {
    dialog.addEventListener('click', event => {
      // Klik pada backdrop atau tombol "Batal" menutup dialog
      if (event.target === dialog || event.target.closest('[data-close]')) dialog.close();
    });
  });
}

export async function showCatalog(currentUser) {
  user = currentUser;
  $('catalogView').hidden = false;

  if (!movies.length) $('shelves').replaceChildren(el('div', { class: 'shelf' }, el('p', { class: 'muted', text: 'Memuat katalog…' })));
  await refresh();
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => { if (!document.hidden) refresh(true); }, REFRESH_MS);
}

/** Mengisi kolom pencarian dari URL (?q=). Hasil digambar saat data katalog sudah ada. */
export function applySearch(query) {
  $('searchInput').value = query || '';
  if (movies.length || playlists.length) renderHome();
}

/** Beralih antara tab Film dan Musik di beranda. */
export function setHomeTab(tab) {
  homeTab = tab === 'music' ? 'music' : 'film';
  document.querySelector('.home-tabs').dataset.active = homeTab;
  document.querySelectorAll('[data-home-tab]').forEach(b => {
    const on = b.dataset.homeTab === homeTab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  $('filmSection').hidden = homeTab !== 'film';
  $('musicSection').hidden = homeTab !== 'music';
  $('searchInput').placeholder = homeTab === 'music' ? 'Cari playlist atau lagu…' : 'Cari judul atau genre…';
  if (homeTab === 'film') {
    renderHero();
  } else {
    stopHeroTimer();
  }
  renderHome();
}

/** Membuka detail film dari URL (?movie=ID). */
export function openMovieById(id) {
  const movie = movies.find(m => m.id === id);
  if (movie) openMovie(movie);
  else toast('Film dari link tersebut tidak ditemukan.', 'error');
}

export function hideCatalog() {
  clearInterval(refreshTimer);
  stopHeroTimer();
  $('catalogView').hidden = true;
  document.querySelectorAll('dialog[open]:not(#consentDialog)').forEach(d => d.close());
}

export function resetCatalog() {
  hideCatalog();
  user = null;
  movies = [];
  rooms = [];
  playlists = [];
  $('searchInput').value = '';
}

async function refresh(silent = false) {
  try {
    const data = await api('home');
    if (!user) return;
    const changed = JSON.stringify(movies) !== JSON.stringify(data.movies);
    const changedPlaylists = JSON.stringify(playlists) !== JSON.stringify(data.playlists || []);
    movies = data.movies;
    playlists = data.playlists || [];
    rooms = data.rooms;
    renderRooms();
    // Hindari me-render ulang rak (posisi scroll hilang) bila katalog tidak berubah
    if (changed || changedPlaylists || silent !== true) {
      if (homeTab === 'film') renderHero();
      renderHome();
    }
  } catch (err) {
    if (silent !== true) toast(err.message, 'error');
  }
}

/* ---------- Komponen ---------- */
export function poster(title, src, className = '') {
  const hue = [...title].reduce((sum, ch) => sum + ch.charCodeAt(0) * 7, 0) % 360;
  const node = el('div', { class: `poster ${className}`, style: `--hue:${hue}` },
    el('span', { class: 'poster-title', text: title }));
  if (/^(https?:\/\/|assets\/)/.test(src || '')) {
    const img = el('img', { class: 'poster-img', alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.remove());
    img.src = src;
    node.append(img);
  }
  return node;
}

function metaLine(movie, full = false) {
  return el('div', { class: 'meta' },
    movie.imdb_score && el('span', { class: 'imdb' }, el('b', { text: 'IMDb' }), `${movie.imdb_score.toFixed(1)}`),
    movie.year && el('span', { text: String(movie.year) }),
    full && movie.duration && el('span', { text: movie.duration }),
    full && el('span', { text: movie.category }));
}

function movieCard(movie) {
  return el('button', { class: 'movie-card', type: 'button', onclick: () => openMovie(movie) },
    poster(movie.title, movie.poster),
    el('strong', { text: movie.title }),
    metaLine(movie));
}

const HERO_MAX = 5;      // maksimal film pada slider banner
const HERO_DELAY = 6500; // jeda pindah otomatis (ms)
let heroIndex = 0;
let heroTimer = null;

const heroMovies = () => {
  const picked = movies.filter(m => m.featured).slice(0, HERO_MAX);
  return picked.length ? picked : movies.slice(0, 1);
};

function heroSlide(movie, index, total) {
  return el('div', {
    class: 'hero-slide', role: 'group', 'aria-roledescription': 'slide',
    'aria-label': `${index + 1} dari ${total}: ${movie.title}`
  },
    poster(movie.title, movie.backdrop || movie.poster, 'hero-art'),
    el('div', { class: 'hero-body' },
      el('h1', { text: movie.title }),
      metaLine(movie, true),
      el('p', { text: movie.description }),
      el('div', { class: 'hero-actions' },
        user.role === 'host'
          ? el('button', { class: 'btn btn-light', type: 'button', text: '▶ Buat Room', onclick: () => openCreate(movie.id) })
          : el('button', { class: 'btn btn-light', type: 'button', text: '🎟 Masukkan Kode', onclick: () => openJoin() }),
        el('button', { class: 'btn', type: 'button', text: 'ⓘ Detail', onclick: () => openMovie(movie) }))));
}

function stopHeroTimer() {
  clearInterval(heroTimer);
  heroTimer = null;
}

function startHeroTimer(count) {
  stopHeroTimer();
  if (count < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  heroTimer = setInterval(() => {
    if (!document.hidden && !$('hero').hidden && !$('hero').matches(':hover, :focus-within')) showHeroSlide(heroIndex + 1);
  }, HERO_DELAY);
}

function showHeroSlide(index) {
  const hero = $('hero');
  const track = hero.querySelector('.hero-track');
  if (!track) return;
  const count = track.children.length;
  heroIndex = (index + count) % count;
  track.style.transform = `translateX(-${heroIndex * 100}%)`;
  [...track.children].forEach((slide, i) => slide.setAttribute('aria-hidden', String(i !== heroIndex)));
  hero.querySelectorAll('.hero-dot').forEach((dot, i) => {
    dot.classList.toggle('active', i === heroIndex);
    dot.setAttribute('aria-current', String(i === heroIndex));
  });
}

function renderHero() {
  const list = heroMovies();
  $('hero').hidden = !list.length || Boolean($('searchInput').value.trim());
  if (!list.length) return stopHeroTimer();

  heroIndex = Math.min(heroIndex, list.length - 1);
  const track = el('div', { class: 'hero-track' }, ...list.map((movie, i) => heroSlide(movie, i, list.length)));
  const children = [track];

  if (list.length > 1) {
    children.push(
      el('button', { class: 'hero-nav hero-prev', type: 'button', 'aria-label': 'Film sebelumnya', text: '‹', onclick: () => { showHeroSlide(heroIndex - 1); startHeroTimer(list.length); } }),
      el('button', { class: 'hero-nav hero-next', type: 'button', 'aria-label': 'Film berikutnya', text: '›', onclick: () => { showHeroSlide(heroIndex + 1); startHeroTimer(list.length); } }),
      el('div', { class: 'hero-dots' }, ...list.map((movie, i) =>
        el('button', { class: 'hero-dot', type: 'button', 'aria-label': `Tampilkan ${movie.title}`, onclick: () => { showHeroSlide(i); startHeroTimer(list.length); } }))));
  }
  $('hero').replaceChildren(...children);
  showHeroSlide(heroIndex);
  startHeroTimer(list.length);
  enableHeroSwipe($('hero'), list.length);
}

/** Geser jari / mouse ke kiri-kanan untuk pindah slide. */
function enableHeroSwipe(hero, count) {
  if (count < 2) return;
  let startX = 0;
  let startY = 0;
  let active = false;
  hero.onpointerdown = event => {
    if (event.target.closest('button')) return;
    active = true;
    startX = event.clientX;
    startY = event.clientY;
  };
  hero.onpointerup = event => {
    if (!active) return;
    active = false;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      showHeroSlide(heroIndex + (dx < 0 ? 1 : -1));
      startHeroTimer(count);
    }
  };
  hero.onpointercancel = () => { active = false; };
}

function shelf(title, list, layout = 'shelf-row') {
  return el('section', { class: 'shelf' },
    el('h2', { text: title }),
    el('div', { class: layout }, ...list.map(movieCard)));
}

const renderHome = () => (homeTab === 'music' ? renderPlaylists() : renderShelves());

function renderShelves() {
  const query = $('searchInput').value.trim().toLowerCase();
  $('hero').hidden = Boolean(query) || !movies.length;
  if ($('hero').hidden) stopHeroTimer(); else if (!heroTimer) startHeroTimer(heroMovies().length);
  $('roomsSection').hidden = Boolean(query);

  if (!movies.length) {
    const hint = user?.role === 'host'
      ? 'Katalog masih kosong. Tambahkan film lewat menu Dashboard Host › Katalog Film.'
      : 'Katalog masih kosong. Host belum menambahkan film.';
    $('shelves').replaceChildren(el('div', { class: 'shelf' }, el('div', { class: 'empty', text: hint })));
    return;
  }
  if (query) {
    const found = movies.filter(m => `${m.title} ${m.category}`.toLowerCase().includes(query));
    $('shelves').replaceChildren(found.length
      ? shelf(`Hasil pencarian (${found.length})`, found, 'shelf-grid')
      : el('div', { class: 'shelf' }, el('div', { class: 'empty', text: 'Tidak ada film yang cocok.' })));
    return;
  }

  const sections = [shelf('Semua Film', movies)];
  const top = movies.filter(m => m.imdb_score).sort((a, b) => b.imdb_score - a.imdb_score);
  if (top.length > 1) sections.push(shelf('Skor IMDb Tertinggi', top.slice(0, 10)));
  const categories = [...new Set(movies.map(m => m.category))];
  if (categories.length > 1) {
    categories.forEach(c => sections.push(shelf(c, movies.filter(m => m.category === c))));
  }
  $('shelves').replaceChildren(...sections);
}

function roomCard(room) {
  const music = room.kind === 'music';
  const button = room.mine
    ? el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: 'Buka', onclick: () => join(room.room_code).catch(err => toast(err.message, 'error')) })
    : el('button', { class: 'btn btn-sm', type: 'button', text: '🔒 Masuk', onclick: () => openJoin(room) });
  return el('article', { class: 'room-card' },
    poster(room.movie_title, room.poster),
    el('div', { class: 'room-info' },
      el('strong', { text: room.room_name }),
      el('span', { text: `${music ? '🎵' : '🎬'} ${room.movie_title}` }),
      el('span', { text: room.mine ? `Room Anda • ${room.room_code}` : `Host: ${room.host_name}` }),
      el('span', { class: 'live', text: `● ${room.viewers} online` })),
    button);
}

function renderRooms() {
  const isHost = user.role === 'host';
  const fill = (target, list, empty) => target.replaceChildren(...(list.length ? list.map(roomCard) : [el('div', { class: 'empty', text: empty })]));
  fill($('roomsList'), rooms.filter(r => r.kind !== 'music'), isHost
    ? 'Belum ada room film aktif. Klik "+ Buat Room" untuk memulai.'
    : 'Belum ada room film yang tayang. Kalau sudah punya kode dari host, klik "Masukkan Kode".');
  fill($('musicRoomsList'), rooms.filter(r => r.kind === 'music'), isHost
    ? 'Belum ada room musik aktif. Buat playlist di Dashboard Host, lalu klik "+ Buat Room" › Room Musik.'
    : 'Belum ada room musik yang aktif. Kalau sudah punya kode dari host, klik "Masukkan Kode".');
}

/* ---------- Tab Musik: playlist ---------- */
function playlistCard(playlist) {
  return el('button', { class: 'movie-card playlist-card', type: 'button', onclick: () => openPlaylist(playlist) },
    poster(playlist.name, playlist.poster || (playlist.tracks[0] && trackCover(playlist.tracks[0]))),
    el('strong', { text: playlist.name }),
    el('div', { class: 'meta' }, el('span', { text: `${playlist.count} lagu` }), playlist.mine && el('span', { text: 'Milik Anda' })));
}

function renderPlaylists() {
  const query = $('searchInput').value.trim().toLowerCase();
  $('musicRoomsSection').hidden = Boolean(query);
  const matches = p => `${p.name} ${p.description} ${p.host_name} ${p.tracks.map(t => `${t.title} ${t.artist} ${t.album || ''}`).join(' ')}`.toLowerCase().includes(query);
  const list = query ? playlists.filter(matches) : playlists;

  if (!list.length) {
    const hint = query ? 'Tidak ada playlist yang cocok.'
      : user.role === 'host' ? 'Belum ada playlist. Buat di Dashboard Host › Playlist Musik.' : 'Belum ada playlist musik. Host belum menambahkannya.';
    $('playlistShelves').replaceChildren(el('div', { class: 'shelf' }, el('div', { class: 'empty', text: hint })));
    return;
  }
  const sections = [el('section', { class: 'shelf' },
    el('h2', { text: query ? `Hasil pencarian (${list.length})` : 'Playlist Musik' }),
    el('div', { class: query ? 'shelf-grid' : 'shelf-row' }, ...list.map(playlistCard)))];
  const mine = list.filter(p => p.mine);
  if (!query && user.role === 'host' && mine.length && mine.length !== list.length) {
    sections.push(el('section', { class: 'shelf' }, el('h2', { text: 'Playlist Saya' }), el('div', { class: 'shelf-row' }, ...mine.map(playlistCard))));
  }
  $('playlistShelves').replaceChildren(...sections);
}

function openPlaylist(playlist) {
  const dialog = $('movieDialog');
  const live = rooms.filter(r => r.kind === 'music');
  dialog.replaceChildren(el('div', { class: 'movie-detail' },
    poster(playlist.name, playlist.poster || (playlist.tracks[0] && trackCover(playlist.tracks[0]))),
    el('div', { class: 'movie-detail-body' },
      el('h3', { text: `🎵 ${playlist.name}` }),
      el('div', { class: 'meta' }, el('span', { text: `${playlist.count} lagu` }), el('span', { text: `Host: ${playlist.host_name}` })),
      playlist.description && el('p', { text: playlist.description }),
      el('ol', { class: 'playlist-preview' }, ...playlist.tracks.slice(0, 12).map(t =>
        el('li', {}, el('strong', { text: t.title }), t.artist && el('span', { text: ` — ${t.artist}` })))),
      playlist.count > 12 && el('p', { class: 'muted', text: `…dan ${playlist.count - 12} lagu lainnya` }),
      el('div', { class: 'movie-actions' },
        playlist.mine && el('button', { class: 'btn btn-primary', type: 'button', text: '▶ Buat Room Musik', onclick: () => { dialog.close(); openCreate(undefined, 'music', playlist.id); } }),
        !playlist.mine && user.role !== 'host' && el('button', { class: 'btn btn-primary', type: 'button', text: '🎟 Masukkan Kode Host', onclick: () => { dialog.close(); openJoin(); } }),
        el('button', { class: 'btn', type: 'button', text: 'Tutup', 'data-close': '' })),
      live.length ? el('div', { class: 'movie-rooms' }, el('h4', { text: 'Room musik yang sedang aktif' }), ...live.slice(0, 4).map(roomCard)) : null)));
  dialog.showModal();
}

function openMovie(movie) {
  writeRoute(routeState({ movie: movie.id }), { replace: true });
  const dialog = $('movieDialog');
  const showing = rooms.filter(r => r.movie_title === movie.title);
  dialog.replaceChildren(el('div', { class: 'movie-detail' },
    poster(movie.title, movie.poster),
    el('div', { class: 'movie-detail-body' },
      el('h3', { text: movie.title }),
      metaLine(movie, true),
      el('p', { text: movie.description || 'Belum ada deskripsi.' }),
      el('div', { class: 'movie-actions' },
        user.role === 'host' && el('button', { class: 'btn btn-primary', type: 'button', text: '▶ Buat Room Film Ini', onclick: () => { dialog.close(); openCreate(movie.id); } }),
        user.role !== 'host' && el('button', { class: 'btn btn-primary', type: 'button', text: '🎟 Masukkan Kode Host', onclick: () => { dialog.close(); openJoin(); } }),
        el('button', { class: 'btn', type: 'button', text: 'Tutup', 'data-close': '' })),
      el('div', { class: 'movie-rooms' },
        el('h4', { text: showing.length ? 'Sedang tayang di room' : 'Belum ada room yang menayangkan film ini.' }),
        ...showing.map(roomCard)))));
  dialog.showModal();
}

/* ---------- Gabung & buat room ---------- */
export function openJoin(room = null, prefill = '') {
  document.querySelectorAll('dialog[open]:not(#consentDialog)').forEach(d => d.close());
  joinRoomId = room?.room_id || '';
  $('joinTitle').textContent = room ? room.room_name : 'Gabung Room';
  $('joinHint').textContent = room
    ? `Minta kode room ini kepada ${room.host_name}.`
    : 'Masukkan kode yang diberikan host.';
  $('joinCode').value = prefill;
  showError($('joinError'));
  $('joinDialog').showModal();
}

export async function join(code, roomId = '') {
  const data = await api('join_room', { room_code: code, room_id: roomId });
  onEnterRoom(data.studio);
}

async function submitJoin(event) {
  event.preventDefault();
  showError($('joinError'));
  await withBusy(event.submitter, 'Memeriksa…', async () => {
    try {
      await join($('joinCode').value.trim().toUpperCase(), joinRoomId);
    } catch (err) {
      showError($('joinError'), err.message);
    }
  });
}

/** Mengisi <select> film; nilai kosong berarti link manual. */
export function fillMovieSelect(select, selected) {
  select.replaceChildren(
    ...movies.map(m => el('option', { value: m.id, text: m.title })),
    el('option', { value: '', text: '➕ Link manual (YouTube / MP4)' }));
  if (selected !== undefined) select.value = selected;
}

/** Tampilkan bagian formulir sesuai jenis room (film / musik). */
async function updateCreateKind() {
  const music = $('createKind').value === 'music';
  $('createFilmBlock').hidden = music;
  $('createMusicBlock').hidden = !music;
  if (!music) return;
  const select = $('createPlaylist');
  const hint = $('createPlaylistHint');
  hint.textContent = 'Memuat playlist Anda…';
  try {
    const { playlists: mine } = await api('playlist_list');
    const usable = mine.filter(p => p.tracks.length);
    const wanted = select.dataset.want || select.value;
    select.replaceChildren(...usable.map(p => el('option', { value: p.id, text: `${p.name} (${p.tracks.length} lagu)` })));
    if (wanted && usable.some(p => p.id === wanted)) select.value = wanted;
    delete select.dataset.want;
    hint.textContent = usable.length ? 'Daftar lagu bisa diubah kapan saja, juga saat room berjalan.' : 'Belum ada playlist berisi lagu. Buat dulu di Dashboard Host › Playlist Musik.';
  } catch (err) {
    hint.textContent = err.message;
  }
}

export function openCreate(movieId, kind = 'movie', playlistId = '') {
  fillMovieSelect($('createMovie'), movieId);
  $('createCustom').hidden = $('createMovie').value !== '';
  $('createKind').value = kind;
  $('createPlaylist').dataset.want = playlistId;
  showError($('createError'));
  $('createDialog').showModal();
  updateCreateKind();
}

async function submitCreate(event) {
  event.preventDefault();
  showError($('createError'));
  await withBusy(event.submitter, 'Menyiapkan…', async () => {
    try {
      const music = $('createKind').value === 'music';
      const movieId = $('createMovie').value;
      const data = await api('create_room', music ? {
        kind: 'music',
        room_name: $('createName').value.trim(),
        playlist_id: $('createPlaylist').value,
        is_public: $('createPublic').checked
      } : {
        room_name: $('createName').value.trim(),
        movie_id: movieId,
        movie_title: $('createTitle').value.trim(),
        video_url: movieId ? '' : $('createUrl').value.trim(),
        is_public: $('createPublic').checked
      });
      $('createForm').reset();
      onEnterRoom(data.studio);
    } catch (err) {
      showError($('createError'), err.message);
    }
  });
}
