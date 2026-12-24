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
  for (const [text, label, act, state] of [['B', 'Bold', () => run('bold'), 'bold'], ['I', 'Italic', () => run('italic'), 'italic'], ['Heading', 'Heading', block('h2')], ['Quote', 'Quote', block('blockquote')], ['List', 'List', () => run('insertUnorderedList'), 'insertUnorderedList'], ['1, 2, 3', 'Numbered list', () => run('insertOrderedList'), 'insertOrderedList'], ['Link', 'Link', () => { const url = prompt('Where should it go? Start with / or https://'); if (url && /^(\/(?!\/)|https:\/\/|mailto:)/.test(url)) run('createLink', url); }]]) {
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
const post = (url, data, signal) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': $('input[name=_csrf]')?.value || '' }, body: JSON.stringify(data), signal });

const email = $('[data-email]');
if (email) {
  const small = innerWidth < 768, view = previewer($('[data-preview-box]'), $('[data-preview]'), small ? 375 : 700), body = email.elements.body;
  if (small) $$('[data-width]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.width === '375'));
  const draw = async () => {
    try {
      const res = await post('/admin/emails/preview', { subject: email.elements.subject.value, preview: email.elements.preview.value, body: body.value, is_marketing: email.dataset.marketing === '1' }), mail = await res.json();
      $('[data-problems]').replaceChildren(...mail.problems.map((p) => { const li = document.createElement('li'); li.textContent = p; return li; }));
      if (mail.html) { $('[data-subject]').textContent = mail.subject; view.set(mail.html); }
    } catch { $('[data-problems]').textContent = 'The preview could not load. Check your connection.'; }
  };
  email.addEventListener('input', debounce(draw, 300)); draw();
  $$('[data-tag]').forEach((b) => b.addEventListener('click', () => { body.setRangeText(b.dataset.tag, body.selectionStart, body.selectionEnd, 'end'); body.focus(); draw(); }));
}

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
      const more = el('button', { type: 'button', className: 'btn btn-line', textContent: 'Add another' }); more.addEventListener('click', () => change(() => items.push(Object.fromEntries(f.of.map((x) => [x.name, x.required ? x.label : ''])))));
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
