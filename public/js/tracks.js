// Komponen lagu bersama: form tambah/edit lagu dan editor daftar lagu (dipakai di dashboard dan di dalam room).
import { poster } from './catalog.js';
import { openFormDialog } from './dialogs.js';
import { confirmAction } from './modal.js';
import { el, toast } from './utils.js';

const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)(?:$|[?#])/i;

export const MAX_TRACKS = 40;

export const youTubeVideoId = url =>
  (String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || [])[1] || '';

export function guessKind(url) {
  if (youTubeVideoId(url) || /(youtube\.com|youtu\.be)\//i.test(url)) return 'youtube';
  return AUDIO_EXT.test(url) ? 'audio' : 'video';
}

export const KIND_LABEL = { youtube: '▶ YouTube', audio: '🎧 Audio (MP3)', video: '🎞 Video (MP4)' };

/** Cover lagu; lagu YouTube tanpa cover memakai thumbnail video. */
export function trackCover(track) {
  if (track.cover) return track.cover;
  const id = track.kind === 'youtube' || /youtu/i.test(track.url || '') ? youTubeVideoId(track.url || '') : '';
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
}

/** Judul/penyanyi/cover otomatis dari YouTube (oEmbed). Gagal = null, pengguna mengisi manual. */
export async function fetchYouTubeInfo(url) {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return { title: data.title || '', artist: (data.author_name || '').replace(/ - Topic$/, ''), cover: data.thumbnail_url || '' };
  } catch {
    return null;
  }
}

const newId = () => `T${Math.random().toString(36).slice(2, 9)}`;

const TRACK_FIELDS = [
  { name: 'url', label: 'Link lagu', type: 'url', required: true, full: true, placeholder: 'https://youtu.be/… atau https://…/lagu.mp3',
    hint: 'Link YouTube, atau link langsung ke file MP3 / M4A / MP4. Untuk YouTube, judul & cover diisi otomatis bila dikosongkan.' },
  { name: 'title', label: 'Judul lagu', maxlength: 100, full: true, placeholder: 'Kosongkan untuk YouTube: diisi otomatis' },
  { name: 'artist', label: 'Penyanyi / artis', maxlength: 80 },
  { name: 'album', label: 'Album', maxlength: 80 },
  { name: 'cover', label: 'Link cover album', type: 'url', full: true, placeholder: 'https://…/cover.jpg',
    hint: 'Link gambar mana pun (JPG/PNG/WebP). Kosongkan untuk memakai thumbnail YouTube / cover bawaan.' }
];

/** Dialog tambah / edit satu lagu. onSubmit(track) dijalankan setelah valid. */
export function openTrackForm({ track = null, onSubmit }) {
  openFormDialog({
    title: track ? 'Edit lagu' : 'Tambah lagu',
    fields: TRACK_FIELDS,
    values: track || {},
    submitLabel: track ? 'Simpan' : 'Tambah',
    onSubmit: async data => {
      const url = data.url;
      let { title, artist, cover } = data;
      if (!title && guessKind(url) === 'youtube') {
        const info = await fetchYouTubeInfo(url);
        if (info) { title = info.title; artist = artist || info.artist; cover = cover || info.cover; }
      }
      if (!title) throw new Error('Judul lagu wajib diisi (judul otomatis hanya tersedia untuk link YouTube).');
      await onSubmit({ id: track?.id || newId(), title, artist, album: data.album, url, cover, kind: guessKind(url) });
    }
  });
}

/** Dialog tempel banyak link sekaligus (satu link per baris). */
export function openBulkForm({ room = Infinity, onSubmit }) {
  openFormDialog({
    title: 'Tambah banyak lagu',
    intro: 'Tempel satu link per baris. Format opsional: "link | judul | penyanyi". Judul YouTube diisi otomatis.',
    fields: [{ name: 'lines', label: 'Daftar link', type: 'textarea', required: true, full: true, maxlength: 6000 }],
    submitLabel: 'Tambahkan',
    onSubmit: async data => {
      const lines = data.lines.split('\n').map(l => l.trim()).filter(Boolean).slice(0, room);
      if (!lines.length) throw new Error('Tempel minimal satu link.');
      const added = [];
      for (const line of lines) {
        const [url, title = '', artist = ''] = line.split('|').map(part => part.trim());
        if (!/^https?:\/\/\S+$/i.test(url)) throw new Error(`Link tidak valid: ${url.slice(0, 60)}`);
        const track = { id: newId(), title, artist, album: '', url, cover: '', kind: guessKind(url) };
        if (!track.title && track.kind === 'youtube') Object.assign(track, await fetchYouTubeInfo(url) || {});
        if (!track.title) track.title = decodeURIComponent(url.split('?')[0].split('/').pop() || 'Lagu').replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ') || 'Lagu';
        added.push(track);
      }
      await onSubmit(added);
    }
  });
}

/**
 * Daftar lagu yang bisa diedit: urut naik/turun, edit, hapus, tambah.
 * onChange(tracks) dipanggil dengan daftar baru; boleh async (lempar error untuk membatalkan).
 * current = id lagu yang sedang diputar (opsional, hanya untuk tanda).
 */
export function trackEditor({ tracks, onChange, current = '', onPlay = null }) {
  const root = el('div', { class: 'track-editor' });
  let list = tracks.map(t => ({ ...t }));
  let currentId = current;
  let busy = false;

  async function commit(next) {
    if (busy) return;
    busy = true;
    root.classList.add('busy');
    try {
      await onChange(next);
      list = next;
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
      root.classList.remove('busy');
      render();
    }
  }

  function move(index, delta) {
    const next = list.slice();
    const to = index + delta;
    if (to < 0 || to >= next.length) return;
    [next[index], next[to]] = [next[to], next[index]];
    commit(next);
  }

  function row(track, index) {
    const playing = track.id === currentId;
    return el('li', { class: `track-row${playing ? ' current' : ''}` },
      el('span', { class: 'track-no', text: playing ? '▶' : String(index + 1) }),
      poster(track.title, trackCover(track), 'track-thumb'),
      el('div', { class: 'track-info' },
        el('strong', { text: track.title }),
        el('span', { text: [track.artist, track.album].filter(Boolean).join(' • ') || '—' }),
        el('small', { text: KIND_LABEL[track.kind] || KIND_LABEL.audio })),
      el('div', { class: 'track-actions' },
        onPlay && el('button', { class: 'icon-btn', type: 'button', title: 'Putar lagu ini', 'aria-label': `Putar ${track.title}`, text: '▶', onclick: () => onPlay(track, index) }),
        el('button', { class: 'icon-btn', type: 'button', title: 'Naikkan', 'aria-label': 'Naikkan', text: '▲', disabled: index === 0 ? '' : null, onclick: () => move(index, -1) }),
        el('button', { class: 'icon-btn', type: 'button', title: 'Turunkan', 'aria-label': 'Turunkan', text: '▼', disabled: index === list.length - 1 ? '' : null, onclick: () => move(index, 1) }),
        el('button', { class: 'icon-btn', type: 'button', title: 'Edit lagu', 'aria-label': `Edit ${track.title}`, text: '✎',
          onclick: () => openTrackForm({ track, onSubmit: async updated => {
            await onChange(list.map(t => (t.id === track.id ? updated : t)));
            list = list.map(t => (t.id === track.id ? updated : t));
            render();
          } }) }),
        el('button', { class: 'icon-btn danger', type: 'button', title: 'Hapus lagu', 'aria-label': `Hapus ${track.title}`, text: '🗑',
          onclick: async () => {
            const last = list.length === 1;
            if (!await confirmAction(`Hapus "${track.title}" dari playlist?${last ? ' Ini lagu terakhir.' : ''}`, { title: 'Hapus lagu?', confirmLabel: 'Hapus' })) return;
            commit(list.filter(t => t.id !== track.id));
          } })));
  }

  function render() {
    root.replaceChildren(
      el('div', { class: 'track-toolbar' },
        el('strong', { text: `${list.length} lagu` }),
        el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '+ Tambah lagu', disabled: list.length >= MAX_TRACKS ? '' : null,
          onclick: () => openTrackForm({ onSubmit: async track => {
            const next = [...list, track];
            await onChange(next);
            list = next;
            render();
          } }) }),
        el('button', { class: 'btn btn-sm', type: 'button', text: '+ Banyak sekaligus', disabled: list.length >= MAX_TRACKS ? '' : null,
          onclick: () => openBulkForm({ room: MAX_TRACKS - list.length, onSubmit: async added => {
            const next = [...list, ...added];
            await onChange(next);
            list = next;
            render();
          } }) })),
      list.length
        ? el('ol', { class: 'track-list' }, ...list.map(row))
        : el('div', { class: 'empty', text: 'Playlist masih kosong. Tambahkan lagu dari YouTube atau link MP3/MP4.' }),
      list.length >= MAX_TRACKS && el('p', { class: 'muted', text: `Batas ${MAX_TRACKS} lagu per playlist tercapai.` }));
  }

  render();
  return {
    node: root,
    setTracks(next, currentTrackId = currentId) {
      list = next.map(t => ({ ...t }));
      currentId = currentTrackId;
      render();
    },
    get tracks() { return list; }
  };
}
