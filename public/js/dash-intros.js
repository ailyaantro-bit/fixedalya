// Dashboard host: pengaturan 3 intro yang diputar saat film dimulai.
import { api } from './api.js';
import { el, showError, toast, withBusy } from './utils.js';

const COPY = {
  wait: {
    icon: '⏳', title: 'Intro 1 — Menunggu penonton',
    text: 'Diputar saat host menunggu penonton berkumpul. Link dan durasi bebas Anda tentukan.'
  },
  rating: {
    icon: '🔞', title: 'Intro 2 — Rating film',
    text: 'Pemutaran klasifikasi/rating film. Link dan durasi bebas Anda tentukan.'
  },
  atmos: {
    icon: '🔊', title: 'Intro 3 — Dolby Atmos',
    text: 'Pemutaran logo/demo Dolby Atmos. Gunakan file dan durasi yang berbeda dari intro rating.'
  }
};

let container = null;

function introCard(intro) {
  const copy = COPY[intro.type];
  const url = el('input', { class: 'input', placeholder: 'https://…/intro.mp4 atau assets/intros/intro.mp4', maxlength: '600', autocomplete: 'off' });
  url.value = intro.url || '';
  const duration = el('input', { class: 'input', type: 'number', min: '1', max: '600', step: '1', placeholder: 'detik' });
  duration.value = intro.duration || '';
  const enabled = el('input', { type: 'checkbox' });
  enabled.checked = intro.enabled;
  const error = el('div', { class: 'alert', role: 'alert', hidden: '' });

  const form = el('form', { class: 'panel intro-card' },
    el('h3', { text: `${copy.icon} ${copy.title}` }),
    el('p', { class: 'muted', text: copy.text }),
    el('div', { class: 'form-grid' },
      el('label', { class: 'field form-full' }, 'Link file video', url,
        el('small', { class: 'field-hint', text: 'File video (MP4/WebM) atau link YouTube. Kosongkan lalu simpan untuk menghapus intro ini.' })),
      el('label', { class: 'field' }, 'Durasi (detik, 1–600)', duration)),
    el('label', { class: 'check' }, enabled, 'Dicentang otomatis di ruang nonton'),
    error,
    el('button', { class: 'btn btn-primary btn-sm', text: 'Simpan' }));

  form.addEventListener('submit', async event => {
    event.preventDefault();
    showError(error);
    await withBusy(event.submitter, 'Menyimpan…', async () => {
      try {
        const result = await api('save_intro', {
          type: intro.type,
          url: url.value.trim(),
          duration: duration.value,
          enabled: enabled.checked
        });
        url.value = result.intro.url || '';
        duration.value = result.intro.duration || '';
        toast(result.intro.url ? 'Intro disimpan.' : 'Intro dihapus.');
      } catch (err) {
        showError(error, err.message);
      }
    });
  });
  return form;
}

export const introsManager = {
  async show(target) {
    container = target;
    container.replaceChildren(el('p', { class: 'muted', text: 'Memuat…' }));
    try {
      const { intros } = await api('intros');
      if (container !== target) return;
      container.replaceChildren(
        el('div', { class: 'manage-toolbar' },
          el('div', {},
            el('h2', { text: 'Intro film' }),
            el('p', { class: 'muted', text: 'Di ruang nonton, centang intro yang ingin diputar lalu tekan "Mulai Film". Intro diputar berurutan di semua perangkat, lalu film mulai otomatis. Pengaturan ini milik akun Anda sendiri.' }))),
        el('div', { class: 'intro-grid' }, ...intros.map(introCard)));
    } catch (err) {
      container?.replaceChildren(el('div', { class: 'empty', text: err.message }));
    }
  },
  stop() { container = null; }
};