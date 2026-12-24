// Reads an EPUB in the page. The file is unpacked here, and only its words,
// pictures and simple structure are used, drawn in the shop's own type.
import { strFromU8, unzipSync } from 'fflate';
import { placeKeeper } from './save-place.js';

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const root = document.querySelector('[data-reader]'), $ = (s) => root.querySelector(s), text = $('[data-text]'), status = $('[data-status]'), nav = $('[data-nav]');
const keeper = placeKeeper({ book: root.dataset.book, kind: 'ebook', token: root.dataset.token });

// ---- How it looks. Kept in this browser.
const look = { size: 100, font: 'serif' }; try { Object.assign(look, JSON.parse(localStorage.getItem('reader') || '{}')); } catch { /* damaged or blocked */ }
const dress = () => { look.size = Math.min(180, Math.max(80, Number(look.size) || 100)); text.style.fontSize = `${look.size}%`; text.classList.toggle('is-sans', look.font === 'sans'); $('[data-size-now]').textContent = `${look.size}%`; $('[data-font]').value = look.font === 'sans' ? 'sans' : 'serif'; try { localStorage.setItem('reader', JSON.stringify(look)); } catch { /* fine */ } };
const keepPlace = (change) => { const f = fraction(); change(); dress(); go(f); };
root.querySelectorAll('[data-size]').forEach((b) => b.addEventListener('click', () => keepPlace(() => { look.size += Number(b.dataset.size) * 10; })));
$('[data-font]').addEventListener('change', (e) => keepPlace(() => { look.font = e.target.value; }));

// ---- The place in a chapter, from 0 to 1.
const room = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
const fraction = () => Math.min(1, Math.max(0, scrollY / room())), go = (f) => scrollTo({ top: f * room(), behavior: 'instant' });
dress();

if (root.dataset.src) open().catch((err) => { console.error(err); text.replaceChildren(); status.textContent = ''; const p = document.createElement('p'); p.className = 'notice notice-bad'; p.textContent = 'We could not open this file here. You can still download it from My Library and read it in another app.'; text.append(p); });
else { const show = () => { $('[data-percent]').textContent = `${Math.round(fraction() * 100)}%`; }; addEventListener('scroll', show, { passive: true }); show(); }

