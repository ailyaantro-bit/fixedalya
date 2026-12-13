// Dashboard host: pengelola katalog film.
import { createManager } from './manager.js';
import { poster } from './catalog.js';

const HERO_MAX = 3;
const VIDEO_HINT = 'Link http(s) langsung ke file video, atau link YouTube.';
const ASSET_HINT = 'Link https atau path assets/… milik website ini.';

export const catalogManager = createManager({
  singular: 'film',
  plural: 'film',
  listAction: 'catalog_list', listKey: 'movies',
  saveAction: 'catalog_save', saveKey: 'movie',
  deleteAction: 'catalog_delete',
  hint: `Perubahan tampil di katalog semua pengguna dalam ±1 menit. Film nonaktif disembunyikan dari katalog. Slider banner beranda: centang "Slider banner" pada maksimal ${HERO_MAX} film.`,
  validate: (payload, items) => {
    if (payload.featured !== true) return;
    const others = items.filter(m => m.featured && m.id !== payload.id).length;
    if (others >= HERO_MAX) throw new Error(`Slider banner penuh (maksimal ${HERO_MAX} film). Matikan slider pada film lain dulu.`);
  },
  defaults: { active: true, video_type: '' },
  searchText: m => `${m.title} ${m.category} ${m.year}`,
  describe: m => ({
    thumb: poster(m.title, m.poster, 'manage-thumb'),
    title: m.title,
    lines: [
      [m.category, m.year || '', m.duration].filter(Boolean).join(' • '),
      m.video_type === 'youtube' ? 'YouTube' : 'File video'
    ],
    badges: [m.featured && '⭐ Slider banner', m.imdb_score !== '' && `IMDb ${Number(m.imdb_score).toFixed(1)}`, m.subtitle_url && 'CC Subtitle', !m.active && 'Nonaktif']
  }),
  fields: [
    { name: 'title', label: 'Judul', required: true, maxlength: 100, full: true },
    { name: 'category', label: 'Genre', maxlength: 30, placeholder: 'Animasi' },
    { name: 'year', label: 'Tahun', type: 'number', min: 1888, max: 2100, step: 1, placeholder: '2024' },
    { name: 'imdb_score', label: 'Skor IMDb (0–10)', type: 'number', min: 0, max: 10, step: 0.1, placeholder: '7.4' },
    { name: 'duration', label: 'Durasi (mm:ss)', placeholder: '12:14', pattern: '\\d{1,2}(:\\d{2}){1,2}' },
    { name: 'description', label: 'Deskripsi', type: 'textarea', maxlength: 600, full: true },
    { name: 'video_url', label: 'Link video', type: 'url', required: true, full: true, placeholder: 'https://…/film.mp4', hint: VIDEO_HINT },
    { name: 'video_type', label: 'Tipe video', type: 'select', options: [['', 'Otomatis'], ['mp4', 'File video (MP4/WebM)'], ['youtube', 'YouTube']] },
    { name: 'subtitle_url', label: 'Link subtitle (.srt / .vtt)', full: true, placeholder: 'https://…/film.vtt', hint: ASSET_HINT },
    { name: 'poster', label: 'Link poster', full: true, placeholder: 'https://…/poster.jpg', hint: ASSET_HINT },
    { name: 'backdrop', label: 'Link backdrop banner (opsional)', full: true, hint: ASSET_HINT },
    { name: 'active', label: 'Tampilkan di katalog', type: 'checkbox' },
    { name: 'featured', label: `Tampilkan di slider banner beranda (maks. ${HERO_MAX} film)`, type: 'checkbox' }
  ]
});
