// Panel "Playlist" di ruang nonton room musik.
// Penonton: melihat lagu sebelumnya, yang sedang diputar (dengan progres), dan berikutnya.
// Host: ditambah kontrol untuk memilih lagu, mengurutkan, mengedit, menambah, dan menghapus saat room berjalan.
import { api } from './api.js';
import { poster } from './catalog.js';
import { openBulkForm, openTrackForm, trackCover } from './tracks.js';
import { confirmAction } from './modal.js';
import { $, el, formatTime, toast } from './utils.js';

let handlers = null;   // { selectTrack(index), saveTracks(tracks) }
let full = null;       // daftar lengkap (dengan link) khusus host
let signature = '';
let refs = null;       // elemen yang diperbarui tiap detik (progres lagu yang sedang diputar)
let loading = false;

export function initPlaylist(options) {
  handlers = options;
}

export function resetPlaylist() {
  full = null;
  signature = '';
  refs = null;
  loading = false;
  $('playlistBody').replaceChildren();
}

/** Host mengambil daftar lengkap (dengan link) dari server. */
async function loadFull(code) {
  if (loading) return;
  loading = true;
  try {
    ({ tracks: full } = await api('room_playlist', { room_code: code }));
    signature = '';
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    loading = false;
  }
}

const statusOf = (index, current) => (index < current ? 'Sebelumnya' : index === current ? 'Sedang diputar' : index === current + 1 ? 'Berikutnya' : 'Setelahnya');

function trackRow(track, index, state) {
  const { current, isHost, playing } = state;
  const status = index === current ? (playing ? '▶ Sedang diputar' : '⏸ Dijeda') : statusOf(index, current);
  const bar = el('i', {});
  bar.style.width = index < current ? '100%' : '0%';
  const time = index === current ? el('small', { class: 'track-time', text: '00:00 / 00:00' }) : null;
  if (index === current) refs = { bar, time };

  const fullTrack = full?.find(t => t.id === track.id);
  const actions = isHost && fullTrack ? el('div', { class: 'track-actions' },
    el('button', { class: 'icon-btn', type: 'button', title: 'Putar sekarang', 'aria-label': `Putar ${track.title}`, text: '▶', onclick: () => handlers.selectTrack(index) }),
    el('button', { class: 'icon-btn', type: 'button', title: 'Naikkan', 'aria-label': 'Naikkan', text: '▲', disabled: index === 0 ? '' : null, onclick: () => move(index, -1) }),
    el('button', { class: 'icon-btn', type: 'button', title: 'Turunkan', 'aria-label': 'Turunkan', text: '▼', disabled: index === full.length - 1 ? '' : null, onclick: () => move(index, 1) }),
    el('button', { class: 'icon-btn', type: 'button', title: 'Edit lagu', 'aria-label': `Edit ${track.title}`, text: '✎', onclick: () => edit(fullTrack) }),
    el('button', { class: 'icon-btn danger', type: 'button', title: 'Hapus lagu', 'aria-label': `Hapus ${track.title}`, text: '🗑', onclick: () => remove(fullTrack) })) : null;

  return el('li', { class: `track-row ${index < current ? 'done' : index === current ? 'current' : 'next'}` },
    el('span', { class: 'track-no', text: index === current ? '♪' : String(index + 1) }),
    poster(track.title, trackCover(track), 'track-thumb'),
    el('div', { class: 'track-info' },
      el('strong', { text: track.title }),
      el('span', { text: [track.artist, track.album].filter(Boolean).join(' • ') || '—' }),
      el('small', { class: 'track-status', text: status }),
      el('div', { class: 'track-progress' }, bar),
      time),
    actions);
}

async function persist(next, success) {
  try {
    await handlers.saveTracks(next);
    full = next;
    signature = '';
    if (success) toast(success);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function move(index, delta) {
  const next = full.slice();
  const to = index + delta;
  if (to < 0 || to >= next.length) return;
  [next[index], next[to]] = [next[to], next[index]];
  persist(next);
}

function edit(track) {
  openTrackForm({ track, onSubmit: async updated => {
    await handlers.saveTracks(full.map(t => (t.id === track.id ? updated : t)));
    full = full.map(t => (t.id === track.id ? updated : t));
    signature = '';
    toast('Lagu diperbarui.');
  } });
}

async function remove(track) {
  if (full.length === 1) return toast('Playlist minimal berisi 1 lagu. Tambahkan lagu lain dulu sebelum menghapus ini.', 'error');
  if (!await confirmAction(`Hapus "${track.title}" dari playlist?`, { title: 'Hapus lagu?', confirmLabel: 'Hapus' })) return;
  persist(full.filter(t => t.id !== track.id), 'Lagu dihapus dari playlist.');
}

function add() {
  openTrackForm({ onSubmit: async track => {
    const next = [...full, track];
    await handlers.saveTracks(next);
    full = next;
    signature = '';
    toast('Lagu ditambahkan ke playlist.');
  } });
}

function addMany() {
  openBulkForm({ room: 40 - full.length, onSubmit: async added => {
    const next = [...full, ...added];
    await handlers.saveTracks(next);
    full = next;
    signature = '';
    toast(`${added.length} lagu ditambahkan.`);
  } });
}

/**
 * Menggambar ulang hanya bila daftar / lagu aktif berubah; selain itu hanya memperbarui progres.
 * progress = { position, duration, playing }.
 */
export function renderPlaylist(studio, { isHost, progress }) {
  const tracks = studio.playlist || [];
  const current = Math.min(studio.track_index || 0, Math.max(0, tracks.length - 1));
  if (isHost && !full && !loading) loadFull(studio.room_code);

  const sig = JSON.stringify([tracks, current, isHost, Boolean(full), progress.playing]);
  if (sig !== signature) {
    signature = sig;
    const state = { current, isHost, playing: progress.playing };
    refs = null;
    const prev = tracks.slice(0, current);
    const after = tracks.slice(current + 1);
    const section = (title, list, offset) => list.length && el('section', { class: 'playlist-section' },
      el('h4', { text: `${title} (${list.length})` }),
      el('ol', { class: 'track-list' }, ...list.map((t, i) => trackRow(t, offset + i, state))));

    $('playlistBody').replaceChildren(
      el('div', { class: 'playlist-head' },
        el('strong', { text: `Lagu ${current + 1} dari ${tracks.length}` }),
        el('small', { text: after.length ? `${after.length} lagu lagi setelah ini` : 'Ini lagu terakhir' }),
        isHost && full && el('div', { class: 'playlist-tools' },
          el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '+ Tambah lagu', disabled: full.length >= 40 ? '' : null, onclick: add }),
          el('button', { class: 'btn btn-sm', type: 'button', text: '+ Banyak', disabled: full.length >= 40 ? '' : null, onclick: addMany }))),
      section('Sedang diputar', tracks.slice(current, current + 1), current) || '',
      section('Selanjutnya', after, current + 1) || '',
      section('Sebelumnya', prev, 0) || '');
  }

  if (refs && progress.duration) {
    refs.bar.style.width = `${Math.min(100, (progress.position / progress.duration) * 100)}%`;
    refs.time.textContent = `${formatTime(progress.position)} / ${formatTime(progress.duration)}`;
  } else if (refs) {
    refs.time.textContent = formatTime(progress.position);
  }
}
