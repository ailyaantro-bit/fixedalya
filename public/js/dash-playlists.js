// Dashboard host: pengelola playlist untuk room musik (nama, poster, daftar & urutan lagu).
import { api } from './api.js';
import { poster } from './catalog.js';
import { createManager } from './manager.js';
import { trackCover, trackEditor } from './tracks.js';
import { el, toast, withBusy } from './utils.js';

const ASSET_HINT = 'Link gambar https atau path assets/… milik website ini.';

/** Dialog besar untuk mengatur lagu: ubah urutan, edit link MP3 / cover album, tambah, hapus. Disimpan sekali. */
function openTracksDialog(playlist, reload) {
  const dialog = el('dialog', { class: 'dialog dialog-wide' });
  let draft = playlist.tracks;
  let dirty = false;
  const dirtyNote = el('small', { class: 'muted', text: 'Belum ada perubahan.' });

  const editor = trackEditor({
    tracks: playlist.tracks,
    onChange: async next => {
      draft = next;
      dirty = true;
      dirtyNote.textContent = '● Ada perubahan yang belum disimpan.';
    }
  });

  const save = el('button', { class: 'btn btn-primary', type: 'button', text: 'Simpan playlist' });
  save.addEventListener('click', () => withBusy(save, 'Menyimpan…', async () => {
    try {
      await api('playlist_save', { playlist: { id: playlist.id, tracks: draft } });
      toast('Playlist disimpan.');
      dirty = false;
      dialog.close();
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }));

  dialog.append(
    el('h3', { text: `🎵 ${playlist.name}` }),
    el('p', { class: 'muted', text: 'Urutan di sini menjadi urutan putar. Link lagu bisa YouTube atau file MP3/MP4 langsung; cover album bisa diganti dengan link gambar apa pun.' }),
    editor.node,
    el('div', { class: 'dialog-actions' },
      dirtyNote,
      el('button', { class: 'btn', type: 'button', text: 'Tutup', onclick: () => dialog.close() }),
      save));
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}

export const playlistManager = createManager({
  singular: 'playlist',
  plural: 'playlist musik',
  listAction: 'playlist_list', listKey: 'playlists',
  saveAction: 'playlist_save', saveKey: 'playlist',
  deleteAction: 'playlist_delete',
  hint: 'Playlist aktif tampil di beranda (tab Musik). Buat room musik dari tombol "+ Buat Room" atau dari kartu playlist. Lagu bisa ditambah, dihapus, dan diurutkan ulang juga saat room sedang berjalan.',
  defaults: { active: true },
  searchText: p => `${p.name} ${p.description} ${p.tracks.map(t => `${t.title} ${t.artist}`).join(' ')}`,
  describe: p => ({
    thumb: poster(p.name, p.poster || (p.tracks[0] && trackCover(p.tracks[0])), 'manage-thumb'),
    title: p.name,
    lines: [`${p.tracks.length} lagu`, p.description],
    badges: [!p.active && 'Nonaktif', !p.tracks.length && 'Belum ada lagu']
  }),
  extraActions: (item, reload) => [
    el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '🎵 Kelola lagu', onclick: () => openTracksDialog(item, reload) })
  ],
  fields: [
    { name: 'name', label: 'Nama playlist / room musik', required: true, maxlength: 60, full: true, placeholder: 'Lo-fi Malam Minggu' },
    { name: 'description', label: 'Deskripsi', type: 'textarea', maxlength: 300, full: true },
    { name: 'poster', label: 'Poster playlist (link gambar)', full: true, placeholder: 'https://…/poster.jpg', hint: `${ASSET_HINT} Kosongkan untuk memakai cover lagu pertama.` },
    { name: 'active', label: 'Tampilkan di beranda', type: 'checkbox' }
  ]
});
