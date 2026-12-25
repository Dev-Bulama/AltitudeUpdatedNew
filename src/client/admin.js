// Admin screens: chart tips, confirmations, the page builder, the email editor.
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
$('[data-print]')?.addEventListener('click', () => print());
document.addEventListener('change', (e) => { if (e.target.matches('[data-submit]')) e.target.form.requestSubmit(); });
document.addEventListener('click', (e) => { const b = e.target.closest('[data-confirm]'); if (b && !confirm(b.dataset.confirm)) e.preventDefault(); });

const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; document.body.append(tip);
for (const el of $$('[data-tip]')) {
  const show = () => { const r = el.getBoundingClientRect(); tip.textContent = el.dataset.tip; tip.hidden = false; const half = tip.offsetWidth / 2; tip.style.left = `${Math.min(innerWidth - half - 8, Math.max(half + 8, r.left + r.width / 2))}px`; tip.style.top = `${($('.bar-fill', el) || el).getBoundingClientRect().top}px`; };
  el.addEventListener('pointerenter', show); el.addEventListener('pointerleave', () => { tip.hidden = true; });
}

/** Turns a textarea of HTML into a visual editor. The server cleans what comes back. */
function rich(area) {
  // Parsed in an inert document first, so nothing in stored text can run here.
  const parsed = new DOMParser().parseFromString(area.value, 'text/html'); parsed.querySelectorAll('script,style,iframe,object,embed,form').forEach((n) => n.remove());
  parsed.querySelectorAll('*').forEach((n) => [...n.attributes].forEach((a) => { if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name); }));
  const box = document.createElement('div'), bar = document.createElement('div'), name = area.labels?.[0]?.textContent || 'Text';
  bar.className = 'rich-tools'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Formatting');
  Object.assign(box, { className: 'input rich-body', contentEditable: 'true' }); box.setAttribute('role', 'textbox'); box.setAttribute('aria-multiline', 'true'); box.setAttribute('aria-label', name); box.append(...parsed.body.childNodes);
  const sync = () => { area.value = box.innerHTML; area.dispatchEvent(new Event('input', { bubbles: true })); }, run = (cmd, value) => { box.focus(); document.execCommand(cmd, false, value); sync(); };
  const block = (tag) => () => run('formatBlock', document.queryCommandValue('formatBlock').toLowerCase() === tag ? 'p' : tag);
  for (const [text, label, act, state] of [['B', 'Bold', () => run('bold'), 'bold'], ['I', 'Italic', () => run('italic'), 'italic'], ['Heading', 'Heading', block('h2')], ['Quote', 'Quote', block('blockquote')], ['List', 'List', () => run('insertUnorderedList'), 'insertUnorderedList'], ['1, 2, 3', 'Numbered list 1, 2, 3', () => run('insertOrderedList'), 'insertOrderedList'], ['Link', 'Link', () => { const url = prompt('Where should it go? Start with / or https://'); if (url && /^(\/(?!\/)|https:\/\/|mailto:)/.test(url)) run('createLink', url); }]]) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label); if (state) b.dataset.state = state; b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('click', act); bar.append(b);
  }
  document.addEventListener('selectionchange', () => { if (box.contains(getSelection().anchorNode)) $$('[data-state]', bar).forEach((b) => b.setAttribute('aria-pressed', document.queryCommandState(b.dataset.state))); });
  box.addEventListener('focus', () => { document.execCommand('defaultParagraphSeparator', false, 'p'); area.dispatchEvent(new Event('focus')); });
  box.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
  box.addEventListener('input', sync); area.hidden = true; area.before(bar, box); area.labels?.[0]?.addEventListener('click', () => box.focus());
}
$$('[data-rich] textarea').forEach(rich);

/** A frame drawn at a chosen width and scaled to fit its box. */
function previewer(box, frame, first) {
  let width = first; const doc = () => frame.contentDocument;
  const fit = () => { const scale = Math.min(1, box.clientWidth / width); let h = 1200; try { h = Math.max(300, doc()?.body?.scrollHeight || 1200); } catch { /* sandboxed: keep the default */ } Object.assign(frame.style, { width: `${width}px`, height: `${h}px`, transform: `scale(${scale})`, marginLeft: `${Math.max(0, (box.clientWidth - width) / 2)}px` }); box.style.height = `${Math.min(h * scale, innerHeight * 0.8)}px`; };
  $$('[data-width]').forEach((b) => b.addEventListener('click', () => { width = Number(b.dataset.width); $$('[data-width]').forEach((x) => x.setAttribute('aria-pressed', x === b)); fit(); }));
  addEventListener('resize', fit); frame.addEventListener('load', () => { fit(); setTimeout(fit, 400); });
  return { set: (html) => { frame.srcdoc = html; }, fit };
}
const debounce = (fn, ms) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };
const post = (url, data, signal) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': document.body.dataset.csrf || '' }, body: JSON.stringify(data), signal });

