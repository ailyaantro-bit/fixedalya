// Ruang nonton: polling server, menyamakan pemutar, dan kontrol khusus host.
import { api } from './api.js';
import { fillMovieSelect } from './catalog.js';
import { chatCursor, clearChatView, receiveChats, stageNotice, startChat, stopChat, switchTab } from './chat.js';
import { alertDialog, confirmAction } from './modal.js';
import { initPlaylist, renderPlaylist, resetPlaylist } from './playlist.js';
import { trackCover } from './tracks.js';
import { renderMembers, resetMembers } from './members.js';
import { createPlayer } from './player.js';
import { createSubtitles } from './subtitles.js';
import { addClockSample, countdownLeft, resetClock, roomPosition, serverNow } from './timeline.js';
import { $, copyText, el, formatBytes, formatSpan, formatTime, store, toast } from './utils.js';

const POLL_MS = 2500;
const TICK_MS = 500;
const HARD_DRIFT = 1.5;  // selisih (detik) yang membuat pemutar melompat
const SOFT_DRIFT = 0.3;  // selisih kecil dikejar dengan mengubah kecepatan
const SEEK_COOLDOWN = 3000;
const ROOM_KEY = 'nobar_room';
const PREF_KEY = 'nobar_player';
const SUBTITLE_TICK_MS = 200;
const PRELOAD_READY = 60; // detik film di depan yang harus sudah termuat sebelum dinyatakan siap

let player = null;
let introPlayer = null; // pemutar terpisah untuk intro (di atas film)
let subs = null;
let onExit = () => {};
let room = null; // seluruh state sesi nonton yang sedang aktif

export const savedRoomCode = () => store.get(ROOM_KEY, 'sessionStorage');
export const forgetRoom = () => store.set(ROOM_KEY, null, 'sessionStorage');

export function initStudio(options) {
  onExit = options.onExit;
  player = createPlayer($('stage'), $('videoMount'));
  introPlayer = createPlayer($('stage'), $('introMount'));
  subs = createSubtitles($('subtitleLayer'));

  $('btnLeave').addEventListener('click', () => leaveStudio());
  $('codeBadge').addEventListener('click', () => copyText(room.studio.room_code, 'Kode room disalin.'));
  $('btnInvite').addEventListener('click', () => {
    const link = `${location.origin}${location.pathname}?join=${room.studio.room_code}`;
    copyText(link, 'Link undangan disalin.');
  });
  $('btnCloseRoom').addEventListener('click', closeRoom);
  $('btnHostSheet').addEventListener('click', () => toggleHostSheet());
  $('btnCloseHostSheet').addEventListener('click', () => toggleHostSheet(false));
  $('btnPrevTrack').addEventListener('click', () => changeTrack({ prev: true }));
  $('btnNextTrack').addEventListener('click', () => changeTrack({ next: true, loop: prefs.loop }));
  $('btnLoop').addEventListener('click', toggleLoop);
  $('btnYtCaptions').addEventListener('click', toggleYtCaptions);
  initPlaylist({ selectTrack: index => changeTrack({ index }), saveTracks });

  $('btnPlay').addEventListener('click', togglePlay);
  $('btnStartFilm').addEventListener('click', () => startFilm(0));
  $('btnSkipIntro').addEventListener('click', skipIntro);
  $('subtitleForm').addEventListener('submit', submitSubtitle);
  $('btnBack').addEventListener('click', () => skip(-10));
  $('btnForward').addEventListener('click', () => skip(10));
  $('btnCountdown').addEventListener('click', () => {
    if (blockedByIntro()) return;
    if (!room.studio.is_playing && currentTarget() < 1 && selectedIntros().length) startFilm(5);
    else command(true, currentTarget(), 5);
  });
  $('seekSlider').addEventListener('input', () => {
    if (introInfo(room.studio)) return;
    room.scrubbing = true;
    paintProgress(sliderSeconds());
  });
  $('seekSlider').addEventListener('change', () => {
    room.scrubbing = false;
    if (blockedByIntro()) return;
    command(room.studio.is_playing, sliderSeconds());
  });

  $('btnResync').addEventListener('click', () => {
    room.lastSeek = 0;
    follow(true);
    poll();
    toast('Posisi disamakan dengan timeline room.');
  });
  $('unlockOverlay').addEventListener('click', unlock);
  $('mediaSelect').addEventListener('change', updateMediaInputs);
  $('mediaForm').addEventListener('submit', changeMedia);

  initViewControls();
  document.addEventListener('keydown', handleKey);

  // Tombol media di keyboard/headset tidak boleh mengontrol film
  if ('mediaSession' in navigator) {
    for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto']) {
      try { navigator.mediaSession.setActionHandler(action, () => {}); } catch { /* tidak didukung */ }
    }
  }
}

