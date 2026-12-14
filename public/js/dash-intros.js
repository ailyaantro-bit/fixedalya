// Dashboard host: intro bawaan (3) + intro kustom tak terbatas (maks. 12) untuk film maupun room musik.
import { api } from './api.js';
import { confirmAction } from './modal.js';
import { el, showError, toast, withBusy } from './utils.js';

const COPY = {
  wait: { icon: '⏳', title: 'Intro 1 — Menunggu penonton', text: 'Diputar saat host menunggu penonton berkumpul. Link dan durasi bebas Anda tentukan.' },
  rating: { icon: '🔞', title: 'Intro 2 — Rating film', text: 'Pemutaran klasifikasi/rating film. Link dan durasi bebas Anda tentukan.' },
  atmos: { icon: '🔊', title: 'Intro 3 — Dolby Atmos', text: 'Pemutaran logo/demo Dolby Atmos. Gunakan file dan durasi yang berbeda dari intro rating.' }
};
const SCOPES = [['movie', '🎬 Room film saja'], ['music', '🎵 Room musik saja'], ['all', '🎬🎵 Film & musik']];
const CUSTOM_MAX = 12;

let container = null;

function introCard(intro, reload) {
  const custom = Boolean(intro.custom);
  const copy = COPY[intro.type] || { icon: '🎞', title: intro.label || 'Intro kustom', text: 'Intro buatan Anda sendiri, bisa dipakai di room film maupun room musik.' };

  const label = el('input', { class: 'input', maxlength: '40', placeholder: 'Mis. Pembuka Playlist Santai', autocomplete: 'off' });
  label.value = intro.label || '';
  const scope = el('select', { class: 'input' }, ...SCOPES.map(([v, text]) => el('option', { value: v, text })));
  scope.value = intro.scope || (custom ? 'all' : 'movie');
  const url = el('input', { class: 'input', placeholder: 'https://…/intro.mp4 atau assets/intros/intro.mp4', maxlength: '600', autocomplete: 'off' });
  url.value = intro.url || '';
  const duration = el('input', { class: 'input', type: 'number', min: '1', max: '600', step: '1', placeholder: 'detik' });
  duration.value = intro.duration || '';
  const enabled = el('input', { type: 'checkbox' });
  enabled.checked = intro.enabled;
  const error = el('div', { class: 'alert', role: 'alert', hidden: '' });

  const form = el('form', { class: 'panel intro-card' },
    el('h3', { text: custom ? `${copy.icon} ${intro.label || 'Intro kustom baru'}` : `${copy.icon} ${copy.title}` }),
    el('p', { class: 'muted', text: copy.text }),
    el('div', { class: 'form-grid' },
      custom && el('label', { class: 'field form-full' }, 'Nama intro', label),
      el('label', { class: 'field form-full' }, 'Link file video / audio', url,
        el('small', { class: 'field-hint', text: 'File video (MP4/WebM), audio (MP3), atau link YouTube.' + (custom ? '' : ' Kosongkan lalu simpan untuk menghapus intro ini.') })),
      el('label', { class: 'field' }, 'Durasi (detik, 1–600)', duration),
      el('label', { class: 'field' }, 'Dipakai di', scope)),
    el('label', { class: 'check' }, enabled, 'Dicentang otomatis di ruang nonton'),
    error,
    el('div', { class: 'intro-actions' },
      el('button', { class: 'btn btn-primary btn-sm', text: 'Simpan' }),
      custom && intro.type && el('button', {
        class: 'btn btn-danger btn-sm', type: 'button', text: 'Hapus intro',
        onclick: async () => {
          if (!await confirmAction(`Hapus intro "${intro.label}"?`, { title: 'Hapus intro?', confirmLabel: 'Hapus' })) return;
          try {
            await api('delete_intro', { type: intro.type });
            toast('Intro dihapus.');
            reload();
          } catch (err) {
            toast(err.message, 'error');
          }
        }
      })));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    showError(error);
    await withBusy(event.submitter, 'Menyimpan…', async () => {
      try {
        const result = await api('save_intro', {
          type: intro.type || 'new',
          label: label.value.trim(),
          scope: scope.value,
          url: url.value.trim(),
          duration: duration.value,
          enabled: enabled.checked
        });
        toast(result.intro.url || custom ? 'Intro disimpan.' : 'Intro dihapus.');
        if (custom) reload();
        else {
          url.value = result.intro.url || '';
          duration.value = result.intro.duration || '';
        }
      } catch (err) {
        showError(error, err.message);
      }
    });
  });
  return form;
}

async function load(target) {
  try {
    const { intros } = await api('intros');
    if (container !== target) return;
    const reload = () => load(target);
    const customCount = intros.filter(i => i.custom).length;
    const grid = el('div', { class: 'intro-grid' }, ...intros.map(i => introCard(i, reload)));

    const add = el('button', {
      class: 'btn btn-primary', type: 'button', text: '+ Tambah intro kustom',
      disabled: customCount >= CUSTOM_MAX ? '' : null,
      onclick: () => {
        // Kartu kosong di paling bawah; tersimpan sebagai intro baru saat "Simpan" ditekan
        grid.append(introCard({ type: '', custom: true, label: '', scope: 'all', url: '', duration: '', enabled: true }, reload));
        grid.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
        grid.lastElementChild.querySelector('input').focus();
      }
    });

    container.replaceChildren(
      el('div', { class: 'manage-toolbar' },
        el('div', {},
          el('h2', { text: `Intro (${intros.length})` }),
          el('p', { class: 'muted', text: 'Di ruang nonton, centang intro yang ingin diputar lalu tekan "Mulai". Intro diputar berurutan di semua perangkat, lalu film/lagu mulai otomatis. Intro kustom bisa dibatasi untuk room film atau room musik. Pengaturan ini milik akun Anda sendiri.' })),
        add),
      grid);
  } catch (err) {
    container?.replaceChildren(el('div', { class: 'empty', text: err.message }));
  }
}

export const introsManager = {
  async show(target) {
    container = target;
    container.replaceChildren(el('p', { class: 'muted', text: 'Memuat…' }));
    await load(target);
  },
  stop() { container = null; }
};
