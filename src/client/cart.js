// Cart, checkout and bulk forms without full reloads. The server renders every
// price; this only posts the form and swaps the parts marked data-part.
const badge = (count) => {
  const el = document.querySelector('[data-cart-badge]'); if (!el) return;
  el.textContent = count > 99 ? '99+' : count; el.hidden = !count;
  document.querySelector('[data-cart-link]').setAttribute('aria-label', `Cart, ${count ? `${count} ${count === 1 ? 'item' : 'items'}` : 'empty'}`);
};

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-add]'); if (!form) return;
  e.preventDefault(); const buttons = [...document.querySelectorAll(`#${form.id} button:not([type]), button[form="${form.id}"]`)];
  buttons.forEach((b) => { b.disabled = true; });
  try {
    const res = await fetch(form.getAttribute('action'), { method: 'POST', headers: { 'X-Fragment': '1' }, body: new URLSearchParams(new FormData(form)) });
    if (res.status >= 500) throw new Error(String(res.status));
    const dialog = document.getElementById('cart-added'), box = dialog.querySelector('[data-cart-added]');
    box.innerHTML = await res.text(); const count = box.querySelector('[data-count]'); if (count) badge(Number(count.dataset.count));
    dialog.showModal();
  } catch { form.submit(); return; }
  buttons.forEach((b) => { b.disabled = false; });
});

// Cart changes run one after another, because each one rewrites the saved cart.
// Checkout only recalculates, so there a newer change replaces the older one.
let request, queue = Promise.resolve();
function swap(form, submitter) {
  const checkout = form.dataset.live === 'checkout', body = new URLSearchParams(new FormData(form, submitter));
  if (checkout) { body.set('action', 'update'); request?.abort(); request = new AbortController(); send(form, submitter, body, request.signal); return; }
  if (submitter?.closest('.stepper')) { // so quick repeated taps each count
    const [less, input, more] = submitter.parentElement.children, n = Number(submitter.value);
    input.value = n; less.value = n - 1; more.value = n + 1; more.disabled = n >= Number(input.max);
  }
  queue = queue.then(() => send(form, submitter, body));
}
// What someone typed while the answer was on its way is newer than the answer.
function keepTyping(form, next) {
  for (const el of form.querySelectorAll('[data-part] :is(input, textarea, select)[id]:not([data-reprice])')) {
    const to = next.getElementById(el.id); if (to?.tagName !== el.tagName || to.type !== el.type) continue;
    if (['checkbox', 'radio'].includes(el.type)) to.checked = el.checked; else if (el.type !== 'file') to.value = el.value;
  }
}
async function send(form, submitter, body, signal) {
  const parts = [...document.querySelectorAll('[data-part]')]; parts.forEach((p) => p.setAttribute('aria-busy', 'true'));
  try {
    const res = await fetch(form.getAttribute('action'), { method: 'POST', body, signal });
    if (res.status >= 500) throw new Error(String(res.status));
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    if (!doc.querySelector('[data-part]') || (form.dataset.live === 'checkout' && !doc.querySelector('[data-live=checkout]'))) { location.assign(res.url); return; }
    if (form.dataset.live) keepTyping(form, doc);
    const at = document.activeElement, focus = at?.id || submitter?.id, caret = at?.tagName === 'INPUT' && ['text', 'search', 'tel'].includes(at.type) ? at.selectionStart : null;
    for (const p of parts) { const next = doc.getElementById(p.id); if (next) p.replaceWith(next); }
    const shown = doc.querySelector('[data-cart-badge]'); if (shown) badge(shown.hidden ? 0 : Number.parseInt(shown.textContent, 10));
    if (focus) { const el = document.getElementById(focus); el?.focus({ preventScroll: true }); if (caret !== null) el?.setSelectionRange?.(caret, caret); }
    if (doc.querySelector('[data-errors]')) document.querySelector('[data-errors]')?.focus();
    watchBar();
  } catch (err) { if (err.name !== 'AbortError') { parts.forEach((p) => p.removeAttribute('aria-busy')); form.submit(); } }
}
document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-live]'); if (!form || form.dataset.live === 'checkout' || e.submitter?.hasAttribute('data-full')) return;
  e.preventDefault(); swap(form, e.submitter);
});
document.addEventListener('change', (e) => {
  const form = e.target.form; if (!form?.dataset.live) return;
  if (form.dataset.live === 'checkout') { if (e.target.matches('[data-reprice]')) swap(form); } else if (e.target.matches('[data-reprice]')) swap(form);
});
// One order only, however often the button is pressed.
document.querySelectorAll('[data-live=checkout] .no-js').forEach((b) => b.remove()); // so Enter pays, not recalculates
document.querySelector('[data-live=checkout]')?.addEventListener('submit', (e) => { const b = e.submitter; setTimeout(() => { if (b) b.disabled = true; }, 0); });
addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

let seen;
function watchBar() {
  const bar = document.querySelector('[data-cart-bar]'), main = document.querySelector('[data-cart-main]'); seen?.disconnect();
  if (bar && main) { seen = new IntersectionObserver(([x]) => { bar.hidden = x.isIntersecting; }); seen.observe(main); }
}
watchBar();
document.querySelector('[data-errors]')?.focus();

// A list of people from a file goes into the box, where it can be checked first.
document.querySelector('[data-people]')?.addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) document.getElementById(e.target.dataset.people).value = (await f.text()).replace(/^\uFEFF/, ''); });

const chapters = document.querySelector('[data-chapters]');
if (chapters) import('./player.js').then((m) => m.initPlayer(chapters.querySelector('[data-player]')));

// Starts the first ebook once per order. The button stays for browsers that block this.
const auto = document.querySelector('[data-autostart]');
if (auto) {
  const key = `started-${auto.dataset.autostart}`; let done = true;
  try { done = sessionStorage.getItem(key); sessionStorage.setItem(key, '1'); } catch { /* storage blocked: the button still works */ }
  if (!done) { const f = document.createElement('iframe'); f.hidden = true; f.src = auto.href; document.body.append(f); }
}