/* ---------- Masuk & keluar ---------- */
export function enterStudio(studio, user) {
  resetClock();
  const isHost = studio.host_id === user.id;
  room = {
    user, isHost, studio,
    members: [], lastSeek: 0, pending: 0, queue: Promise.resolve(),
    polling: false, pollAgain: false, pollTimer: null, scrubbing: false,
    introSeek: 0, subtitleUrl: null, chatCleared: null, preloaded: false,
    known: null, absent: new Map(), bufferNotice: {}, bufferingSince: 0, ownBufferNotice: 0, advancing: false, trackIndex: -1
  };
  resetPlaylist();
  document.body.classList.add('in-studio');
  toggleHostSheet(false);
  // Subtitle diatur host saja; penonton selalu melihatnya dengan pengaturan standar
  subs.setEnabled(isHost ? prefs.subs : true);
  subs.setSize(isHost ? prefs.subSize : 'm');
  subs.setDelay(0);
  $('subtitleSize').value = isHost ? prefs.subSize : 'm';
  $('subtitleDelay').value = '0';
  store.set(ROOM_KEY, studio.room_code, 'sessionStorage');

  $('studioView').hidden = false;
  $('studioView').classList.toggle('is-host', isHost);
  $('codeBadge').textContent = studio.room_code;
  setBadge('● Menghubungkan…', true);
  resetMembers();
  startChat({ code: studio.room_code, hostId: studio.host_id, userId: user.id, isHost, onSent: poll });

  player.setCaptions(prefs.ytcc);
  if (isHost) {
    fillMovieSelect($('mediaSelect'));
    updateMediaInputs();
    $('subtitleUrl').value = studio.subtitle_url || '';
    loadIntroConfig(room);
  }
  applyStudio(studio);
  room.tickTimer = setInterval(tick, TICK_MS);
  room.subTimer = setInterval(tickSubtitles, SUBTITLE_TICK_MS);
  poll();
}

export function leaveStudio({ notify = true, message = '' } = {}) {
  if (!room) return;
  const { studio, user } = room;
  clearTimeout(room.pollTimer);
  clearInterval(room.tickTimer);
  clearInterval(room.subTimer);
  room = null;
  if (notify) api('leave_room', { room_code: studio.room_code }).catch(() => {});
  forgetRoom();
  stopChat();
  player.unload();
  introPlayer.unload();
  subs.clear();
  resetPlaylist();
  $('musicCover').hidden = true;
  $('studioView').classList.remove('is-music');
  updateSubtitleControls();
  $('introMount').hidden = true;
  $('introBadge').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('playerShell').classList.remove('pseudo-fullscreen', 'idle');
  $('studioView').hidden = true;
  document.body.classList.remove('in-studio');
  toggleHostSheet(false);
  if (message) alertDialog(message, { title: 'Kamu keluar dari room', type: 'warning' });
  onExit(user);
}

/* ---------- Polling server ---------- */
function setBadge(text, warn = false) {
  $('syncBadge').textContent = text;
  $('syncBadge').classList.toggle('warn', warn);
}

async function poll() {
  if (!room) return;
  const session = room;
  if (session.polling) {
    session.pollAgain = true;
    return;
  }
  session.polling = true;
  clearTimeout(session.pollTimer);

  try {
    const sentAt = Date.now();
    const data = await api('sync', {
      room_code: session.studio.room_code,
      since: chatCursor(),
      playback: { pos: player.time(), state: player.state(), at: serverNow() }
    });
    if (room !== session) return;
    addClockSample(sentAt, data.receivedAt, data.serverTime, Date.now());
    if (!data.studio || data.studio.status !== 'active') {
      return leaveStudio({ notify: false, message: 'Room sudah ditutup oleh host.' });
    }
    applyStudio(data.studio);
    session.members = data.members;
    trackPresence(session, data.members);
    receiveChats(data.chats);
    setBadge('● Terhubung');
  } catch (err) {
    if (room !== session) return;
    if (['ROOM_CLOSED', 'KICKED', 'NOT_MEMBER'].includes(err.code)) {
      return leaveStudio({ notify: false, message: err.message });
    }
    setBadge('● Koneksi bermasalah', true);
  } finally {
    session.polling = false;
    // Jadwalkan berikutnya hanya setelah yang ini selesai agar request tidak menumpuk
    if (room === session) {
      const delay = session.pollAgain ? 0 : POLL_MS;
      session.pollAgain = false;
      session.pollTimer = setTimeout(poll, delay);
    }
  }
}

