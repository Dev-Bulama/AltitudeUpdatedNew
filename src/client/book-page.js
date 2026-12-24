const box = document.querySelector('[data-buy-box]'), bar = document.querySelector('[data-buy-bar]');
const mainBtn = document.querySelector('[data-buy-btn]'), barBtn = document.querySelector('[data-bar-btn]');

// Format choice updates everything that depends on it, and the URL.
box.addEventListener('change', (e) => {
  if (e.target.name !== 'format') return;
  const d = e.target.dataset;
  for (const el of document.querySelectorAll('[data-f]')) el.textContent = d[el.dataset.f];
  mainBtn.textContent = d.cta; barBtn.textContent = d.ok === '1' ? 'Add to cart' : 'Out of stock'; mainBtn.disabled = barBtn.disabled = d.ok !== '1';
  const url = new URL(location.href); url.searchParams.set('format', e.target.value); history.replaceState({}, '', url);
});

// The bar shows only while the main button is out of sight.
new IntersectionObserver(([e]) => { bar.hidden = e.isIntersecting; }, { rootMargin: '-80px 0px 0px' }).observe(mainBtn);

const gallery = document.querySelector('[data-gallery]'), stage = gallery.querySelector('[data-stage]'), status = gallery.querySelector('[data-gallery-status]');
const views = [...gallery.querySelectorAll('[data-show-view]')];
let scene = null, wanted = 'front';
const flat = (name) => { for (const img of stage.querySelectorAll('img')) img.hidden = img.dataset.view !== name; };
async function show(name) {
  wanted = name; views.forEach((v) => v.setAttribute('aria-pressed', v.dataset.showView === name)); status.textContent = '';
  if (name !== '3d') { scene?.stop(); scene = null; flat(name); return; }
  status.textContent = 'Setting up the 3D view…';
  const sorry = () => { scene = null; if (wanted === '3d') { show('front'); status.textContent = 'This device cannot show the 3D view, so here is the cover.'; } };
  try {
    const { startHero } = await import('./hero.js');
    const force = new URLSearchParams(location.search).get('scene') === 'force';
    const s = await startHero({ hero: gallery, book: JSON.parse(gallery.dataset.book), force, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, scrollOpens: false, shade: 0.4, onFail: () => { if (scene) sorry(); } });
    if (!s) { sorry(); return; }
    if (wanted !== '3d') { s.stop(); return; }
    scene = s; status.textContent = 'Drag to turn it. Tap to open it.';
  } catch { sorry(); }
}
views.forEach((v) => v.addEventListener('click', () => { if (v.dataset.showView !== wanted) show(v.dataset.showView); }));

const player = document.querySelector('[data-player]');
if (player) {
  const audio = player.querySelector('audio'), listen = document.querySelector('[data-listen]'), play = player.querySelector('[data-play]'), seek = player.querySelector('[data-seek]'), time = player.querySelector('[data-time]');
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const toggle = () => { if (audio.paused) audio.play().catch(() => { time.textContent = 'Could not play'; }); else audio.pause(); };
  listen.addEventListener('click', () => {
    const open = player.classList.toggle('is-open'); listen.setAttribute('aria-expanded', open);
    if (open) toggle(); else audio.pause();
  });
  play.addEventListener('click', toggle);
  for (const type of ['play', 'pause', 'ended']) audio.addEventListener(type, () => {
    play.setAttribute('aria-label', audio.paused ? 'Play sample' : 'Pause sample');
    player.querySelector('[data-icon-play]').hidden = !audio.paused; player.querySelector('[data-icon-pause]').hidden = audio.paused;
  });
  audio.addEventListener('timeupdate', () => { if (audio.duration) { seek.value = (audio.currentTime / audio.duration) * 100; seek.setAttribute('aria-valuetext', clock(audio.currentTime)); time.textContent = `${clock(audio.currentTime)} / ${clock(audio.duration)}`; } });
  seek.addEventListener('input', () => { if (audio.duration) audio.currentTime = (seek.value / 100) * audio.duration; });
}
