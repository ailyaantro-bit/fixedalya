// Pengelola data generik (daftar + tambah + edit + hapus + aktif/nonaktif).
// Dipakai bersama oleh pengelola katalog film dan pengelola stiker.
import { api } from './api.js';
import { confirmAction, openFormDialog, toggleSwitch } from './dialogs.js';
import { el, toast } from './utils.js';

/**
 * config: {
 *   singular, plural        nama barang untuk teks (mis. "film", "film")
 *   listAction, listKey     aksi API daftar & nama properti hasilnya
 *   saveAction, saveKey     aksi API simpan & nama properti data yang dikirim
 *   deleteAction            aksi API hapus (mengirim { id })
 *   fields                  spesifikasi formulir (lihat dialogs.js)
 *   describe(item)          -> { thumb: Node, title, lines: [teks], badges: [teks] }
 *   searchText(item)        -> teks untuk pencarian
 *   defaults                nilai awal formulir "Tambah"
 *   hint                    teks bantuan di atas daftar
 *   validate(payload, items) (opsional) lempar Error untuk membatalkan simpan
 *   extraActions(item, reload) (opsional) -> [Node] tombol tambahan pada kartu
 * }
 */
export function createManager(config) {
  let container = null;
  let items = [];
  let query = '';

  async function load(silent) {
    try {
      const data = await api(config.listAction);
      items = data[config.listKey];
      render();
    } catch (err) {
      if (!silent) toast(err.message, 'error');
      if (!items.length) container?.replaceChildren(el('div', { class: 'empty', text: err.message }));
    }
  }

  async function save(payload) {
    config.validate?.(payload, items);
    await api(config.saveAction, { [config.saveKey]: payload });
    await load(true);
  }

  function openEditor(item) {
    openFormDialog({
      title: item ? `Edit ${config.singular}` : `Tambah ${config.singular}`,
      fields: config.fields,
      values: item || config.defaults || {},
      onSubmit: async data => {
        await save(item ? { ...data, id: item.id } : data);
        toast(item ? 'Perubahan disimpan.' : `${capitalize(config.singular)} ditambahkan.`);
      }
    });
  }

  async function toggleActive(item, input) {
    input.disabled = true;
    try {
      await save({ id: item.id, active: input.checked });
    } catch (err) {
      input.checked = !input.checked;
      toast(err.message, 'error');
    } finally {
      input.disabled = false;
    }
  }

  async function remove(item) {
    const { title } = config.describe(item);
    if (!await confirmAction(`Hapus ${config.singular} "${title}" secara permanen?`, { title: `Hapus ${config.singular}?`, confirmLabel: 'Hapus' })) return;
    try {
      await api(config.deleteAction, { id: item.id });
      toast(`${capitalize(config.singular)} dihapus.`);
      await load(true);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function card(item) {
    const info = config.describe(item);
    return el('article', { class: `manage-card${item.active ? '' : ' inactive'}` },
      info.thumb,
      el('div', { class: 'manage-info' },
        el('strong', { text: info.title }),
        ...info.lines.filter(Boolean).map(line => el('span', { text: line })),
        el('div', { class: 'badges' }, ...info.badges.filter(Boolean).map(b => el('span', { class: 'badge-pill', text: b })))),
      el('div', { class: 'manage-actions' },
        toggleSwitch(item.active, 'Aktif', input => toggleActive(item, input)),
        ...(config.extraActions ? config.extraActions(item, () => load(true)) : []),
        el('button', { class: 'btn btn-sm', type: 'button', text: 'Edit', onclick: () => openEditor(item) }),
        el('button', { class: 'btn btn-sm btn-danger', type: 'button', text: 'Hapus', onclick: () => remove(item) })));
  }

  function render() {
    if (!container) return;
    const q = query.trim().toLowerCase();
    const shown = q ? items.filter(i => config.searchText(i).toLowerCase().includes(q)) : items;
    const search = el('input', { class: 'input input-sm manage-search', type: 'search', placeholder: `Cari ${config.singular}…`, 'aria-label': `Cari ${config.singular}` });
    search.value = query;
    search.addEventListener('input', () => {
      query = search.value;
      render();
      const again = container.querySelector('.manage-search');
      again.focus();
      again.setSelectionRange(query.length, query.length);
    });

    container.replaceChildren(
      el('div', { class: 'manage-toolbar' },
        el('div', {},
          el('h2', { text: `${capitalize(config.plural)} (${items.length})` }),
          config.hint && el('p', { class: 'muted', text: config.hint })),
        search,
        el('button', { class: 'btn btn-primary', type: 'button', text: `+ Tambah ${config.singular}`, onclick: () => openEditor(null) })),
      shown.length
        ? el('div', { class: 'manage-grid' }, ...shown.map(card))
        : el('div', { class: 'empty', text: items.length ? `Tidak ada ${config.singular} yang cocok.` : `Belum ada ${config.singular}. Klik "+ Tambah ${config.singular}".` }));
  }

  return {
    show(target) {
      container = target;
      query = '';
      container.replaceChildren(el('p', { class: 'muted', text: 'Memuat…' }));
      return load(false);
    },
    stop() { container = null; }
  };
}

const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
