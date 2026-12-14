// Pop up konfirmasi / pemberitahuan milik NobarStudio (pengganti window.alert, confirm, dan prompt bawaan browser).
// Berdiri sendiri (tanpa import) supaya bisa dipakai dari modul mana pun.

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

const ICONS = { info: 'ℹ️', success: '✅', warning: '⚠️', error: '⛔', question: '❓', copy: '📋' };

/** Dasar semua pop up: dialog modal dengan ikon, judul, isi, dan tombol. Mengembalikan Promise<nilai tombol>. */
function popup({ icon = 'info', title, message, body = null, buttons, initialFocus = 0, dismissValue = false }) {
  return new Promise(resolve => {
    const dialog = h('dialog', { class: 'dialog dialog-alert', 'aria-labelledby': 'alertTitle' });
    let result = dismissValue;
    const actions = h('div', { class: 'dialog-actions' },
      ...buttons.map(b => h('button', {
        class: `btn ${b.primary ? 'btn-primary' : ''} ${b.danger ? 'btn-danger-solid' : ''}`.trim(),
        type: 'button', text: b.label,
        onclick: () => { result = b.value; dialog.close(); }
      })));
    dialog.append(h('div', { class: `alert-box ${icon}` },
      h('div', { class: 'alert-icon', 'aria-hidden': 'true', text: ICONS[icon] || ICONS.info }),
      h('div', { class: 'alert-content' },
        h('h3', { id: 'alertTitle', text: title }),
        message && h('p', { text: message }),
        body)),
      actions);
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    document.body.append(dialog);
    dialog.showModal();
    actions.querySelectorAll('button')[initialFocus]?.focus();
  });
}

/** Pengganti window.confirm. Selalu dipakai dengan await. */
export function confirmAction(message, { title = 'Konfirmasi', confirmLabel = 'Ya, lanjutkan', cancelLabel = 'Batal', danger = true } = {}) {
  return popup({
    icon: 'question', title, message,
    buttons: [
      { label: cancelLabel, value: false },
      { label: confirmLabel, value: true, primary: !danger, danger }
    ],
    initialFocus: 0
  });
}

/** Pengganti window.alert. */
export function alertDialog(message, { title = 'Pemberitahuan', type = 'info', buttonLabel = 'Mengerti' } = {}) {
  return popup({ icon: type, title, message, buttons: [{ label: buttonLabel, value: true, primary: true }], dismissValue: true });
}

/** Pengganti window.prompt('Salin teks ini:'): menampilkan teks terpilih dengan tombol salin. */
export function copyDialog(text, { title = 'Salin teks ini' } = {}) {
  const box = h('input', { class: 'input', readonly: '', value: text, 'aria-label': title });
  box.addEventListener('focus', () => box.select());
  return popup({
    icon: 'copy', title, body: box,
    message: 'Browser tidak mengizinkan penyalinan otomatis. Tekan Ctrl+C (atau tahan lalu pilih Salin).',
    buttons: [{ label: 'Selesai', value: true, primary: true }], dismissValue: true
  });
}
