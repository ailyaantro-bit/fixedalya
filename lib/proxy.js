'use strict';
// Meneruskan request browser ke Google Apps Script.
// URL & secret hanya dibaca di server, tidak pernah dikirim ke browser.

const dns = require('node:dns/promises');
const net = require('node:net');

const MAX_BODY = 20 * 1024;
const TIMEOUT_MS = 25000;
const MAX_SUBTITLE_BYTES = 1.5 * 1024 * 1024;

function describeHtml(text) {
  return text
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, '[url]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

async function forwardToGas(payload) {
  const url = process.env.GAS_WEBAPP_URL;
  if (!url) {
    return { status: 500, data: { ok: false, error: 'GAS_WEBAPP_URL belum diatur di environment server.' } };
  }
  if (!payload || typeof payload !== 'object' || typeof payload.action !== 'string') {
    return { status: 400, data: { ok: false, error: 'Request tidak valid.' } };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      // proxy_secret selalu ditimpa nilai dari server
      body: JSON.stringify({ ...payload, proxy_secret: process.env.PROXY_SECRET || '' }),
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const text = await res.text();
    try {
      return { status: 200, data: JSON.parse(text) };
    } catch {
      // Apps Script membalas halaman HTML: catat petunjuknya (tanpa URL, token, atau password)
      const hint = describeHtml(text);
      console.error('[proxy]', payload.action, 'balasan bukan JSON | HTTP', res.status, '|', hint);
      return {
        status: 502,
        data: { ok: false, error: `Apps Script tidak membalas JSON (HTTP ${res.status}). Cek URL dan akses deployment.` }
      };
    }
  } catch (err) {
    console.error('[proxy]', payload.action, err.name);
    return { status: 502, data: { ok: false, error: 'Server data tidak merespons. Coba lagi.' } };
  }
}

/* ---------- Proxy subtitle ----------
 * Banyak penyedia file (Google Drive, dll.) tidak mengirim header CORS, sehingga browser tidak bisa
 * membaca file .srt/.vtt langsung. Endpoint ini mengambilnya lewat server. Hanya untuk user yang
 * sudah login, hanya http(s) port standar, menolak alamat privat/internal, dan dibatasi ukurannya.
 * Catatan: pemeriksaan DNS dilakukan sebelum fetch; serangan DNS-rebinding tingkat lanjut tidak
 * sepenuhnya tertutup. Untuk keamanan maksimal, letakkan file subtitle di assets/ atau host CORS. */
function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    return v === '::' || v === '::1' || v.startsWith('::ffff:') || v.startsWith('fe8') || v.startsWith('fe9')
      || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('fc') || v.startsWith('fd');
  }
  return true;
}

async function assertPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addresses.length || addresses.some(a => isPrivateAddress(a.address))) throw new Error('blocked');
}

async function readLimited(res) {
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_SUBTITLE_BYTES) {
      await reader.cancel();
      throw new Error('too-large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchSubtitle(rawUrl) {
  const bad = message => ({ status: 400, data: { ok: false, error: message } });
  let target = String(rawUrl || '');
  for (let hop = 0; hop < 4; hop++) {
    let u;
    try { u = new URL(target); } catch { return bad('Link subtitle tidak valid.'); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return bad('Link subtitle tidak valid.');
    if (u.port && u.port !== '80' && u.port !== '443') return bad('Port link subtitle tidak diizinkan.');
    try {
      await assertPublicHost(u.hostname);
    } catch {
      return bad('Alamat subtitle tidak diizinkan.');
    }
    try {
      const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
      const next = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && next) {
        target = new URL(next, u).toString();
        continue;
      }
      if (!res.ok) return { status: 502, data: { ok: false, error: `Subtitle tidak bisa diambil (HTTP ${res.status}).` } };
      return { status: 200, data: { ok: true, text: await readLimited(res) } };
    } catch (err) {
      const message = err.message === 'too-large' ? 'File subtitle terlalu besar (maks. 1,5 MB).' : 'Subtitle tidak bisa diambil.';
      return { status: 502, data: { ok: false, error: message } };
    }
  }
  return bad('Terlalu banyak pengalihan pada link subtitle.');
}

/** Hanya user yang tokennya masih berlaku boleh memakai proxy subtitle. */
async function fetchSubtitleForUser(payload) {
  if (!payload || typeof payload.token !== 'string' || typeof payload.url !== 'string') {
    return { status: 400, data: { ok: false, error: 'Request tidak valid.' } };
  }
  const session = await forwardToGas({ action: 'me', token: payload.token });
  if (!session.data || !session.data.ok) {
    return { status: 401, data: { ok: false, error: 'Sesi login telah berakhir.' } };
  }
  return fetchSubtitle(payload.url);
}

module.exports = { forwardToGas, fetchSubtitle, fetchSubtitleForUser, isPrivateAddress, MAX_BODY };