// Menjaga ruang nonton tetap pas di layar HP: tinggi mengikuti area yang benar-benar terlihat,
// sehingga kolom chat tidak tertutup keyboard virtual maupun bar browser.
import { $ } from './utils.js';

export function initViewport() {
  const root = document.documentElement;
  const vv = window.visualViewport;
  let tallest = Math.max(window.innerHeight, vv?.height || 0);
  let lastWidth = window.innerWidth;

  const update = () => {
    // Rotasi layar: hitung ulang tinggi acuan
    if (window.innerWidth !== lastWidth) {
      lastWidth = window.innerWidth;
      tallest = 0;
    }
    const height = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    tallest = Math.max(tallest, height, window.innerHeight);

    root.style.setProperty('--app-h', `${Math.round(height)}px`);
    root.style.setProperty('--vv-top', `${Math.round(top)}px`);

    const typing = document.activeElement === $('chatInput');
    const keyboardOpen = height < tallest - 140 || (typing && height < tallest - 80);
    root.classList.toggle('kb-open', keyboardOpen);

    if (!$('studioView').hidden) {
      // iOS menggeser halaman saat keyboard muncul; kembalikan agar tampilan tidak terpotong
      if (window.scrollY) window.scrollTo(0, 0);
      if (keyboardOpen && typing) {
        const list = $('chatMessages');
        requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
      }
    }
  };

  vv?.addEventListener('resize', update);
  vv?.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', () => setTimeout(update, 250));
  $('chatInput')?.addEventListener('focus', () => setTimeout(update, 300));
  $('chatInput')?.addEventListener('blur', () => setTimeout(update, 150));
  update();
}