function applyStudio(studio) {
  // Abaikan data lama yang datang terlambat setelah host menekan tombol
  if (room.pending || studio.rev < room.studio.rev) return;
  room.studio = studio;
  $('studioName').textContent = studio.room_name;
  const music = studio.kind === 'music';
  $('studioMovie').textContent = `${music ? '🎵' : '🎬'} ${studio.movie_title} • Host: ${studio.host_name}`;
  if (player.load(studio.video_url, studio.video_type)) {
    room.lastSeek = 0;
    room.preloaded = false;
    room.advancing = false;
  }
  applyKind(studio);

  // Host mengosongkan percakapan (dari dashboard): kosongkan juga tampilan chat di sini
  const cleared = studio.chat_cleared || 0;
  if (room.chatCleared === null) room.chatCleared = cleared;
  else if (cleared > room.chatCleared) {
    room.chatCleared = cleared;
    clearChatView();
    toast('Percakapan dikosongkan oleh host.');
  }

  const subtitleUrl = studio.subtitle_url || '';
  if (room.subtitleUrl !== subtitleUrl) {
    room.subtitleUrl = subtitleUrl;
    $('subtitleDelay').value = '0';
    subs.setDelay(0);
    applySubtitle(subtitleUrl);
  }
}

/** Menyesuaikan tampilan untuk room musik / film (cover album, tombol lagu, panel playlist). */
function applyKind(studio) {
  const music = studio.kind === 'music';
  const view = $('studioView');
  view.classList.toggle('is-music', music);
  $('tabPlaylist').hidden = !music;
  if (!music && !$('panePlaylist').hidden) switchTab('chat');
  for (const id of ['btnPrevTrack', 'btnNextTrack', 'btnLoop']) $(id).hidden = !(music && room.isHost);
  $('btnLoop').setAttribute('aria-pressed', String(prefs.loop));
  $('btnLoop').classList.toggle('btn-primary', prefs.loop);
  $('mediaForm').hidden = music;
  $('subtitleForm').hidden = music;
  $('btnStartFilm').textContent = music ? '▶ Mulai Playlist' : '🎬 Mulai Film';
  $('introTitle').textContent = music ? '🎞 Intro saat playlist dimulai' : '🎞 Intro saat film dimulai';

  // Sampul album hanya untuk lagu audio; lagu YouTube / video tampil di pemutar
  const track = music ? studio.playlist?.[studio.track_index] : null;
  const showCover = Boolean(track) && track.kind === 'audio';
  $('musicCover').hidden = !showCover;
  if (showCover) {
    $('musicTitle').textContent = track.title;
    $('musicArtist').textContent = track.artist || '';
    $('musicAlbum').textContent = track.album || '';
    const art = trackCover(track) || studio.cover || studio.poster;
    const img = $('musicArt');
    img.hidden = !art;
    $('musicArtFallback').hidden = Boolean(art);
    if (art && img.getAttribute('src') !== art) {
      img.onerror = () => { img.hidden = true; $('musicArtFallback').hidden = false; };
      img.src = art;
    }
  }
  $('btnYtCaptions').hidden = studio.video_type !== 'youtube';
  $('btnYtCaptions').setAttribute('aria-pressed', String(prefs.ytcc));
  $('btnYtCaptions').classList.toggle('btn-primary', prefs.ytcc);
}

/** Pemberitahuan di atas video saat penonton masuk, keluar, atau buffering. */
function trackPresence(session, members) {
  const now = Date.now();
  const online = new Map(members.map(m => [m.user_id, m]));
  if (session.known) {
    for (const member of members) {
      if (member.user_id === session.user.id) continue;
      const before = session.known.get(member.user_id);
      if (!before) stageNotice(`🟢 ${member.name} bergabung`, 'join');
      else if (member.playback?.state === 'buffering' && before.playback?.state !== 'buffering'
        && now - (session.bufferNotice[member.user_id] || 0) > 15000) {
        session.bufferNotice[member.user_id] = now;
        stageNotice(`⏳ ${member.name} sedang buffering`, 'buffer');
      }
    }
    // Dianggap keluar bila hilang di dua polling berturut-turut (menghindari kedip koneksi)
    for (const [id, member] of [...session.known]) {
      if (online.has(id)) { session.absent.delete(id); continue; }
      const misses = (session.absent.get(id) || 0) + 1;
      session.absent.set(id, misses);
      if (misses >= 2) {
        session.known.delete(id);
        session.absent.delete(id);
        if (id !== session.user.id) stageNotice(`⚪ ${member.name} keluar`, 'leave');
      }
    }
  }
  session.known ||= new Map();
  for (const member of members) session.known.set(member.user_id, member);
}

