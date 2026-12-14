// Dashboard host: kelola room (aktif/nonaktif) dan siapa saja yang bergabung.
import { api } from './api.js';
import { join, poster } from './catalog.js';
import { confirmAction, openFormDialog, toggleSwitch } from './dialogs.js';
import { copyText, el, formatDate, toast } from './utils.js';

const REFRESH_MS = 15000;

let container = null;
let rooms = [];
let timer = null;
const openMembers = new Set(); // kode room yang daftar anggotanya sedang dibuka

async function load(silent) {
  const target = container;
  try {
    const data = await api('host_rooms');
    if (container !== target) return;
    rooms = data.rooms;
    render();
  } catch (err) {
    if (!silent) toast(err.message, 'error');
    if (container === target && !rooms.length) container.replaceChildren(el('div', { class: 'empty', text: err.message }));
  }
}

/** Menjalankan aksi, lalu memuat ulang daftar. */
async function run(action, payload, success) {
  try {
    await api(action, payload);
    if (success) toast(success);
  } catch (err) {
    toast(err.message, 'error');
  }
  await load(true);
}

function memberRow(room, member) {
  const status = member.kicked ? 'Dikeluarkan' : member.online ? 'Online' : 'Offline';
  const action = member.is_host ? null : el('button', {
    class: `btn btn-sm${member.kicked ? '' : ' btn-danger'}`, type: 'button',
    text: member.kicked ? 'Izinkan lagi' : 'Keluarkan',
    onclick: async () => {
      if (!member.kicked && !await confirmAction(`Keluarkan ${member.name} dari room "${room.room_name}"?`)) return;
      await run('set_member_kicked', { room_code: room.room_code, user_id: member.user_id, kicked: !member.kicked },
        member.kicked ? `${member.name} boleh bergabung lagi.` : `${member.name} dikeluarkan.`);
    }
  });
  return el('li', { class: `member-row${member.kicked ? ' kicked' : ''}` },
    el('span', { class: 'member-avatar', text: member.avatar }),
    el('span', { class: 'member-row-name' }, member.name, member.is_host && el('span', { class: 'host-tag', text: 'HOST' })),
    el('span', { class: `presence ${member.kicked ? 'kicked' : member.online ? 'online' : ''}`, text: `● ${status}` }),
    action);
}

function roomCard(room) {
  const active = room.status === 'active';
  const online = room.members.filter(m => m.online && !m.kicked).length;
  const joined = room.members.filter(m => !m.is_host).length;

  const members = el('details', { class: 'room-members' },
    el('summary', { text: `Anggota (${joined}) • ${online} online` }),
    joined
      ? el('ul', { class: 'member-rows' }, ...room.members.map(m => memberRow(room, m)))
      : el('p', { class: 'muted', text: 'Belum ada yang bergabung. Bagikan kode atau link undangan.' }));
  members.open = openMembers.has(room.room_code);
  members.addEventListener('toggle', () => {
    if (members.open) openMembers.add(room.room_code);
    else openMembers.delete(room.room_code);
  });

  return el('article', { class: `room-manage${active ? '' : ' inactive'}` },
    el('div', { class: 'room-manage-top' },
      poster(room.movie_title, room.poster, 'manage-thumb'),
      el('div', { class: 'manage-info' },
        el('strong', { text: room.room_name }),
        el('span', { text: `🎬 ${room.movie_title}` }),
        el('span', { text: `Dibuat ${formatDate(room.created_at)}` }),
        el('div', { class: 'badges' },
          el('span', { class: `badge-pill ${active ? 'ok' : ''}`, text: active ? '● Aktif' : '○ Nonaktif' }),
          room.locked && el('span', { class: 'badge-pill', text: '🔒 Dikunci' }),
          el('span', { class: 'badge-pill', text: room.is_public ? 'Tampil di daftar' : 'Tersembunyi' }))),
      el('div', { class: 'manage-actions' },
        toggleSwitch(active, 'Aktif', async input => {
          input.disabled = true;
          if (active && !await confirmAction(`Nonaktifkan "${room.room_name}"? Semua penonton akan keluar dari room.`, { title: 'Nonaktifkan room?', confirmLabel: 'Nonaktifkan' })) {
            input.checked = true;
            input.disabled = false;
            return;
          }
          await run('set_room_status', { room_code: room.room_code, active: input.checked },
            input.checked ? 'Room diaktifkan.' : 'Room dinonaktifkan.');
        }),
        active && el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: 'Buka',
          onclick: () => join(room.room_code).catch(err => toast(err.message, 'error')) }))),
    el('div', { class: 'room-tools' },
      el('button', { class: 'code-badge', type: 'button', title: 'Salin kode room', text: room.room_code,
        onclick: () => copyText(room.room_code, 'Kode room disalin.') }),
      el('button', { class: 'btn btn-sm', type: 'button', text: '🔗 Link undangan',
        onclick: () => copyText(`${location.origin}${location.pathname}?join=${room.room_code}`, 'Link undangan disalin.') }),
      el('button', { class: 'btn btn-sm', type: 'button', text: '✎ Ubah nama', onclick: () => rename(room) }),
      el('button', { class: 'btn btn-sm', type: 'button', text: '⚙ Edit / Reset', onclick: () => editRoom(room) }),
      toggleSwitch(room.is_public, 'Tampil di daftar', input => toggle(room, 'is_public', input)),
      toggleSwitch(room.locked, 'Kunci (tolak penonton baru)', input => toggle(room, 'locked', input)),
      el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: 'Hapus',
        onclick: async () => {
          const warning = active ? ' Room masih aktif: semua penonton akan langsung keluar.' : '';
          if (!await confirmAction(`Hapus room "${room.room_name}" beserta daftar anggota dan seluruh percakapannya secara permanen?${warning}`, { title: 'Hapus room?', confirmLabel: 'Hapus' })) return;
          await run('delete_room', { room_code: room.room_code }, 'Room dihapus.');
        } })),
    members);
}