const email = $('[data-email]');
if (email) {
  const small = innerWidth < 768, view = previewer($('[data-preview-box]'), $('[data-preview]'), small ? 375 : 700), body = email.elements.body;
  if (small) $$('[data-width]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.width === '375'));
  const draw = async () => {
    try {
      const res = await post('/admin/emails/preview', { subject: email.elements.subject.value, preview: email.elements.preview.value, body: body.value, is_marketing: email.dataset.marketing === '1', kind: email.dataset.kind, coupon: email.elements.coupon_code?.value || '' }), mail = await res.json();
      $('[data-problems]').replaceChildren(...mail.problems.map((p) => { const li = document.createElement('li'); li.textContent = p; return li; }));
      if (mail.html) { $('[data-subject]').textContent = mail.subject; view.set(mail.html); }
    } catch { $('[data-problems]').textContent = 'The preview could not load. Check your connection.'; }
  };
  email.addEventListener('input', debounce(draw, 300)); draw();
  $$('[data-tag]').forEach((b) => b.addEventListener('click', () => { body.setRangeText(b.dataset.tag, body.selectionStart, body.selectionEnd, 'end'); body.focus(); draw(); }));
}

// Pictures are resized here, on the person's own device: the server never has
// to open one, and location data inside photos is left behind.
const WIDTHS = [200, 400, 480, 640, 800, 1200], token = () => ({ 'X-CSRF-Token': document.body.dataset.csrf || '' });
const answer = async (res) => { const r = await res.json().catch(() => ({})); if (r.problem) throw Object.assign(new Error(r.problem), { said: true }); if (!res.ok && !r.again) throw new Error(String(res.status)); return r; };
const why = (e) => (e.said ? e.message : 'That did not work. Check your connection and try again.');
async function sendPicture(file) {
  let bitmap; try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw Object.assign(new Error(`${file.name} is not a picture this browser can open. Use JPG, PNG or WebP.`), { said: true }); }
  const parts = [], { width, height } = bitmap;
  for (const w of WIDTHS) {
    const c = document.createElement('canvas'); c.width = Math.min(w, width); c.height = Math.max(1, Math.round((height * c.width) / width));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bitmap, 0, 0, c.width, c.height);
    const make = (type) => new Promise((r) => { c.toBlob(r, type, 0.84); }); let b = await make('image/webp'); if (b?.type !== 'image/webp') b = await make('image/jpeg'); parts.push([w, b]); // Safari cannot write WebP
  }
  bitmap.close(); const q = new URLSearchParams({ name: file.name.slice(-200), w: width, h: height, sizes: parts.map(([w, b]) => `${w}:${b.size}`).join() });
  return answer(await fetch(`/admin/media/images?${q}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', ...token() }, body: new Blob(parts.map(([, b]) => b)) }));
}
$$('[data-images]').forEach((box) => $('input', box).addEventListener('change', async (e) => {
  const files = [...e.target.files], say = $('[data-progress]', box); e.target.disabled = true;
  try { for (const [i, f] of files.entries()) { say.textContent = `Adding ${i + 1} of ${files.length}`; await sendPicture(f); } location.assign('/admin/media?did=saved'); } catch (err) { say.textContent = why(err); e.target.disabled = false; e.target.value = ''; }
}));
$$('[data-picture]').forEach((box) => {
  const select = $('select', box), img = $('img', box), show = () => { img.src = select.value ? `${select.value}${select.value.startsWith('/media/') ? '-400' : select.value.startsWith('/img/covers/') ? '-400' : select.value.includes('/journal-') ? '-480' : '-640'}.webp` : img.dataset.now; }; select.addEventListener('change', show);
  $('[data-image-now]', box)?.addEventListener('change', async (e) => {
    const file = e.target.files[0], say = $('[data-progress]', box); if (!file) return; say.textContent = 'Adding the picture';
    try { const { base } = await sendPicture(file); $$('[data-picture] select').forEach((s) => s.append(new Option(file.name, base))); select.value = base; show(); say.textContent = 'Added. Save to use it.'; } catch (err) { say.textContent = why(err); } e.target.value = '';
  });
});

/** Sends a large file in pieces, trying again when the connection drops. */
async function sendFile(file, purpose, book, onmove, item = null) {
  const json = (url, data) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...token() }, body: JSON.stringify(data) }).then(answer), PIECE = 5 * 1024 * 1024;
  const seconds = purpose === 'audio' ? await new Promise((r) => { const a = new Audio(), end = (v) => { URL.revokeObjectURL(a.src); r(v); }; a.preload = 'metadata'; a.onloadedmetadata = () => end(Number.isFinite(a.duration) ? a.duration : null); a.onerror = () => end(null); setTimeout(end, 5000, null); a.src = URL.createObjectURL(file); }) : null;
  const start = await json('/admin/media/uploads', { name: file.name.slice(-200), size: file.size, purpose, book_id: book }); let at = start.received, tries = 0;
  while (at < file.size) {
    onmove(at / file.size);
    try { const r = await answer(await fetch(`/admin/media/uploads/${start.id}?offset=${at}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', ...token() }, body: file.slice(at, at + PIECE) })); if (r.received > at) tries = 0; else if ((tries += 1) > 6) throw Object.assign(new Error(r.message || 'The server did not accept that file.'), { said: true }); if (r.received !== undefined) at = r.received; } catch (err) {
      if (err.said || (tries += 1) > 6) throw err;
      await new Promise((r) => { setTimeout(r, 1000 * 2 ** tries); }); at = (await json('/admin/media/uploads', { name: file.name.slice(-200), size: file.size, purpose, book_id: book }).catch(() => ({ received: at }))).received;
    }
  }
  onmove(1); return json(`/admin/media/uploads/${start.id}`, { seconds, item });
}
$$('[data-upload]').forEach((box) => $('input', box).addEventListener('change', async (e) => {
  const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })), say = $('[data-progress]', box), bar = $('progress', box); if (!files.length) return;
  const stay = (ev) => ev.preventDefault(); addEventListener('beforeunload', stay); e.target.disabled = true; bar.hidden = false;
  try { for (const [i, f] of files.entries()) await sendFile(f, box.dataset.upload, Number(box.dataset.book) || null, (part) => { bar.value = (i + part) / files.length; say.textContent = `${f.name}: ${Math.round(part * 100)}%`; }, box.dataset.item); removeEventListener('beforeunload', stay); location.assign(`${location.pathname}?did=saved`); } catch (err) { removeEventListener('beforeunload', stay); say.textContent = why(err); e.target.disabled = false; e.target.value = ''; bar.hidden = true; }
}));
$('[data-csv] input[type=file]')?.addEventListener('change', async (e) => { const form = e.target.form, f = e.target.files[0]; $('input[name=csv]', form).value = f ? await f.text() : ''; $('button', form).disabled = !f; });

