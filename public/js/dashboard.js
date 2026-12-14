// Halaman Dashboard Host: tab Room, Katalog Film, Playlist Musik, Stiker, dan Intro.
import { writeRoute } from './route.js';
import { catalogManager } from './dash-catalog.js';
import { introsManager } from './dash-intros.js';
import { playlistManager } from './dash-playlists.js';
import { roomsManager } from './dash-rooms.js';
import { stickerManager } from './dash-stickers.js';
import { $ } from './utils.js';

const TABS = { rooms: roomsManager, catalog: catalogManager, playlists: playlistManager, stickers: stickerManager, intros: introsManager };

let current = null;

export function initDashboard() {
  document.querySelectorAll('[data-dash-tab]').forEach(button => {
    button.addEventListener('click', () => {
      writeRoute({ page: 'dashboard', tab: button.dataset.dashTab });
      showTab(button.dataset.dashTab);
    });
  });
}

function showTab(name) {
  const tab = TABS[name] ? name : 'rooms';
  if (current) TABS[current].stop();
  current = tab;
  document.querySelectorAll('[data-dash-tab]').forEach(b => b.classList.toggle('active', b.dataset.dashTab === tab));
  TABS[tab].show($('dashPane'));
}

export const showDashboard = tab => showTab(tab);

export function hideDashboard() {
  if (current) TABS[current].stop();
  current = null;
}