/* ---------- Playlist (room musik) ---------- */
async function changeTrack(params) {
  const session = room;
  if (!session?.isHost || session.studio.kind !== 'music' || blockedByIntro()) return;
  try {
    await session.queue;
    const data = await api('room_track', { room_code: session.studio.room_code, ...params });
    if (room !== session) return;
    session.lastSeek = 0;
    applyStudio(data.studio);
    if (params.next && !data.studio.is_playing) toast('Playlist selesai. Pilih lagu atau aktifkan 🔁 untuk mengulang.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (room === session) setTimeout(() => { session.advancing = false; }, 2500);
  }
}

async function saveTracks(tracks) {
  const session = room;
  const data = await api('room_playlist_save', { room_code: session.studio.room_code, tracks });
  if (room === session) applyStudio(data.studio);
  return data.studio;
}

function toggleLoop() {
  prefs.loop = !prefs.loop;
  store.set(PREF_KEY, prefs);
  applyKind(room.studio);
  toast(prefs.loop ? 'Playlist akan diulang dari awal setelah lagu terakhir.' : 'Playlist berhenti setelah lagu terakhir.');
}

function toggleYtCaptions() {
  prefs.ytcc = !prefs.ytcc;
  player.setCaptions(prefs.ytcc);
  store.set(PREF_KEY, prefs);
  applyKind(room.studio);
  toast(prefs.ytcc ? 'Teks bawaan YouTube dinyalakan.' : 'Teks bawaan YouTube dimatikan.');
}

/* ---------- Subtitle ---------- */
async function applySubtitle(url) {
  const session = room;
  try {
    await subs.load(url);
  } catch (err) {
    if (room === session) toast(`Subtitle gagal dimuat: ${err.message}`, 'error');
  }
  if (room === session) updateSubtitleControls();
}

function updateSubtitleControls() {
  // Tombol subtitle hanya untuk host; penonton tidak bisa mengaturnya
  const show = subs.has() && Boolean(room?.isHost);
  for (const id of ['btnSubtitle', 'subtitleSize', 'subtitleDelay']) $(id).hidden = !show;
  $('btnSubtitle').setAttribute('aria-pressed', String(prefs.subs));
  $('btnSubtitle').classList.toggle('btn-primary', prefs.subs);
}

/** Subtitle mengikuti posisi pemutar sebenarnya; disembunyikan selama intro. */
function tickSubtitles() {
  if (!room) return;
  const state = player.state();
  const visible = !introInfo(room.studio) && ['playing', 'paused', 'buffering'].includes(state);
  subs.update(visible ? player.time() : null);
}

async function submitSubtitle(event) {
  event.preventDefault();
  const session = room;
  const button = event.submitter;
  const url = $('subtitleUrl').value.trim();
  button.disabled = true;
  try {
    const data = await api('set_subtitle', { room_code: session.studio.room_code, subtitle_url: url });
    if (room !== session) return;
    applyStudio(data.studio);
    toast(url ? 'Subtitle dipasang untuk semua penonton.' : 'Subtitle dihapus.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

/* ---------- Intro (diputar berurutan dari jam server sebelum film) ---------- */
/** null = tidak ada intro; { phase: 'countdown' } sebelum mulai; { phase: 'play', seg, offset } saat berjalan. */
function introInfo(studio) {
  const queue = studio.intro?.queue;
  if (!studio.is_playing || !queue?.length) return null;
  const total = queue.reduce((sum, seg) => sum + seg.duration, 0);
  const elapsed = (serverNow() - studio.intro.start) / 1000;
  if (elapsed >= total) return null;
  if (elapsed < 0) return { phase: 'countdown', left: -elapsed, queue };
  let from = 0;
  for (const seg of queue) {
    if (elapsed < from + seg.duration) return { phase: 'play', seg, offset: elapsed - from, left: total - elapsed, queue };
    from += seg.duration;
  }
  return null;
}

function syncIntro(intro) {
  const playing = intro?.phase === 'play';
  $('introMount').hidden = !playing;
  $('introBadge').hidden = !intro;

  if (!intro) return introPlayer.unload();
  if (!playing) {
    // Sebelum mulai: siapkan (muat) intro pertama supaya langsung jalan
    introPlayer.load(intro.queue[0].url, intro.queue[0].video_type);
    $('introBadge').textContent = '🎞 Intro dimulai sebentar lagi';
    return;
  }

  $('introBadge').textContent = `🎞 ${intro.seg.label} • film dimulai ${formatTime(intro.left)} lagi`;
  introPlayer.load(intro.seg.url, intro.seg.video_type);
  if (!introPlayer.ready()) return;

  const duration = introPlayer.duration();
  // Video lebih pendek dari durasi intro: tahan di frame terakhir, jangan diulang
  if (duration && intro.offset >= duration - 0.1) return introPlayer.pause();

  const state = introPlayer.state();
  const drift = introPlayer.time() - intro.offset;
  if (Math.abs(drift) > HARD_DRIFT && Date.now() - room.introSeek > SEEK_COOLDOWN) {
    introPlayer.seek(intro.offset);
    room.introSeek = Date.now();
    introPlayer.setRate(1);
  } else if (Math.abs(drift) > SOFT_DRIFT && Math.abs(drift) <= HARD_DRIFT) {
    introPlayer.setRate(drift > 0 ? 0.95 : 1.05);
  } else {
    introPlayer.setRate(1);
  }
  if (!['playing', 'blocked', 'ended', 'error'].includes(state)) introPlayer.play();
}

function selectedIntros() {
  return [...document.querySelectorAll('[data-intro]')].filter(i => i.checked && !i.disabled).map(i => i.dataset.intro);
}

function blockedByIntro() {
  if (!introInfo(room.studio)) return false;
  toast('Intro sedang berjalan. Tekan "Lewati intro" untuk langsung memulai film.');
  return true;
}

async function loadIntroConfig(session) {
  const hint = $('introHint');
  try {
    const { intros } = await api('intros');
    if (room !== session) return;
    const kind = session.studio.kind === 'music' ? 'music' : 'movie';
    const usable = intros.filter(i => i.scope === 'all' || i.scope === kind);
    let ready = 0;
    $('introChecks').replaceChildren(...usable.map(config => {
      const configured = Boolean(config.url);
      const input = el('input', { type: 'checkbox', 'data-intro': config.type });
      input.disabled = !configured;
      input.checked = configured && config.enabled;
      if (configured) ready++;
      return el('label', { class: 'check intro-check', title: configured ? '' : 'Belum diatur. Atur link di Dashboard › Intro.' },
        input, ` ${config.label}${config.duration ? ` (${config.duration} dtk)` : ''}`);
    }));
    const dashLink = el('a', { href: '?page=dashboard&tab=intros', target: '_blank', rel: 'noopener', text: 'Atur di Dashboard ›' });
    hint.replaceChildren(
      !usable.length ? `Belum ada intro untuk room ${kind === 'music' ? 'musik' : 'film'}. `
        : ready === usable.length ? 'Dipakai saat Anda menekan tombol Mulai atau Putar dari awal. ' : 'Intro yang belum diatur tidak bisa dicentang. ',
      dashLink);
  } catch (err) {
    hint.textContent = `Intro tidak tersedia: ${err.message}`;
  }
}

/** Memulai film dari awal; intro yang dicentang diputar dulu di semua perangkat. */
async function startFilm(countdown = 0) {
  const session = room;
  if (!session?.isHost || blockedByIntro()) return;
  if (currentTarget() > 5 && !await confirmAction(
    session.studio.kind === 'music' ? 'Lagu sudah berjalan. Mulai ulang dari awal?' : 'Film sudah berjalan. Mulai ulang dari awal?',
    { title: 'Mulai ulang?', confirmLabel: 'Ya, mulai ulang' })) return;

  const button = $('btnStartFilm');
  button.disabled = true;
  try {
    await session.queue; // tunggu perintah kontrol sebelumnya selesai
    const data = await api('start_film', { room_code: session.studio.room_code, intros: selectedIntros(), countdown,
      ...(session.studio.kind === 'music' ? { track_index: session.studio.track_index } : {}) });
    if (room !== session) return;
    session.lastSeek = 0;
    applyStudio(data.studio);
    if (data.skipped?.length) toast(`Intro dilewati karena belum diatur: ${data.skipped.join(', ')}.`, 'error');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

const skipIntro = () => command(true, 0);

/* ---------- Menyamakan pemutar dengan timeline room ---------- */
const currentTarget = () => roomPosition(room.studio, player.duration());

function seekTo(seconds) {
  player.seek(seconds);
  room.lastSeek = Date.now();
}

function follow(force = false) {
  if (!room || !player.ready()) return;
  const { studio } = room;
  const state = player.state();
  const duration = player.duration();
  const target = currentTarget();
  const drift = player.time() - target;
  const waiting = countdownLeft(studio) > 0;
  const finished = duration > 0 && target >= duration - 0.4;
  const canSeek = force || Date.now() - room.lastSeek > SEEK_COOLDOWN;

  if (!studio.is_playing || waiting || finished) {
    player.setRate(1);
    if (state === 'playing' || state === 'buffering') player.pause();
    if (canSeek && (force || Math.abs(drift) > 0.5)) seekTo(target);
    return;
  }

  if (canSeek && (force || Math.abs(drift) > HARD_DRIFT) && (state !== 'buffering' || Math.abs(drift) > 6)) {
    seekTo(target);
    player.setRate(1);
  } else if (Math.abs(drift) > SOFT_DRIFT && Math.abs(drift) <= HARD_DRIFT) {
    player.setRate(drift > 0 ? 0.95 : 1.05);
  } else {
    player.setRate(1);
  }
  if (state !== 'playing' && state !== 'blocked') player.play();
}

function paintProgress(position) {
  const duration = player.duration();
  $('progressFill').style.width = `${duration ? Math.min(100, (position / duration) * 100) : 0}%`;
  $('timeDisplay').textContent = `${formatTime(position)} / ${formatTime(duration)}`;
}

function tick() {
  if (!room) return;
  follow();

  const { studio } = room;
  const intro = introInfo(studio);
  syncIntro(intro);

  const state = player.state();
  const duration = player.duration();
  const target = currentTarget();
  // Selama intro, hitung mundur milik intro; film menunggu di belakang layar
  const left = intro ? (intro.phase === 'countdown' ? intro.left : 0) : countdownLeft(studio);
  const introState = intro?.phase === 'play' ? introPlayer.state() : '';
  const needsTap = intro ? introState === 'blocked' : state === 'blocked';

  $('countdown').hidden = left <= 0;
  if (left > 0) $('countdown').textContent = String(Math.ceil(left));
  $('unlockOverlay').hidden = !(needsTap && studio.is_playing && left <= 0);
  $('btnSkipIntro').hidden = !intro;
  $('btnStartFilm').disabled = Boolean(intro);

  const preloading = updateBuffer({ studio, state, duration, left, intro });

  // Pemberitahuan bila video sendiri buffering cukup lama
  if (!intro && studio.is_playing && left <= 0 && state === 'buffering') {
    room.bufferingSince ||= Date.now();
    if (Date.now() - room.bufferingSince > 1500 && Date.now() - room.ownBufferNotice > 20000) {
      room.ownBufferNotice = Date.now();
      stageNotice('⏳ Videomu sedang buffering…', 'buffer');
    }
  } else room.bufferingSince = 0;

  if (studio.kind === 'music') {
    // Host: lagu selesai -> otomatis lanjut ke lagu berikutnya
    if (room.isHost && studio.is_playing && !intro && !room.pending && !room.advancing && duration > 0 && target >= duration - 0.2) {
      room.advancing = true;
      changeTrack({ next: true, loop: prefs.loop, from: studio.track_index });
    }
    if (!$('panePlaylist').hidden) {
      renderPlaylist(studio, { isHost: room.isHost, progress: { position: target, duration, playing: studio.is_playing } });
    }
  }

  let message = '';
  if (intro) {
    if (introState === 'error') message = 'Video intro tidak bisa diputar. Film mulai otomatis setelah intro selesai.';
  } else if (state === 'error') message = 'Video tidak bisa diputar. Periksa link atau format videonya.';
  else if (state === 'loading' && !preloading) message = 'Memuat video…';
  else if (!studio.is_playing) message = target < 1 ? (studio.kind === 'music' ? 'Menunggu host memutar playlist…' : 'Menunggu host memulai film…') : '⏸ Dijeda oleh host';
  $('stageMessage').hidden = !message || preloading || (room.isHost && state === 'paused');
  $('stageMessage').textContent = message;

  if (!room.scrubbing) {
    paintProgress(target);
    if (duration) $('seekSlider').value = String((target / duration) * 1000);
  }
  $('btnPlay').textContent = studio.is_playing ? '⏸ Jeda' : '▶ Putar';
  $('roomClock').textContent = formatTime(target);

  renderMembers(room.members, target, duration, {
    userId: room.user.id,
    isHost: room.isHost,
    selfPosition: player.time(),
    selfState: state,
    onKick: kick
  });
}

/**
 * Menampilkan progres pemuatan film: overlay sebelum film mulai, dan ringkasan buffer di bawah timeline.
 * Mengembalikan true bila overlay "memuat film" sedang tampil.
 */
function updateBuffer({ studio, state, duration, left, intro }) {
  const buf = player.buffer();
  const remaining = duration ? Math.max(0, duration - player.time()) : Infinity;
  // Mode bawaan browser (server film tanpa CORS) hanya menyimpan ±20 dtk, jadi target diturunkan agar overlay tidak macet
  const need = Math.min(buf.native ? 15 : PRELOAD_READY, remaining);
  const percent = need > 0 ? Math.min(100, (buf.ahead / need) * 100) : 100;
  if (!room.preloaded && (percent >= 100 || state === 'playing')) room.preloaded = true;

  // Garis buffer pada timeline (seperti YouTube)
  $('bufferFill').style.width = `${duration ? Math.min(100, (buf.end / duration) * 100) : 0}%`;

  // Ringkasan: menit yang sudah termuat ke depan + ukuran data
  const info = $('bufferInfo');
  if (state === 'error' || !player.ready()) info.hidden = true;
  else {
    const parts = [`⬇ Termuat ${formatSpan(buf.ahead)} ke depan`];
    if (buf.known && buf.bytes) parts.push(`${formatBytes(buf.bytes)} terunduh`);
    if (duration) parts.push(`${Math.min(100, Math.round((buf.end / duration) * 100))}% film`);
    if (buf.native) parts.push('mode dasar: server film belum mengizinkan CORS');
    info.textContent = parts.join(' • ');
    info.hidden = false;
  }

  // Overlay hanya sebelum film berjalan, supaya tidak menghalangi penonton yang sudah mulai menonton
  const waiting = !studio.is_playing || countdownLeft(studio) > 0;
  const show = !intro && !room.preloaded && waiting && state !== 'error' && !buf.youtube;
  const overlay = $('preloadOverlay');
  overlay.hidden = !show;
  if (show) {
    const loadingMeta = !player.ready();
    const noun = studio.kind === 'music' ? 'lagu' : 'film';
    $('preloadTitle').textContent = loadingMeta ? `Menyiapkan ${noun}…` : (percent >= 100 ? `${noun[0].toUpperCase()}${noun.slice(1)} siap ✅` : `Memuat ${noun} agar tidak buffering…`);
    $('preloadFill').style.width = `${loadingMeta ? 3 : percent}%`;
    overlay.querySelector('.preload-bar').setAttribute('aria-valuenow', String(Math.round(percent)));
    const detail = [`${Math.round(percent)}%`, `${formatSpan(buf.ahead)} termuat`];
    if (buf.known && buf.bytes) detail.push(formatBytes(buf.bytes));
    $('preloadDetail').textContent = loadingMeta ? 'Menghubungi sumber video…' : detail.join(' • ');
  }
  return show;
}

function toggleHostSheet(open) {
  const studioView = $('studioView');
  const next = open === undefined ? !studioView.classList.contains('host-sheet') : open;
  studioView.classList.toggle('host-sheet', next);
  $('btnHostSheet').setAttribute('aria-expanded', String(next));
}

function unlock() {
  // Saat intro berjalan, yang perlu dibuka kuncinya adalah pemutar intro
  const active = introInfo(room.studio)?.phase === 'play' ? introPlayer : player;
  if (active === player) {
    room.lastSeek = 0;
    seekTo(currentTarget());
  } else {
    room.introSeek = 0;
  }
  Promise.resolve(active.play()).then(() => {
    // Cadangan: browser yang tetap menolak biasanya mengizinkan putar tanpa suara
    setTimeout(() => {
      if (room && active.state() === 'blocked') {
        setMuted(true);
        active.play();
        toast('Diputar tanpa suara. Tekan tombol 🔇 untuk menyalakan.');
      }
    }, 800);
  });
}

/* ---------- Kontrol host ---------- */
function command(isPlaying, position, countdown = 0) {
  if (!room?.isHost) return;
  const session = room;
  const at = serverNow();
  const safePosition = Math.max(0, Math.min(position, player.duration() || position));

  // Terapkan langsung di layar host, lalu kirim ke server secara berurutan
  session.pending++;
  session.studio = { ...session.studio, intro: null, is_playing: isPlaying, position: safePosition, updated_at: at + countdown * 1000 };
  session.lastSeek = 0;
  follow(true);

  session.queue = session.queue.then(async () => {
    try {
      const data = await api('control', {
        room_code: session.studio.room_code,
        is_playing: isPlaying, position: safePosition, countdown, at
      });
      session.pending--;
      if (room === session) applyStudio(data.studio);
    } catch (err) {
      session.pending--;
      toast(err.message, 'error');
      if (room === session) poll();
    }
  });
}

function togglePlay() {
  if (blockedByIntro()) return;
  const { studio } = room;
  const duration = player.duration();
  let position = currentTarget();
  // Memutar ulang dari awal jika film sudah selesai
  if (!studio.is_playing && duration && position >= duration - 0.5) position = 0;
  // Memulai film dari awal: putar intro yang dicentang lebih dulu
  if (!studio.is_playing && position < 1 && selectedIntros().length) return startFilm(0);
  command(!studio.is_playing, position);
}

function skip(seconds) {
  if (blockedByIntro()) return;
  command(room.studio.is_playing, currentTarget() + seconds);
}
const sliderSeconds = () => (Number($('seekSlider').value) / 1000) * player.duration();

function updateMediaInputs() {
  const manual = $('mediaSelect').value === '';
  $('mediaTitle').hidden = !manual;
  $('mediaUrl').hidden = !manual;
  $('mediaSubtitle').hidden = !manual;
}

async function changeMedia(event) {
  event.preventDefault();
  const session = room;
  const button = event.submitter;
  button.disabled = true;
  try {
    const movieId = $('mediaSelect').value;
    const data = await api('change_media', {
      room_code: session.studio.room_code,
      movie_id: movieId,
      movie_title: $('mediaTitle').value.trim(),
      video_url: movieId ? '' : $('mediaUrl').value.trim(),
      subtitle_url: movieId ? '' : $('mediaSubtitle').value.trim()
    });
    if (room !== session) return;
    applyStudio(data.studio);
    $('mediaUrl').value = '';
    $('mediaTitle').value = '';
    $('mediaSubtitle').value = '';
    $('subtitleUrl').value = data.studio.subtitle_url || '';
    toast('Tayangan diganti. Tekan putar saat penonton siap.');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

async function kick(member) {
  if (!await confirmAction(`Keluarkan ${member.name} dari room?`, { title: 'Keluarkan penonton?', confirmLabel: 'Keluarkan' })) return;
  try {
    await api('kick', { room_code: room.studio.room_code, user_id: member.user_id });
    poll();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function closeRoom() {
  if (!await confirmAction('Akhiri room ini untuk semua penonton?', { title: 'Akhiri room?', confirmLabel: 'Akhiri room' })) return;
  const session = room;
  try {
    await api('close_room', { room_code: session.studio.room_code });
    if (room === session) leaveStudio({ notify: false });
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------- Pengaturan tampilan lokal (berlaku di perangkat sendiri saja) ---------- */
const prefs = { volume: 1, aspect: 'fit', zoom: 125, subs: true, subSize: 'm', ytcc: false, loop: false, ...store.get(PREF_KEY) };

function setMuted(muted) {
  player.setMuted(muted);
  introPlayer.setMuted(muted);
  $('btnMute').textContent = muted ? '🔇' : '🔊';
}

function applyView() {
  $('aspectSelect').value = prefs.aspect;
  $('zoomSlider').value = String(prefs.zoom);
  $('zoomValue').textContent = `${prefs.zoom}%`;
  $('zoomControl').hidden = prefs.aspect !== 'zoom';
  player.setAspect(prefs.aspect, prefs.zoom / 100);
  introPlayer.setAspect(prefs.aspect, prefs.zoom / 100);
  store.set(PREF_KEY, prefs);
}

function initViewControls() {
  $('volumeSlider').value = String(prefs.volume);
  player.setVolume(prefs.volume);
  introPlayer.setVolume(prefs.volume);
  $('volumeSlider').addEventListener('input', e => {
    prefs.volume = Number(e.target.value);
    player.setVolume(prefs.volume);
    introPlayer.setVolume(prefs.volume);
    setMuted(false);
    store.set(PREF_KEY, prefs);
  });
  $('btnMute').addEventListener('click', () => setMuted(!player.isMuted()));
  $('aspectSelect').addEventListener('change', e => { prefs.aspect = e.target.value; applyView(); });
  $('zoomSlider').addEventListener('input', e => { prefs.zoom = Number(e.target.value); applyView(); });
  applyView();

  // Subtitle: aktif/nonaktif, ukuran, dan geser waktu (hanya di perangkat sendiri)
  subs.setEnabled(prefs.subs);
  subs.setSize(prefs.subSize);
  $('subtitleSize').value = prefs.subSize;
  $('btnSubtitle').addEventListener('click', toggleSubtitles);
  $('subtitleSize').addEventListener('change', e => {
    prefs.subSize = e.target.value;
    subs.setSize(prefs.subSize);
    store.set(PREF_KEY, prefs);
  });
  $('subtitleDelay').addEventListener('change', e => subs.setDelay(Number(e.target.value)));

  $('btnFullscreen').addEventListener('click', toggleFullscreen);

  // Sembunyikan kontrol saat layar penuh dan tidak ada aktivitas
  let idleTimer;
  const wake = () => {
    const shell = $('playerShell');
    shell.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      const full = document.fullscreenElement === shell || shell.classList.contains('pseudo-fullscreen');
      if (full && !shell.querySelector('.controls:focus-within')) shell.classList.add('idle');
    }, 3000);
  };
  for (const type of ['mousemove', 'pointerdown', 'keydown']) $('playerShell').addEventListener(type, wake);
  document.addEventListener('fullscreenchange', wake);
}

function toggleSubtitles() {
  prefs.subs = !prefs.subs;
  subs.setEnabled(prefs.subs);
  updateSubtitleControls();
  store.set(PREF_KEY, prefs);
}

function toggleFullscreen() {
  const shell = $('playerShell');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (shell.classList.contains('pseudo-fullscreen')) shell.classList.remove('pseudo-fullscreen', 'idle');
  else if (shell.requestFullscreen) shell.requestFullscreen().catch(() => shell.classList.add('pseudo-fullscreen'));
  else shell.classList.add('pseudo-fullscreen'); // iPhone Safari
}

function handleKey(event) {
  if (!room || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest('input, select, textarea, dialog')) return;
  const key = event.key.toLowerCase();
  if (key === ' ' && event.target.closest('button')) return; // spasi tetap menekan tombol yang fokus
  if (key === 'f') toggleFullscreen();
  else if (key === 'm') setMuted(!player.isMuted());
  else if (key === 'c' && room.isHost && subs.has()) toggleSubtitles();
  else if (room.isHost && (key === ' ' || key === 'k')) togglePlay();
  else if (room.isHost && key === 'arrowleft') skip(-10);
  else if (room.isHost && key === 'arrowright') skip(10);
  else return;
  event.preventDefault();
}
