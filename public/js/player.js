// Pemutar terpadu untuk video HTML5 (MP4/WebM/MOV) dan YouTube, tanpa kontrol bawaan.
import { el } from './utils.js';

const YT_RATIO = 16 / 9;
let youTubeApi = null;

function loadYouTubeApi() {
  if (!youTubeApi) {
    youTubeApi = new Promise((resolve, reject) => {
      if (window.YT?.Player) return resolve(window.YT);
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      const script = el('script', { src: 'https://www.youtube.com/iframe_api' });
      script.onerror = () => {
        youTubeApi = null;
        script.remove();
        reject(new Error('YouTube API gagal dimuat'));
      };
      document.head.append(script);
    });
  }
  return youTubeApi;
}

/* ---------- hls.js (untuk link .m3u8 di Chrome/Firefox/Edge; Safari memakai HLS bawaan) ---------- */
const HLS_SRC = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
const AHEAD_TARGET = 150; // detik film yang ingin disimpan di depan posisi putar
let hlsLib = null;

function loadHls() {
  if (!hlsLib) {
    hlsLib = new Promise((resolve, reject) => {
      if (window.Hls) return resolve(window.Hls);
      const script = el('script', { src: HLS_SRC, crossorigin: 'anonymous' });
      script.onload = () => (window.Hls ? resolve(window.Hls) : reject(new Error('hls.js tidak tersedia')));
      script.onerror = () => { hlsLib = null; script.remove(); reject(new Error('hls.js gagal dimuat')); };
      document.head.append(script);
    });
  }
  return hlsLib;
}

