import { can3d } from './can-3d.js';
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const root = document.documentElement;

document.addEventListener('click', (event) => {
  const t = event.target.closest('[data-open],[data-close],[data-theme-toggle]');
  if (t?.dataset.open) document.getElementById(t.dataset.open)?.showModal();
  else if (t?.hasAttribute('data-close')) t.closest('dialog').close();
  else if (t) {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    document.cookie = `theme=${root.dataset.theme};path=/;max-age=31536000;samesite=lax`;
  } else if (event.target.matches?.('dialog[open]')) event.target.close(); // backdrop
});

// Search suggestions: last request wins.
const q = document.getElementById('search-q'), results = document.getElementById('search-results');
let timer, request;
q?.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    request?.abort(); request = new AbortController();
    results.setAttribute('aria-busy', 'true');
    try {
      const res = await fetch(`/search/suggest?q=${encodeURIComponent(q.value)}`, { signal: request.signal });
      if (!res.ok) throw new Error(String(res.status));
      results.innerHTML = await res.text(); // rendered and escaped by our own server
    } catch (err) {
      if (err.name === 'AbortError') return;
      results.textContent = 'Search is not responding. Press Enter to see full results.';
    }
    results.removeAttribute('aria-busy');
  }, 180);
});

for (const form of $$('[data-newsletter]')) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const inputs = ['email', 'agree'].map((n) => form.elements[n]), button = form.querySelector('button'), message = form.querySelector('[data-message]');
    button.disabled = true; message.textContent = 'Sending…';
    try {
      const res = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' }, body: new URLSearchParams(new FormData(form)) });
      const data = await res.json();
      message.textContent = data.message; inputs.forEach((i) => i.removeAttribute('aria-invalid'));
      if (data.ok) form.reset(); else { const input = form.elements[data.field] || inputs[0]; input.setAttribute('aria-invalid', 'true'); input.focus(); }
    } catch { message.textContent = 'We could not reach the shop. Check your connection and try again.'; }
    button.disabled = false;
  });
}

for (const b of $$('[data-show-password]')) b.addEventListener('click', () => {
  const input = document.getElementById(b.dataset.showPassword), shown = input.type === 'text';
  input.type = shown ? 'password' : 'text'; b.setAttribute('aria-pressed', !shown); b.textContent = shown ? 'Show' : 'Hide';
});

if (document.querySelector('.admin,[data-print]')) import('./admin.js');
if (document.querySelector('[data-barcode],[data-png]')) import('./barcode.js');
if (document.querySelector('[data-add],[data-live],[data-autostart],[data-errors],[data-chapters],[data-people]')) import('./cart.js');
if (document.querySelector('[data-filter-form]')) import('./shop.js');
if (document.querySelector('[data-buy-box]')) import('./book-page.js');

const hero = document.querySelector('[data-hero]');
if (hero) {
  const books = JSON.parse(hero.dataset.hero), poster = hero.querySelector('[data-poster]');
  const panels = $$('[data-panel]', hero), picks = $$('[data-pick]', hero);
  let scene = null, current = 0;
  const setPoster = (b) => {
    poster.srcset = b.poster ? `${b.poster}-600.webp 600w, ${b.poster}-1000.webp 1000w` : ''; poster.src = b.poster ? `${b.poster}-1000.webp` : b.front; poster.classList.toggle('is-flat', !b.poster);
    poster.alt = `${b.title} by ${b.author}, a hardback book standing at an angle`;
  };
  const show = (i) => {
    if (i === current) return;
    current = i; const b = books[i];
    panels.forEach((p, n) => { p.hidden = n !== i; }); picks.forEach((p, n) => p.setAttribute('aria-pressed', n === i));
    hero.style.setProperty('--cover', b.color); hero.querySelector('[data-hero-status]').textContent = `Showing ${b.title}`;
    setPoster(b); scene?.show(b);
  };
  picks.forEach((p, i) => p.addEventListener('click', () => show(i)));

  // The poster is the default. 3D is an upgrade for devices that can carry it.
  const force = new URLSearchParams(location.search).get('scene') === 'force';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
  const start = async () => {
    if (!force && !can3d()) return;
    try {
      const { startHero } = await import('./hero.js');
      scene = await startHero({ hero, book: books[current], force, tour: true, onFail: () => { scene = null; } });
      if (scene && books[current] !== scene.book()) scene.show(books[current]);
    } catch (err) { console.warn('3D view unavailable, keeping the still image.', err); }
  };
  if (!calm) {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 300));
    const ready = () => new IntersectionObserver((e, io) => { if (e[0].isIntersecting) { io.disconnect(); idle(start, { timeout: 2500 }); } }).observe(hero);
    if (document.readyState === 'complete') ready(); else addEventListener('load', ready, { once: true });
  }
}

if (document.getElementById('embeds')) { const go = () => import('./embeds.js'); if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); }
if (document.querySelector('[data-free]')) import('./free.js');
if (document.querySelector('[data-audit]')) import('./audit.js');
if (document.querySelector('[data-reader]')) import('./reader.js');
if (document.querySelector('[data-sound]')) import('./sound.js');
