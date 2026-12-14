// URL parameter: halaman & isi yang dibuka bisa dibagikan lewat link.
//
//   ?join=NB-ABC123          buka dialog gabung room dengan kode terisi (alias: ?room=)
//   ?movie=MOV-01            buka detail film
//   ?q=sintel                isi kolom pencarian katalog
//   ?page=profile            halaman profil
//   ?page=dashboard          dashboard host (hanya akun host)
//   ?page=dashboard&tab=rooms|catalog|playlists|stickers|intros
//   ?home=music              buka tab Musik di beranda
//
// Parameter bisa digabung, mis. ?page=dashboard&tab=catalog atau ?q=animasi&movie=MOV-03.
// Kode room tidak ikut tertulis di URL saat berada di dalam room.

export const PAGES = ['catalog', 'profile', 'dashboard'];
export const DASHBOARD_TABS = ['rooms', 'catalog', 'playlists', 'stickers', 'intros'];

const clean = (value, max) => String(value || '').trim().slice(0, max);

export function readRoute() {
  const params = new URLSearchParams(location.search);
  const page = clean(params.get('page'), 20).toLowerCase();
  const tab = clean(params.get('tab'), 20).toLowerCase();
  return {
    page: PAGES.includes(page) ? page : 'catalog',
    tab: DASHBOARD_TABS.includes(tab) ? tab : '',
    movie: clean(params.get('movie'), 40),
    home: clean(params.get('home'), 10).toLowerCase() === 'music' ? 'music' : '',
    q: clean(params.get('q'), 60),
    join: clean(params.get('join') || params.get('room'), 20).toUpperCase()
  };
}

/** Menulis parameter ke address bar. replace=true tidak menambah riwayat browser. */
export function writeRoute(values, { replace = false } = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value && !(key === 'page' && value === 'catalog')) params.set(key, value);
  }
  const query = params.toString();
  const url = location.pathname + (query ? `?${query}` : '');
  if (url === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
}
