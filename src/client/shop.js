// Filters without a page reload. The URL stays the source of truth, and the
// form still works as a plain GET if any of this fails.
const form = document.querySelector('[data-filter-form]'), sheet = document.getElementById('filters');
const results = () => document.getElementById('results');
let request, timer;

function formUrl() {
  const data = new FormData(form), qs = new URLSearchParams();
  for (const [k, v] of data) if (v !== '' && !(k === 'sort' && v === 'bestselling')) qs.append(k, v);
  return form.getAttribute('action') + (qs.size ? `?${qs}` : '');
}
function syncForm(doc) {
  // After removing a chip or going Back, the form must match the new URL.
  for (const next of doc.querySelectorAll('[data-filter-form] input, #sort')) {
    if (next.id === 'sort') continue; // swapped with the results
    const mine = [...form.elements].find((e) => e.name === next.name && (e.type === 'checkbox' || e.type === 'radio' ? e.value === next.value : true));
    if (mine) { mine.checked = next.checked; if (!/checkbox|radio/.test(mine.type) && mine !== document.activeElement) mine.value = next.value; }
  }
  const view = doc.querySelector('[data-filter-form] [name=view]'), mine = form.querySelector('[name=view]');
  if (view && !mine) form.append(view.cloneNode()); else if (!view) mine?.remove();
}
async function go(url, { push = true, top = false, sync = true } = {}) {
  request?.abort(); request = new AbortController(); const { signal } = request;
  results().setAttribute('aria-busy', 'true');
  try {
    const res = await fetch(url, { signal }); if (!res.ok) throw new Error(String(res.status));
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html'), fresh = doc.getElementById('results'), focus = document.activeElement?.id;
    results().replaceWith(fresh); document.title = doc.title; document.querySelector('h1').textContent = fresh.dataset.title;
    form.querySelector('[data-show]').textContent = doc.querySelector('[data-show]').textContent;
    if (sync) syncForm(doc);
    if (push) history.pushState({}, '', url);
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
    if (top) { fresh.tabIndex = -1; fresh.focus({ preventScroll: true }); fresh.scrollIntoView({ block: 'start' }); }
  } catch (err) { if (err.name !== 'AbortError') location.assign(url); }
}
const fromForm = (wait) => { clearTimeout(timer); timer = setTimeout(() => go(formUrl(), { sync: false }), wait); };
form.addEventListener('input', (e) => fromForm(/search|number/.test(e.target.type) ? 400 : 0));
form.addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(timer); go(formUrl(), { sync: false }); if (sheet.open) sheet.close(); });
document.addEventListener('change', (e) => { if (e.target.id === 'sort') fromForm(0); });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-swap]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault(); go(a.href, { top: a.dataset.swap === 'top' });
});
addEventListener('popstate', () => go(location.href, { push: false }));
// The sheet is modal only on phones; close it if the window grows past them.
matchMedia('(min-width: 1024px)').addEventListener('change', (e) => { if (e.matches && sheet.open) sheet.close(); });
