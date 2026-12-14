import { copyDialog } from './modal.js';

export const $ = id => document.getElementById(id);

/** Daftar emoticon profil. Harus sama dengan AVATARS di gas/kode.gs. */
export const AVATARS = ['🍿', '🎬', '🦊', '🐼', '🚀', '🎧', '😎', '🤖', '👻', '🐱', '🐶', '🦁',
  '🐯', '🐸', '🦄', '🐙', '🦉', '🐧', '🌟', '🔥', '🍕', '🎮', '🎸', '👽'];

/** Format stiker yang diterima: png, jpg, gif, webp, svg. */
export const STICKER_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;

/** Spreadsheet hanya menyimpan nama file (di assets/stickers/) atau link https. */
export function stickerSource(sticker) {
  return /^https:\/\//i.test(sticker.file)
    ? sticker.file
    : `assets/stickers/${encodeURIComponent(sticker.file)}`;
}

export function formatDate(ms) {
  return ms ? new Date(ms).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '-';
}

/** Pembuat elemen aman: teks selalu lewat textContent, bukan innerHTML. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null) node.setAttribute(key, value);
  }
  node.append(...children.filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function toast(message, type = '') {
  const node = el('div', { class: `toast ${type}`, text: message });
  document.getElementById('toasts').append(node);
  setTimeout(() => node.remove(), 3500);
}

export async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    toast(successMessage);
  } catch {
    copyDialog(text);
  }
}

export function showError(node, message = '') {
  node.textContent = message;
  node.hidden = !message;
}

/** Menonaktifkan tombol submit selama proses supaya tidak terkirim dua kali. */
export async function withBusy(button, label, task) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    return await task();
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

/** localStorage bisa melempar error (mode privat), jadi selalu dibungkus. */
export const store = {
  get(key, area = 'localStorage') {
    try { return JSON.parse(window[area].getItem(key)); } catch { return null; }
  },
  set(key, value, area = 'localStorage') {
    try {
      if (value === null) window[area].removeItem(key);
      else window[area].setItem(key, JSON.stringify(value));
    } catch { /* abaikan */ }
  }
};

export function formatBytes(bytes) {
  if (!bytes || bytes < 0) return '0 MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 100 * 1024 ** 2 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/** "2 mnt 15 dtk" untuk durasi buffer. */
export function formatSpan(seconds) {
  const s = Math.max(0, Math.round(seconds || 0));
  const m = Math.floor(s / 60);
  return m ? `${m} mnt ${String(s % 60).padStart(2, '0')} dtk` : `${s} dtk`;
}
