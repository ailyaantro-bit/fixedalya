// Dialog formulir generik untuk dashboard (tambah / edit data).
import { el, showError, withBusy } from './utils.js';

/**
 * fields: [{ name, label, type: text|url|number|textarea|select|checkbox, required, full, hint,
 *            placeholder, maxlength, min, max, step, pattern, options: [[value, label]] }]
 * onSubmit(data) dijalankan saat Simpan; lempar error untuk menampilkan pesan di dalam dialog.
 */
export function openFormDialog({ title, intro = '', fields, values = {}, submitLabel = 'Simpan', onSubmit }) {
  const dialog = el('dialog', { class: 'dialog dialog-form' });
  const error = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const controls = {};
  const wrappers = {};

  const rows = fields.map(field => {
    const value = values[field.name] ?? field.default ?? '';
    let control;
    if (field.type === 'textarea') {
      control = el('textarea', { class: 'input', rows: '3', maxlength: field.maxlength });
      control.value = value;
    } else if (field.type === 'select') {
      control = el('select', { class: 'input' },
        ...field.options.map(([v, label]) => el('option', { value: v, text: label })));
      control.value = value;
    } else if (field.type === 'checkbox') {
      control = el('input', { type: 'checkbox' });
      control.checked = Boolean(value);
    } else {
      control = el('input', {
        class: 'input', type: field.type || 'text', maxlength: field.maxlength, placeholder: field.placeholder,
        min: field.min, max: field.max, step: field.step, pattern: field.pattern, autocomplete: 'off'
      });
      control.value = value;
    }
    if (field.required) control.required = true;
    controls[field.name] = control;

    const row = field.type === 'checkbox'
      ? el('label', { class: 'check form-full' }, control, field.label)
      : el('label', { class: `field${field.full ? ' form-full' : ''}` }, field.label, control,
        field.hint && el('small', { class: 'field-hint', text: field.hint }));
    wrappers[field.name] = row;
    return row;
  });

  // Kolom bersyarat: visibleWhen { field, equals } menampilkan kolom hanya jika kolom lain bernilai tertentu
  for (const field of fields.filter(f => f.visibleWhen)) {
    const { field: dependsOn, equals } = field.visibleWhen;
    const refresh = () => {
      const visible = controls[dependsOn].value === equals;
      wrappers[field.name].hidden = !visible;
      controls[field.name].required = visible && Boolean(field.required);
    };
    controls[dependsOn].addEventListener('change', refresh);
    refresh();
  }

  const form = el('form', {},
    el('h3', { text: title }),
    intro && el('p', { class: 'muted', text: intro }),
    el('div', { class: 'form-grid' }, ...rows),
    error,
    el('div', { class: 'dialog-actions' },
      el('button', { class: 'btn', type: 'button', text: 'Batal', onclick: () => dialog.close() }),
      el('button', { class: 'btn btn-primary', text: submitLabel })));
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    showError(error);
    const data = {};
    for (const field of fields) {
      const control = controls[field.name];
      data[field.name] = field.type === 'checkbox' ? control.checked : control.value.trim();
    }
    await withBusy(event.submitter, 'Menyimpan…', async () => {
      try {
        await onSubmit(data);
        dialog.close();
      } catch (err) {
        showError(error, err.message);
      }
    });
  });

  dialog.showModal();
  const first = fields.findIndex(f => f.type !== 'checkbox');
  if (first !== -1) controls[fields[first].name].focus();
}

// Konfirmasi memakai pop up NobarStudio (bukan window.confirm). Panggil dengan await.
export { alertDialog, confirmAction, copyDialog } from './modal.js';

export const toggleSwitch = (checked, label, onChange) => {
  const input = el('input', { type: 'checkbox' });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input));
  return el('label', { class: 'switch' }, input, el('span', { class: 'switch-track' }), el('span', { text: label }));
};