const isHlsUrl = url => /\.m3u8(?:$|[?#])/i.test(url);

/** Ringkasan buffer dari elemen <video>: detik di depan posisi putar, total detik yang sudah dimuat, dan titik akhir. */
function readBuffer(video) {
  const ranges = video.buffered;
  const now = video.currentTime || 0;
  let total = 0;
  let ahead = 0;
  let end = 0;
  for (let i = 0; i < ranges.length; i++) {
    const from = ranges.start(i);
    const to = ranges.end(i);
    total += to - from;
    if (now >= from - 0.3 && now <= to + 0.3) { ahead = Math.max(0, to - now); end = to; }
  }
  return { ahead, total, end };
}

export function youTubeId(url) {
  const match = url.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  return match ? match[1] : '';
}

function createFileBackend(url, mount, notify) {
  const video = el('video', { playsinline: '', preload: 'auto', disablepictureinpicture: '', disableremoteplayback: '' });
  let blocked = false;
  let failed = false;
  let hls = null;
  let destroyed = false;
  let loadedBytes = 0;   // total byte segmen HLS yang sudah diunduh
  let fileSize = 0;      // ukuran file MP4 (bila server mengizinkan dibaca)
  let nativeHls = false;

  video.addEventListener('loadedmetadata', notify);
  video.addEventListener('error', () => { if (!hls && video.src) failed = true; });
  mount.append(video);

  // HLS bawaan browser tidak butuh CORS, jadi dipakai bila hls.js diblokir (server film tanpa header CORS)
  const startNative = () => {
    if (destroyed || nativeHls) return;
    hls?.destroy();
    hls = null;
    nativeHls = true;
    video.src = url;
  };

  if (isHlsUrl(url)) {
    loadHls().then(Hls => {
      if (destroyed) return;
      if (!Hls.isSupported()) throw new Error('MSE tidak didukung');
      hls = new Hls({
        // Simpan film jauh di depan supaya tidak buffering, dan jangan buang yang sudah ditonton terlalu cepat
        maxBufferLength: AHEAD_TARGET,
        maxMaxBufferLength: 600,
        maxBufferSize: 250 * 1000 * 1000,
        maxBufferHole: 0.5,
        backBufferLength: 60,
        startFragPrefetch: true,
        enableWorker: true,
        fragLoadingMaxRetry: 6,
        manifestLoadingMaxRetry: 1,
        levelLoadingMaxRetry: 1,
        manifestLoadingRetryDelay: 500
      });
      hls.on(Hls.Events.FRAG_LOADED, (_event, data) => {
        loadedBytes += data?.frag?.stats?.total || data?.payload?.byteLength || 0;
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        // Belum ada satu pun potongan terunduh: kemungkinan besar diblokir CORS -> pakai pemutar bawaan browser
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !loadedBytes && video.canPlayType('application/vnd.apple.mpegurl')) return startNative();
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
        else failed = true;
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    }).catch(startNative); // hls.js gagal dimuat / MSE tidak ada: HLS bawaan (Safari, iOS, Chrome terbaru)
  } else {
    video.src = url;
    // Ukuran file untuk menaksir jumlah MB yang sudah terunduh (hanya bila server mengizinkan CORS)
    fetch(url, { method: 'HEAD' }).then(res => {
      const size = Number(res.headers.get('content-length'));
      if (res.ok && size > 0) fileSize = size;
    }).catch(() => {});
  }

  return {
    element: video,
    ratio: () => (video.videoWidth ? video.videoWidth / video.videoHeight : YT_RATIO),
    ready: () => video.readyState >= 1,
    time: () => video.currentTime || 0,
    duration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    buffer() {
      const info = readBuffer(video);
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      let bytes = 0;
      if (loadedBytes) bytes = loadedBytes;
      else if (fileSize && duration) bytes = (info.total / duration) * fileSize;
      return { ...info, bytes, known: Boolean(loadedBytes || fileSize), native: nativeHls };
    },
    state() {
      if (failed) return 'error';
      if (video.readyState < 1) return 'loading';
      if (video.ended) return 'ended';
      if (blocked) return 'blocked';
      if (video.paused) return 'paused';
      return video.readyState < 3 ? 'buffering' : 'playing';
    },
    play() {
      return video.play().then(() => { blocked = false; }).catch(err => {
        if (err.name === 'NotAllowedError') blocked = true;
      });
    },
    pause: () => video.pause(),
    seek: seconds => { video.currentTime = seconds; },
    // Mengubah kecepatan sedikit agar selisih kecil terkejar tanpa lompatan
    setRate: rate => { if (video.playbackRate !== rate) video.playbackRate = rate; },
    setVolume: value => { video.volume = value; },
    setMuted: muted => { video.muted = muted; },
    destroy() {
      destroyed = true;
      hls?.destroy();
      hls = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    }
  };
}

function createYouTubeBackend(url, mount, notify) {
  const wrapper = el('div', {});
  const target = el('div', {});
  wrapper.append(target);
  mount.append(wrapper);

  let yt = null;
  let ready = false;
  let failed = false;
  let destroyed = false;
  let playRequestedAt = 0;
  let audio = { volume: 1, muted: false };
  let captions = false; // teks bawaan YouTube: mati kecuali penonton menyalakannya sendiri

  const applyAudio = () => {
    yt.setVolume(audio.volume * 100);
    if (audio.muted) yt.mute(); else yt.unMute();
  };

  // YouTube bisa menyalakan CC sendiri (preferensi akun / video yang memiliki CC otomatis).
  // Modul captions dimatikan paksa, lalu dinyalakan hanya bila diminta.
  const applyCaptions = () => {
    if (!ready) return;
    try {
      if (captions) yt.loadModule('captions');
      else {
        yt.setOption('captions', 'track', {});
        yt.unloadModule('captions');
        yt.unloadModule('cc');
      }
    } catch { /* modul belum tersedia */ }
  };

  const videoId = youTubeId(url);
  if (!videoId) failed = true;
  else loadYouTubeApi().then(YT => {
    if (destroyed) return;
    yt = new YT.Player(target, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: { controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, cc_load_policy: 0, hl: 'id' },
      events: {
        onReady: () => {
          ready = true;
          yt.getIframe().setAttribute('tabindex', '-1');
          applyAudio();
          applyCaptions();
          notify();
        },
        // CC bisa muncul lagi saat video mulai diputar atau modul dimuat: matikan lagi jika tidak diminta
        onStateChange: () => { if (!captions) applyCaptions(); },
        onApiChange: () => { if (!captions) applyCaptions(); },
        onError: () => { failed = true; }
      }
    });
  }).catch(() => { failed = true; });

  const rawState = () => yt.getPlayerState();

  return {
    element: wrapper,
    ratio: () => YT_RATIO,
    ready: () => ready,
    time: () => (ready ? yt.getCurrentTime() || 0 : 0),
    duration: () => (ready ? yt.getDuration() || 0 : 0),
    buffer: () => {
      if (!ready) return { ahead: 0, total: 0, end: 0, bytes: 0, known: false, youtube: true };
      const dur = yt.getDuration() || 0;
      const end = (yt.getVideoLoadedFraction() || 0) * dur;
      return { ahead: Math.max(0, end - (yt.getCurrentTime() || 0)), total: end, end, bytes: 0, known: false, youtube: true };
    },
    state() {
      if (failed) return 'error';
      if (!ready) return 'loading';
      const state = rawState();
      if (state === 1) { playRequestedAt = 0; return 'playing'; }
      if (state === 0) return 'ended';
      // Diminta putar tetapi tidak jalan: kemungkinan autoplay diblokir browser
      if (playRequestedAt && state !== 3 && Date.now() - playRequestedAt > 2500) return 'blocked';
      return state === 3 ? 'buffering' : 'paused';
    },
    play() {
      if (!ready) return;
      if (!playRequestedAt) playRequestedAt = Date.now();
      yt.playVideo();
    },
    pause() {
      playRequestedAt = 0;
      if (ready && [1, 3].includes(rawState())) yt.pauseVideo();
    },
    seek: seconds => {
      if (!ready) return;
      const wasIdle = [-1, 5].includes(rawState());
      yt.seekTo(seconds, true);
      // seekTo pada video yang belum pernah diputar otomatis memulai pemutaran
      if (wasIdle && !playRequestedAt) yt.pauseVideo();
    },
    setRate: () => {},
    setCaptions: on => { captions = Boolean(on); applyCaptions(); },
    setVolume: value => { audio.volume = value; if (ready) applyAudio(); },
    setMuted: muted => { audio.muted = muted; if (ready) applyAudio(); },
    destroy() {
      destroyed = true;
      ready = false;
      yt?.destroy();
      wrapper.remove();
    }
  };
}

export function createPlayer(stage, mount) {
  let backend = null;
  let source = '';
  let aspect = { mode: 'fit', zoom: 1.25 };
  let audio = { volume: 1, muted: false };
  let captions = false;
  let kind = '';

  /** Menghitung ukuran gambar sesuai pilihan tampilan, lalu menaruhnya di tengah. */
  function layout() {
    if (!backend) return;
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    if (!W || !H) return;

    const natural = backend.ratio();
    const contain = ratio => (W / H > ratio ? [H * ratio, H] : [W, W / ratio]);
    let [width, height] = contain(natural);

    if (aspect.mode === 'stretch') [width, height] = [W, H];
    else if (aspect.mode === 'cover') {
      const scale = Math.max(W / width, H / height);
      [width, height] = [width * scale, height * scale];
    } else if (aspect.mode === 'zoom') [width, height] = [width * aspect.zoom, height * aspect.zoom];
    else if (aspect.mode.includes(':')) {
      const [a, b] = aspect.mode.split(':').map(Number);
      [width, height] = contain(a / b);
    }

    // Iframe YouTube tidak mendukung object-fit, jadi dirender 16:9 lalu diskalakan
    const isVideo = backend.element.tagName === 'VIDEO';
    const [baseW, baseH] = isVideo ? [width, height] : contain(natural);
    Object.assign(backend.element.style, {
      width: `${baseW}px`,
      height: `${baseH}px`,
      left: `${(W - baseW) / 2}px`,
      top: `${(H - baseH) / 2}px`,
      transform: isVideo ? '' : `scale(${width / baseW}, ${height / baseH})`
    });
  }

  new ResizeObserver(layout).observe(stage);

  const call = (name, fallback) => (...args) => (backend ? backend[name](...args) : fallback);

  return {
    load(url, type) {
      if (url === source) return false;
      backend?.destroy();
      source = url;
      const create = type === 'youtube' ? createYouTubeBackend : createFileBackend;
      backend = create(url, mount, layout);
      kind = type === 'youtube' ? 'youtube' : 'file';
      backend.setVolume(audio.volume);
      backend.setMuted(audio.muted);
      backend.setCaptions?.(captions);
      layout();
      return true;
    },
    unload() {
      backend?.destroy();
      backend = null;
      source = '';
    },
    ready: call('ready', false),
    time: call('time', 0),
    duration: call('duration', 0),
    buffer: call('buffer', { ahead: 0, total: 0, end: 0, bytes: 0, known: false }),
    state: call('state', 'loading'),
    play: call('play'),
    pause: call('pause'),
    seek: call('seek'),
    setRate: call('setRate'),
    setVolume(value) { audio.volume = value; backend?.setVolume(value); },
    setMuted(muted) { audio.muted = muted; backend?.setMuted(muted); },
    isMuted: () => audio.muted,
    isYouTube: () => kind === 'youtube',
    setCaptions(on) { captions = Boolean(on); backend?.setCaptions?.(captions); },
    setAspect(mode, zoom) { aspect = { mode, zoom }; layout(); }
  };
}