const builder = $('[data-builder]');
if (builder) {
  const { types, blanks, choices, ...start } = JSON.parse(builder.dataset.builder), list = $('[data-list]'), error = $('[data-preview-error]'), status = $('[data-status]');
  let sections = start.sections, open = null, history = [], request;
  const narrow = innerWidth < 768, view = previewer($('[data-preview-box]'), $('[data-preview]'), narrow ? 390 : 1280);
  if (narrow) $$('[data-width]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.width === '390'));
  const draw = async () => {
    request?.abort(); request = new AbortController(); $('[data-json]').value = JSON.stringify(sections);
    try {
      const res = await post('/admin/pages/preview', { sections }, request.signal);
      if (res.status === 422) { const p = await res.json(); error.textContent = `${types[sections[p.section]?.type]?.label || 'A section'}: ${p.message}`; error.hidden = false; return; }
      if (!res.ok) throw new Error(String(res.status));
      error.hidden = true; const top = $('[data-preview]').parentElement.scrollTop; view.set((await res.text()).replace(/<script[\s\S]*?<\/script>/g, '').replace(/ autofocus(?=[\s>])/g, '').replace('<html lang="en"', `<html lang="en" class="js" data-theme="${document.documentElement.dataset.theme}"`)); $('[data-preview]').parentElement.scrollTop = top;
    } catch (e) { if (e.name !== 'AbortError') { error.textContent = 'The preview could not load. Your changes are still here.'; error.hidden = false; } }
  };
  const later = debounce(draw, 350);
  const remember = () => { history.push(JSON.stringify(sections)); if (history.length > 50) history.shift(); $('[data-undo]').disabled = false; };
  const change = (fn, say) => { remember(); fn(); render(); draw(); if (say) status.textContent = say; };
  $('[data-undo]').addEventListener('click', () => { sections = JSON.parse(history.pop()); $('[data-undo]').disabled = !history.length; render(); draw(); status.textContent = 'Undone'; });

  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  let uid = 0;
  /** An input bound to obj[f.name]. */
  function field(f, obj) {
    const id = `b-${uid += 1}`, label = el('label', { htmlFor: id, textContent: f.label }), touch = (v) => { obj[f.name] = v; later(); }, wrap = (input) => el('div', { className: 'field' }, label, input);
    const begin = (n) => { n.addEventListener('focus', () => remember(), { once: true }); return n; };
    const select = (rows, value, set, blank) => { const s = el('select', { className: 'input select', id }); if (blank) s.append(el('option', { value: '', textContent: blank })); rows.forEach(([v, l]) => s.append(el('option', { value: v, textContent: l, selected: String(v) === String(value) }))); s.addEventListener('change', () => set(s.value)); return begin(s); };
    if (f.kind === 'choice') return wrap(select(Object.entries(f.choices), obj[f.name], touch));
    if (f.kind === 'book' || f.kind === 'author') return wrap(select(choices[`${f.kind}s`], obj[f.name], (v) => touch(Number(v)), 'Choose one'));
    if (f.kind === 'image') return wrap(select(choices.images.concat(obj[f.name] && !choices.images.some(([v]) => v === obj[f.name]) ? [[obj[f.name], obj[f.name].split('/').pop()]] : []), obj[f.name], touch, 'No image'));
    if (f.kind === 'file') return wrap(select(choices.files.concat(obj[f.name] && !choices.files.some(([v]) => v === obj[f.name]) ? [[obj[f.name], obj[f.name].split('/').pop()]] : []), obj[f.name], touch, 'No video'));
    if (['books', 'reviews', 'collections'].includes(f.kind)) {
      const set = el('fieldset', {}, el('legend', { className: 'font-semibold', textContent: f.label })), box = el('div', { className: 'mt-1 max-h-56 overflow-auto border border-border px-3' });
      choices[f.kind].forEach(([v, l]) => { const c = el('input', { type: 'checkbox', checked: (obj[f.name] || []).includes(v) }); c.addEventListener('change', () => { remember(); const now = (obj[f.name] || []).filter((x) => x !== v); touch(c.checked ? [...now, v] : now); }); box.append(el('label', { className: 'check' }, c, l)); });
      set.append(box); return set;
    }
    if (f.kind === 'link') {
      const link = obj[f.name] || { label: '', url: '' }, sync = () => touch(link.label && link.url ? link : null), a = el('input', { className: 'input', id, value: link.label, placeholder: 'Link text' }), b = el('input', { className: 'input', value: link.url, placeholder: '/shop' });
      b.setAttribute('aria-label', `${f.label}, goes to`); a.addEventListener('input', () => { link.label = a.value; sync(); }); b.addEventListener('input', () => { link.url = b.value; sync(); }); return el('div', { className: 'field' }, label, begin(a), begin(b));
    }
    if (f.kind === 'list') {
      const items = obj[f.name] ||= [], box = el('div', { className: 'grid gap-3' });
      items.forEach((item, i) => { const rm = el('button', { type: 'button', className: 'link', textContent: `Remove ${i + 1}` }); rm.addEventListener('click', () => change(() => items.splice(i, 1))); box.append(el('div', { className: 'grid gap-3 border-l-2 border-border pl-3' }, ...f.of.map((x) => field(x, item)), rm)); });
      const more = el('button', { type: 'button', className: 'btn btn-line', textContent: 'Add another' }); more.addEventListener('click', () => change(() => items.push(Object.fromEntries(f.of.map((x) => [x.name, x.kind === 'link' ? null : x.kind === 'url' ? '/shop' : x.required ? x.label : ''])))));
      return el('fieldset', {}, el('legend', { className: 'mb-2 font-semibold', textContent: f.label }), box, el('div', { className: 'mt-3' }, more));
    }
    const long = f.kind === 'area' || f.kind === 'rich', input = el(long ? 'textarea' : 'input', { className: 'input', id, value: obj[f.name] ?? '' });
    if (long) input.rows = f.kind === 'rich' ? 8 : 3; if (f.kind === 'number') { input.type = 'number'; input.min = 1; input.max = 12; }
    input.addEventListener('input', () => touch(f.kind === 'number' ? Number(input.value) : input.value)); const out = wrap(begin(input)); if (f.kind === 'rich') rich(input); return out;
  }

  const icon = { up: 'M12 20V5M6 11l6-6 6 6', down: 'M12 4v15M6 13l6 6 6-6', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', bin: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01' };
  const tool = (name, label, onclick, disabled = false) => { const b = el('button', { type: 'button', className: 'icon-btn', disabled }); b.setAttribute('aria-label', label); b.innerHTML = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'grip' ? 3 : 1.7}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icon[name]}"/></svg>`; if (disabled) b.style.opacity = 0.3; b.dataset.tool = name; if (onclick) b.addEventListener('click', onclick); return b; };
  const newId = () => { let n = 1; while (sections.some((s) => s.id === `s${n}`)) n += 1; return `s${n}`; };
  const move = (from, to, name) => change(() => { sections.splice(to, 0, ...sections.splice(from, 1)); }, `${name} moved to place ${to + 1} of ${sections.length}`);

  function render(focus) {
    list.replaceChildren(...sections.map((s, i) => {
      const name = types[s.type].label, title = s.props.heading || (s.props.body && s.type === 'quote' ? s.props.body : ''), isOpen = open === s.id, li = el('li', { className: `b-item${isOpen ? ' is-open' : ''}${s.is_hidden ? ' is-off' : ''}` }); li.dataset.id = s.id;
      const toggle = el('button', { type: 'button', className: 'min-h-14 min-w-0 flex-1 py-2 text-left' }, el('span', { className: 'block font-semibold', textContent: name + (s.is_hidden ? ', hidden' : '') }), el('span', { className: 'block truncate text-[0.9rem] text-muted', textContent: title })); toggle.setAttribute('aria-expanded', isOpen);
      toggle.addEventListener('click', () => { open = isOpen ? null : s.id; render(); $(`[data-id="${s.id}"] [aria-expanded]`, list).focus(); });
      const grip = tool('grip', `Drag ${name}`); grip.classList.add('b-grip'); grip.tabIndex = -1; drag(grip, li, i, name);
      li.append(el('div', { className: 'b-head' }, grip, toggle));
      if (isOpen) {
        const go = (to, t) => { move(i, to, name); $(`[data-id="${s.id}"] [data-tool=${t}]`, list)?.focus(); };
        li.append(el('div', { className: 'flex border-t border-border px-1' }, tool('up', `Move ${name} up`, () => go(i - 1, 'up'), !i), tool('down', `Move ${name} down`, () => go(i + 1, 'down'), i === sections.length - 1), tool('copy', `Duplicate ${name}`, () => change(() => { const c = structuredClone(s); c.id = newId(); sections.splice(i + 1, 0, c); open = c.id; }, `${name} duplicated`)), tool('eye', s.is_hidden ? `Show ${name}` : `Hide ${name}`, () => change(() => { s.is_hidden = !s.is_hidden; }, s.is_hidden ? 'Shown' : 'Hidden')), tool('bin', `Delete ${name}`, () => change(() => { sections.splice(i, 1); open = null; }, `${name} deleted. Undo brings it back.`))));
        li.append(el('div', { className: 'grid gap-4 p-4' }, ...types[s.type].fields.map((f) => field(f, s.props))));
      }
      return li;
    }));
    if (focus) $(focus, list)?.focus();
  }
  function drag(grip, li, from, name) {
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); li.classList.add('is-drag'); const stop = new AbortController(), on = { signal: stop.signal };
      const finish = (keep) => { stop.abort(); li.classList.remove('is-drag'); const to = [...list.children].indexOf(li); if (keep && to !== from) move(from, to, name); else render(); };
      // Listen on the document: moving the row in the page would drop a pointer capture.
      document.addEventListener('pointermove', (m) => { const others = [...list.children].filter((x) => x !== li); list.insertBefore(li, others.find((x) => { const r = x.getBoundingClientRect(); return m.clientY < r.top + r.height / 2; }) || null); }, on);
      document.addEventListener('pointerup', () => finish(true), on); document.addEventListener('pointercancel', () => finish(false), on);
    });
  }
  $('[data-add-section]').addEventListener('click', () => { const type = $('[data-add-type]').value; change(() => { const s = { id: newId(), type, is_hidden: false, props: structuredClone(blanks[type]) }; sections.push(s); open = s.id; }, `${types[type].label} added at the end`); $(`[data-id="${open}"]`, list).scrollIntoView({ block: 'center' }); });
  // Unsaved work is worth a warning; saving is not.
  let leaving = false; builder.addEventListener('submit', () => { leaving = true; }); addEventListener('beforeunload', (e) => { if (history.length && !leaving) e.preventDefault(); });
  render(); draw();
}
