// Dashboard host: pengelola stiker (fitur sama dengan pengelola katalog).
import { createManager } from './manager.js';
import { el, stickerSource } from './utils.js';

function thumb(sticker) {
  const img = el('img', { alt: sticker.name, loading: 'lazy', referrerpolicy: 'no-referrer' });
  const box = el('div', { class: 'sticker-thumb' }, img);
  img.addEventListener('error', () => box.replaceChildren(el('span', { text: '⚠', title: 'Gambar tidak bisa dimuat' })));
  img.src = stickerSource(sticker);
  return box;
}

export const stickerManager = createManager({
  singular: 'stiker',
  plural: 'stiker',
  listAction: 'sticker_list', listKey: 'stickers',
  saveAction: 'sticker_save', saveKey: 'sticker',
  deleteAction: 'sticker_delete',
  hint: 'Format gambar: PNG, JPG, GIF (animasi), WEBP, atau SVG. Disarankan persegi dan di bawah 300 KB.',
  defaults: { active: true },
  searchText: s => `${s.name} ${s.file}`,
  describe: s => ({
    thumb: thumb(s),
    title: s.name,
    lines: [s.file.length > 46 ? `${s.file.slice(0, 43)}…` : s.file],
    badges: [/\.gif(\?|#|$)/i.test(s.file) && 'GIF animasi', /^https:/i.test(s.file) ? 'Link' : 'File website', !s.active && 'Nonaktif']
  }),
  fields: [
    { name: 'name', label: 'Nama stiker', required: true, maxlength: 30, full: true, placeholder: 'Tepuk Tangan' },
    {
      name: 'file', label: 'File gambar', required: true, full: true, maxlength: 600, placeholder: 'tepuk.gif atau https://…/tepuk.png',
      hint: 'Nama file di folder assets/stickers/ atau link https. Harus berakhiran .png, .jpg, .jpeg, .gif, .webp, atau .svg.'
    },
    { name: 'active', label: 'Aktif (muncul di daftar stiker chat)', type: 'checkbox' }
  ]
});