async function open() {
  const res = await fetch(root.dataset.src); if (!res.ok) throw new Error(`The file answered ${res.status}`);
  const zip = new Uint8Array(await res.arrayBuffer()), some = (test) => unzipSync(zip, { filter: (f) => test(f.name) }), xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const words = some((n) => /\.(x?html?|xml|opf|ncx)$/i.test(n)), read = (n) => (words[n] ? strFromU8(words[n]) : '');
  const resolve = (from, to) => { const [path, hash = ''] = to.split('#'); if (!path) return [from, hash]; const parts = from.split('/').slice(0, -1); for (const p of decode(path).split('/')) if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p); return [parts.join('/'), hash]; };
  const all = (doc, name) => [...doc.getElementsByTagNameNS('*', name)];
  const opfPath = all(xml(read('META-INF/container.xml')), 'rootfile')[0]?.getAttribute('full-path'), opf = xml(read(opfPath));
  const items = new Map(all(opf, 'item').map((i) => [i.getAttribute('id'), { path: resolve(opfPath, i.getAttribute('href') || '')[0], type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' }]));
  const spine = all(opf, 'itemref').map((r) => items.get(r.getAttribute('idref'))).filter((i) => i && words[i.path]).map((i) => ({ ...i, title: '', weight: words[i.path].length }));
  if (!spine.length) throw new Error('No chapters in this file'); const total = spine.reduce((n, s) => n + s.weight, 0), types = new Map([...items.values()].map((i) => [i.path, i.type]));

  // Contents: the newer list if there is one, else the older kind.
  const navItem = [...items.values()].find((i) => /\bnav\b/.test(i.props)), ncx = [...items.values()].find((i) => /ncx/.test(i.type)), contents = [];
  if (navItem && read(navItem.path)) { const list = new DOMParser().parseFromString(read(navItem.path), 'text/html'), toc = [...list.querySelectorAll('nav')].find((n) => /toc/.test(n.getAttribute('epub:type') || n.getAttribute('role') || '')) || list.querySelector('nav'); toc?.querySelectorAll('a[href]').forEach((a) => { let depth = 0; for (let e = a.closest('ol'); e && e !== toc; e = e.parentElement.closest('ol')) depth += 1; contents.push({ title: a.textContent.trim(), to: resolve(navItem.path, a.getAttribute('href')), depth }); }); }
  if (!contents.length && ncx) all(xml(read(ncx.path)), 'navPoint').forEach((p) => contents.push({ title: all(p, 'text')[0]?.textContent.trim(), to: resolve(ncx.path, all(p, 'content')[0]?.getAttribute('src') || ''), depth: 1 }));
  for (const c of contents) { c.index = spine.findIndex((s) => s.path === c.to[0]); if (c.index >= 0) spine[c.index].title ||= c.title; }
  const listed = contents.filter((c) => c.index >= 0 && c.title), box = $('[data-contents]');
  if (listed.length) box.replaceChildren(...listed.map((c) => { const li = document.createElement('li'), b = document.createElement('button'); b.type = 'button'; b.className = 'reader-entry'; b.style.paddingLeft = `${(c.depth - 1) * 1.2}rem`; b.textContent = c.title; b.dataset.index = c.index; b.addEventListener('click', () => { b.closest('dialog').close(); show(c.index, 0, c.to[1]); }); li.append(b); return li; }));

  const KEEP = new Set('p h1 h2 h3 h4 h5 h6 em strong i b u s small sub sup span div section article blockquote q cite ul ol li dl dt dd br hr figure figcaption table caption thead tbody tr th td pre code a ruby rt rp abbr aside header footer'.split(' ')), DROP = new Set('script style iframe object embed form input button video audio link meta title head template noscript math'.split(' '));
  let urls = [], now = 0, ready = false;
  function clean(node, path) {
    if (node.nodeType === 3) return document.createTextNode(node.data); if (node.nodeType !== 1) return null;
    const tag = node.localName.toLowerCase(); if (DROP.has(tag)) return null;
    if (tag === 'img' || tag === 'image') { const [file] = resolve(path, node.getAttribute('src') || node.getAttribute('xlink:href') || node.getAttribute('href') || ''), type = types.get(file) || ''; if (!type.startsWith('image/')) return null; const data = some((n) => n === file)[file]; if (!data) return null; const img = document.createElement('img'); img.src = URL.createObjectURL(new Blob([data], { type })); img.alt = node.getAttribute('alt') || ''; urls.push(img.src); return img; }
    const el = KEEP.has(tag) ? document.createElement(tag) : document.createDocumentFragment();
    if (el.nodeType === 1) {
      const id = node.getAttribute('id'); if (id) el.id = `b-${id}`; for (const a of ['lang', 'dir', 'colspan', 'rowspan', 'start']) if (node.hasAttribute(a)) el.setAttribute(a, node.getAttribute(a));
      if (tag === 'a') { const href = node.getAttribute('href') || ''; if (/^(https?:|mailto:)/i.test(href)) { el.href = href; el.target = '_blank'; el.rel = 'noopener noreferrer'; } else if (href && !/^[a-z][a-z0-9+.-]*:/i.test(href)) { const [file, hash] = resolve(path, href), index = spine.findIndex((s) => s.path === file); if (index >= 0) { el.href = `#${hash}`; el.addEventListener('click', (e) => { e.preventDefault(); show(index, 0, hash); }); } } }
    }
    for (const c of node.childNodes) { const k = clean(c, path); if (k) el.append(k); } return el;
  }
  const label = () => spine[now].title || spine.slice(0, now).findLast((s) => s.title)?.title || `Part ${now + 1}`;
  const percent = () => { const f = document.documentElement.scrollHeight <= innerHeight + 4 ? 1 : fraction(); return Math.min(100, ((spine.slice(0, now).reduce((n, s) => n + s.weight, 0) + spine[now].weight * f) / total) * 100); };
  const where = () => { $('[data-where]').textContent = label(); $('[data-percent]').textContent = `${Math.floor(percent())}%`; };
  const save = (leaving) => { if (ready) keeper.save({ spot: `${now}:${fraction().toFixed(4)}`, percent: percent(), label: label() }, leaving); };
  function show(index, at = 0, hash = '') {
    now = index; urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
    const source = read(spine[now].path); let doc = new DOMParser().parseFromString(source, 'application/xhtml+xml'); if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(source, 'text/html');
    text.replaceChildren(...[...(doc.body || doc.getElementsByTagNameNS('*', 'body')[0]).childNodes].map((n) => clean(n, spine[now].path)).filter(Boolean));
    status.textContent = ''; nav.hidden = false; nav.querySelector('[data-turn="-1"]').disabled = !now; nav.querySelector('[data-turn="1"]').disabled = now === spine.length - 1;
    box.querySelectorAll('[data-index]').forEach((b) => b.toggleAttribute('aria-current', Number(b.dataset.index) === now));
    const place = () => { const el = hash && document.getElementById(`b-${hash}`); if (el) { el.scrollIntoView(); scrollBy(0, -80); } else go(at); where(); }; place();
    // Pictures change the height as they arrive, so find the place again.
    const pics = [...text.querySelectorAll('img')]; if (pics.length && (at || hash)) Promise.all(pics.map((i) => i.decode().catch(() => {}))).then(place); ready = true; save();
  }
  const turn = (d) => { if (spine[now + d]) { show(now + d); document.getElementById('main').focus({ preventScroll: true }); } };
  nav.querySelectorAll('[data-turn]').forEach((b) => b.addEventListener('click', () => turn(Number(b.dataset.turn))));
  addEventListener('keydown', (e) => { if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return; if (e.key === 'ArrowRight') turn(1); if (e.key === 'ArrowLeft') turn(-1); });
  let timer; addEventListener('scroll', () => { where(); clearTimeout(timer); timer = setTimeout(save, 1200); }, { passive: true });
  addEventListener('pagehide', () => save(true)); document.addEventListener('visibilitychange', () => { if (document.hidden) save(true); });
  const [, i, f] = /^(\d+):([\d.]+)$/.exec(root.dataset.spot || keeper.local()) || []; show(spine[i] ? Number(i) : 0, Math.min(1, Number(f) || 0));
}

// ---- A passage worth keeping goes into the reading journal.
const keep = $('[data-keep]');
if (keep) {
  let words = ''; document.addEventListener('selectionchange', () => { const s = getSelection(); words = !s.isCollapsed && text.contains(s.anchorNode) ? s.toString().trim().slice(0, 4000) : ''; keep.hidden = words.length < 3; });
  keep.addEventListener('pointerdown', (e) => e.preventDefault()); // keeps the selection
  keep.addEventListener('click', async () => { if (!words) return; const body = new URLSearchParams({ _csrf: root.dataset.token, book: root.dataset.book, kind: 'Passage', body: words }); const ok = await fetch('/account/journal', { method: 'POST', body }).then((r) => r.ok, () => false); getSelection().removeAllRanges(); status.textContent = ok ? 'Saved to your reading journal.' : 'That could not be saved. Try again.'; setTimeout(() => { status.textContent = ''; }, 4000); });
}
