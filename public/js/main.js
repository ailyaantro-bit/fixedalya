// Titik masuk aplikasi: mengatur perpindahan antar halaman dan URL parameter.
import { api, hasToken, setToken, setUnauthorizedHandler } from './api.js';
import { initAuth, showAuth } from './auth.js';
import { applySearch, hideCatalog, initCatalog, join, openJoin, openMovieById, resetCatalog, setHomeTab, showCatalog } from './catalog.js';
import { initChat } from './chat.js';
import { hideDashboard, initDashboard, showDashboard } from './dashboard.js';
import { initProfile, showProfile } from './profile.js';
import { readRoute, writeRoute } from './route.js';
import { enterStudio, forgetRoom, initStudio, leaveStudio, savedRoomCode } from './studio.js';
import { $, store, toast } from './utils.js';
import { initViewport } from './viewport.js';

let user = null;
let lastRoute = { page: 'catalog', tab: '' }; // halaman terakhir sebelum masuk room

const inStudio = () => !$('studioView').hidden;

/* ---------- Navbar & menu user ---------- */
function updateNav() {
  const host = user.role === 'host';
  $('navAvatar').textContent = user.avatar;
  $('navName').textContent = user.name;
  $('navRole').textContent = host ? 'Host' : 'Penonton';
  $('navRole').classList.toggle('host', host);
  $('btnOpenCreate').hidden = !host;
  document.querySelectorAll('[data-host-only]').forEach(item => { item.hidden = !host; });
}

function toggleMenu(open) {
  if (open) $('userMenuList').style.setProperty('--menu-top', `${Math.round($('btnUserMenu').getBoundingClientRect().bottom + 8)}px`);
  $('userMenuList').hidden = !open;
  $('btnUserMenu').setAttribute('aria-expanded', String(open));
}

function initNav() {
  $('btnUserMenu').addEventListener('click', () => toggleMenu($('userMenuList').hidden));
  document.addEventListener('click', event => {
    if (!event.target.closest('.menu')) toggleMenu(false);
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') toggleMenu(false); });

  document.querySelectorAll('[data-nav]').forEach(link => {
    link.addEventListener('click', event => {
      event.preventDefault();
      go(link.dataset.nav);
    });
  });
}

/* ---------- Perpindahan halaman ---------- */
function go(page, tab = '') {
  writeRoute({ page, tab: page === 'dashboard' ? tab : '' });
  showPage(page, { tab });
}

async function showPage(name, route = {}) {
  if (!user) return;
  if (name === 'dashboard' && user.role !== 'host') {
    toast('Dashboard hanya untuk akun Host.', 'error');
    name = 'catalog';
    writeRoute({}, { replace: true });
  }
  lastRoute = { page: name, tab: route.tab || '' };
  toggleMenu(false);
  $('appNav').hidden = false;
  $('siteFooter').hidden = false;
  $('searchInput').hidden = name !== 'catalog';
  $('profileView').hidden = name !== 'profile';
  $('dashboardView').hidden = name !== 'dashboard';
  window.scrollTo(0, 0);

  if (name !== 'dashboard') hideDashboard();
  if (name === 'catalog') {
    setHomeTab(route.home || 'film');
    applySearch(route.q || '');
    await showCatalog(user);
    if (route.movie && lastRoute.page === 'catalog') openMovieById(route.movie);
  } else {
    hideCatalog();
  }
  if (name === 'profile') showProfile(user);
  if (name === 'dashboard') showDashboard(route.tab);
}

function enterRoom(studio) {
  hideCatalog();
  hideDashboard();
  $('appNav').hidden = true;
  $('siteFooter').hidden = true;
  $('profileView').hidden = true;
  $('dashboardView').hidden = true;
  enterStudio(studio, user);
}

function signOut(message = '') {
  user = null; // dikosongkan dulu agar leaveStudio tidak membuka katalog lagi
  leaveStudio({ notify: false });
  forgetRoom();
  setToken('');
  resetCatalog();
  hideDashboard();
  for (const id of ['appNav', 'profileView', 'dashboardView', 'siteFooter']) $(id).hidden = true;
  writeRoute({}, { replace: true });
  showAuth(message);
}

async function start(signedInUser) {
  user = signedInUser;
  $('authView').hidden = true;
  updateNav();

  const route = readRoute();
  const saved = savedRoomCode();

  // Link undangan (?join=KODE): buka dialog kode yang sudah terisi
  if (route.join) {
    writeRoute({ ...route, join: '', page: route.page }, { replace: true });
    showPage(route.page, route);
    openJoin(null, route.join);
    return;
  }
  // Setelah refresh, masuk kembali ke room sebelumnya
  if (saved) {
    const loading = showPage('catalog');
    await loading; // daftar film diperlukan untuk panel host
    try {
      await join(saved);
    } catch (err) {
      forgetRoom();
      toast(err.message, 'error');
    }
    return;
  }
  showPage(route.page, route);
}

/* ---------- Persetujuan pertama kali ---------- */
const CONSENT_KEY = 'nobar_consent_v1';

function initConsent() {
  $('footerYear').textContent = String(new Date().getFullYear());
  if (store.get(CONSENT_KEY)) return;
  const dialog = $('consentDialog');
  // Tidak bisa ditutup dengan Esc / klik di luar: pengguna harus memilih
  dialog.addEventListener('cancel', event => event.preventDefault());
  $('consentAccept').addEventListener('click', () => {
    store.set(CONSENT_KEY, { accepted: true, at: Date.now() });
    dialog.close();
  });
  // Jika tertutup tanpa persetujuan (mis. lewat Esc), tampilkan lagi
  dialog.addEventListener('close', () => { if (!store.get(CONSENT_KEY)) dialog.showModal(); });
  $('consentDecline').addEventListener('click', () => {
    // Tidak setuju: tinggalkan situs dengan sopan
    if (history.length > 1) history.back();
    else location.replace('about:blank');
  });
  dialog.showModal();
}

async function boot() {
  initViewport();
  initConsent();
  registerCache();
  initAuth(start);
  initChat();
  initNav();
  initDashboard();
  initProfile({
    onUserChange: updated => {
      user = updated;
      updateNav();
    }
  });
  initStudio({ onExit: () => { if (user) showPage(lastRoute.page, lastRoute); } });
  initCatalog({ onEnterRoom: enterRoom });
  $('btnLogout').addEventListener('click', () => {
    api('logout').catch(() => {});
    signOut();
  });
  setUnauthorizedHandler(message => { if (user) signOut(message); });

  // Tombol back/forward browser mengikuti URL parameter
  window.addEventListener('popstate', () => {
    if (!user || inStudio()) return;
    const route = readRoute();
    showPage(route.page, route);
    if (route.join) openJoin(null, route.join);
  });

  if (!hasToken()) {
    $('bootView').hidden = true;
    return showAuth();
  }
  try {
    const data = await api('me');
    $('bootView').hidden = true;
    start(data.user);
  } catch (err) {
    $('bootView').hidden = true;
    if (err.code === 'UNAUTHORIZED') setToken('');
    showAuth(err.message);
  }
}

/** Service worker kecil: menyimpan potongan film (HLS) di cache browser supaya tonton ulang/seek tidak mengunduh lagi. */
function registerCache() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot();