async function toggle(room, field, input) {
  input.disabled = true;
  await run('update_room', { room_code: room.room_code, [field]: input.checked });
}

const MANUAL = '__url__';

/** Ganti film (katalog / link), reset pemutaran, dan/atau hapus isi percakapan sekaligus. */
async function editRoom(room) {
  let movies;
  try {
    movies = (await api('catalog_list')).movies.filter(m => m.active);
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  const whenManual = { field: 'source', equals: MANUAL };
  openFormDialog({
    title: `Edit & reset: ${room.room_name}`,
    intro: `Film sekarang: ${room.movie_title}.`,
    submitLabel: 'Terapkan',
    values: { source: '' },
    fields: [
      {
        name: 'source', label: 'Film', type: 'select', full: true,
        hint: 'Mengganti film otomatis mengembalikan pemutaran ke awal.',
        options: [['', 'Tetap film sekarang'], ...movies.map(m => [m.id, m.title]), [MANUAL, '➕ Link manual (YouTube / MP4)']]
      },
      { name: 'movie_title', label: 'Judul', maxlength: 100, full: true, visibleWhen: whenManual },
      { name: 'video_url', label: 'Link video (MP4 / YouTube)', type: 'url', required: true, full: true, placeholder: 'https://…', visibleWhen: whenManual },
      { name: 'subtitle_url', label: 'Link subtitle .srt / .vtt (opsional)', full: true, visibleWhen: whenManual },
      { name: 'reset_playback', type: 'checkbox', label: 'Reset pemutaran ke awal (jeda di 00:00 dan batalkan intro yang berjalan)' },
      { name: 'clear_chat', type: 'checkbox', label: 'Hapus seluruh isi percakapan (tidak bisa dibatalkan)' }
    ],
    onSubmit: async data => {
      const manual = data.source === MANUAL;
      if (!data.source && !data.reset_playback && !data.clear_chat) {
        throw new Error('Pilih film baru, atau centang reset pemutaran / hapus percakapan.');
      }
      const payload = { room_code: room.room_code, reset_playback: data.reset_playback, clear_chat: data.clear_chat };
      if (manual) Object.assign(payload, { video_url: data.video_url, movie_title: data.movie_title, subtitle_url: data.subtitle_url });
      else if (data.source) payload.movie_id = data.source;
      await api('edit_room', payload);
      toast('Room diperbarui.');
      await load(true);
    }
  });
}

function rename(room) {
  openFormDialog({
    title: 'Ubah nama room',
    fields: [{ name: 'room_name', label: 'Nama room', required: true, maxlength: 60, full: true }],
    values: { room_name: room.room_name },
    onSubmit: async data => {
      await api('update_room', { room_code: room.room_code, room_name: data.room_name });
      toast('Nama room diperbarui.');
      await load(true);
    }
  });
}

function render() {
  if (!container) return;
  const activeCount = rooms.filter(r => r.status === 'active').length;
  container.replaceChildren(
    el('div', { class: 'manage-toolbar' },
      el('div', {},
        el('h2', { text: `Room saya (${rooms.length})` }),
        el('p', { class: 'muted', text: `${activeCount} aktif. Room nonaktif tidak bisa dimasuki siapa pun sampai Anda mengaktifkannya lagi. Daftar anggota diperbarui otomatis.` })),
      el('button', { class: 'btn btn-sm', type: 'button', text: '↻ Segarkan', onclick: () => load(false) })),
    rooms.length
      ? el('div', { class: 'room-manage-list' }, ...rooms.map(roomCard))
      : el('div', { class: 'empty', text: 'Belum ada room. Klik "+ Buat Room" di bagian atas untuk memulai.' }));
}

export const roomsManager = {
  show(target) {
    container = target;
    rooms = [];
    container.replaceChildren(el('p', { class: 'muted', text: 'Memuat…' }));
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden && container && !document.querySelector('dialog[open]')) load(true); }, REFRESH_MS);
    return load(false);
  },
  stop() {
    clearInterval(timer);
    container = null;
  }
};
