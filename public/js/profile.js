// Halaman profil (semua user): ganti nama, emoticon, dan password.
import { api } from './api.js';
import { $, AVATARS, el, formatDate, showError, toast, withBusy } from './utils.js';

let user = null;
let selected = '';
let onUserChange = () => {};

export function initProfile(options) {
  onUserChange = options.onUserChange;

  $('profileForm').addEventListener('submit', async event => {
    event.preventDefault();
    showError($('profileError'));
    await withBusy(event.submitter, 'Menyimpan…', async () => {
      try {
        const result = await api('update_profile', { display_name: $('profileNameInput').value.trim(), avatar: selected });
        onUserChange(result.user);
        showProfile(result.user);
        toast('Profil diperbarui.');
      } catch (err) {
        showError($('profileError'), err.message);
      }
    });
  });

  $('passwordForm').addEventListener('submit', async event => {
    event.preventDefault();
    showError($('passwordError'));
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    await withBusy(event.submitter, 'Memproses…', async () => {
      try {
        await api('change_password', data);
        form.reset();
        toast('Password berhasil diganti.');
      } catch (err) {
        showError($('passwordError'), err.message);
      }
    });
  });
}

function paintPicker() {
  $('profileAvatar').textContent = selected;
  $('avatarPicker').replaceChildren(...AVATARS.map(emoji => {
    const active = emoji === selected;
    return el('button', {
      type: 'button', class: `avatar-option${active ? ' active' : ''}`, role: 'radio',
      'aria-checked': String(active), 'aria-label': `Emoticon ${emoji}`, text: emoji,
      onclick: () => { selected = emoji; paintPicker(); }
    });
  }));
}

export function showProfile(currentUser) {
  user = currentUser;
  selected = AVATARS.includes(user.avatar) ? user.avatar : AVATARS[0];
  $('profileName').textContent = user.name;
  $('profileNameInput').value = user.name;
  $('profileUsername').textContent = `@${user.username}`;
  $('profileRole').textContent = user.role === 'host' ? 'Host' : 'Penonton';
  $('profileRole').classList.toggle('host', user.role === 'host');
  $('profileJoined').textContent = formatDate(user.joined);
  showError($('profileError'));
  showError($('passwordError'));
  paintPicker();
}
