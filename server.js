'use strict';
// Server lokal / VPS tanpa dependency. Jalankan: node server.js  (Node 18+)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { forwardToGas, fetchSubtitleForUser, MAX_BODY } = require('./lib/proxy');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
    }
  }
}
loadEnv(path.join(__dirname, '.env'));

// Hanya folder public/ yang bisa diakses; .env dan kode server tidak ikut tersaji
const PUBLIC_DIR = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.vtt': 'text/vtt; charset=utf-8', '.srt': 'text/plain; charset=utf-8'
};

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function handleApi(req, res, handler = forwardToGas) {
  if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Gunakan POST.' });
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    return sendJson(res, 415, { ok: false, error: 'Content-Type harus application/json.' });
  }
  const chunks = [];
  let size = 0;
  req.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_BODY) req.destroy();
    else chunks.push(chunk);
  });
  req.on('end', async () => {
    let body = null;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* ditolak proxy */ }
    const { status, data } = await handler(body);
    sendJson(res, status, data);
  });
}

function handleStatic(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.join(PUBLIC_DIR, pathname);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404');
      return;
    }
    const headers = {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes'
    };
    // Video lokal (assets/) butuh Range agar bisa di-seek oleh pemutar
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
      let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
      end = Math.min(end, stat.size - 1);
      if (start > end || start >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end();
        return;
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': stat.size });
    fs.createReadStream(file).pipe(res);
  });
}

const port = Number(process.env.PORT) || 3000;
http.createServer((req, res) => {
  const route = req.url.split('?')[0];
  if (route === '/api/gas') handleApi(req, res);
  else if (route === '/api/sub') handleApi(req, res, fetchSubtitleForUser);
  else handleStatic(req, res);
}).listen(port, () => {
  console.log(`NobarStudio berjalan di http://localhost:${port}`);
  if (!process.env.GAS_WEBAPP_URL) console.warn('PERINGATAN: GAS_WEBAPP_URL belum diisi di .env');
});
