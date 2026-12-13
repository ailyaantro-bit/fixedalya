// Subtitle untuk semua jenis pemutar (MP4 dan YouTube): file .srt / .vtt dibaca sendiri,
// lalu teksnya digambar di atas layar mengikuti waktu pemutar.
import { fetchSubtitleViaServer } from './api.js';

const MAX_CHARS = 2_000_000;

function toSeconds(stamp) {
  const m = String(stamp).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return NaN;
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&lrm;': '', '&rlm;': '' };

function cleanText(raw) {
  return raw
    .replace(/<[^>]*>/g, '')           // tag <i>, <b>, <c.warna>, <00:01.000>
    .replace(/\{\\[^}]*\}/g, '')      // kode gaya ASS seperti {\\an8}
    .replace(/&(?:amp|lt|gt|quot|nbsp|lrm|rlm|#39);/g, e => ENTITIES[e])
    .trim();
}

/** Membaca teks SRT atau WebVTT menjadi daftar cue { start, end, text } berurutan waktu. */
export function parseSubtitles(raw) {
  const text = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues = [];
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex(line => line.includes('-->'));
    if (at === -1) continue; // header WEBVTT, NOTE, STYLE
    const [from, rest] = lines[at].split('-->');
    const start = toSeconds(from);
    const end = toSeconds(String(rest).trim().split(/\s+/)[0]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const body = cleanText(lines.slice(at + 1).join('\n'));
    if (body) cues.push({ start, end, text: body });
  }
  return cues.sort((a, b) => a.start - b.start);
}

async function download(url) {
  try {
    const res = await fetch(url, { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error('http');
    return await res.text();
  } catch {
    // Biasanya karena CORS: ambil lewat server
    return fetchSubtitleViaServer(url);
  }
}

export function createSubtitles(layer) {
  let cues = [];
  let loadedUrl = '';
  let version = 0;
  let enabled = true;
  let delay = 0;
  let shown = null;

  const box = document.createElement('span');
  box.className = 'subtitle-text';
  layer.append(box);

  function show(text) {
    if (text === shown) return;
    shown = text;
    box.textContent = text || '';
    layer.hidden = !text;
  }

  return {
    /** Mengembalikan true jika subtitle siap dipakai, false jika kosong/gagal. Link sama tidak dimuat ulang. */
    async load(url) {
      if (url === loadedUrl) return cues.length > 0;
      loadedUrl = url;
      cues = [];
      show(null);
      const mine = ++version;
      if (!url) return false;
      const text = await download(url);
      if (mine !== version) return false; // sudah diganti film lain
      if (text.length > MAX_CHARS) throw new Error('File subtitle terlalu besar.');
      cues = parseSubtitles(text);
      if (!cues.length) throw new Error('Subtitle kosong atau formatnya tidak didukung (gunakan .srt atau .vtt).');
      return true;
    },
    /** Dipanggil berkala dengan posisi film (detik), atau null saat subtitle harus disembunyikan. */
    update(seconds) {
      if (!enabled || seconds === null || !cues.length) return show(null);
      const t = seconds - delay;
      // Cari cue terakhir yang sudah mulai, lalu mundur sedikit untuk cue yang tumpang tindih
      let lo = 0;
      let hi = cues.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (cues[mid].start <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
      }
      for (let i = found; i >= 0 && i > found - 4; i--) {
        if (t < cues[i].end) return show(cues[i].text);
      }
      show(null);
    },
    setEnabled(value) { enabled = value; if (!value) show(null); },
    setDelay(seconds) { delay = Number(seconds) || 0; },
    setSize(size) { layer.dataset.size = size; },
    has: () => cues.length > 0,
    clear() { version++; loadedUrl = ''; cues = []; show(null); }
  };
}
