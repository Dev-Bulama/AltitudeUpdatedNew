// One question at a time. Without JavaScript the whole form shows at once.
const form = document.querySelector('[data-audit]'), steps = [...form.querySelectorAll('[data-step]')], last = steps.length - 1;
const el = (s) => form.querySelector(s), next = el('[data-audit-next]'), count = el('[data-audit-count]'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const KEY = 'altitude-audit', picked = (s) => s.querySelector('input[type=radio]:checked');
const store = (fn) => { try { return fn(sessionStorage); } catch { return null; } }; // private windows can refuse
let at = 0, timer;

const saved = JSON.parse(store((s) => s.getItem(KEY)) || '{}');
if (!form.querySelector('[data-errors]')) for (const [name, value] of Object.entries(saved)) { const input = [...form.querySelectorAll('input[type=radio]')].find((i) => i.name === name && i.value === value); if (input) input.checked = true; }
const keep = () => store((s) => s.setItem(KEY, JSON.stringify(Object.fromEntries([...form.querySelectorAll('input[type=radio]:checked')].map((i) => [i.name, i.value])))));

function show(i, focus = true) {
  clearTimeout(timer); at = Math.max(0, Math.min(last, i)); steps.forEach((s, n) => { s.hidden = n !== at; });
  count.textContent = at === last ? 'Last step' : `Question ${at + 1} of ${last}`; el('[data-audit-bar]').style.width = `${(at / last) * 100}%`;
  el('[data-audit-back]').style.visibility = at ? '' : 'hidden'; next.hidden = at === last; next.firstElementChild.disabled = at !== last && !picked(steps[at]);
  if (!focus) return;
  const to = at === last ? el('#f-name') : steps[at]; to.focus({ preventScroll: true }); form.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
}
const go = () => { if (at < last && picked(steps[at])) show(at + 1); };

el('[data-audit-top]').hidden = false;
el('[data-audit-back]').addEventListener('click', () => show(at - 1)); next.firstElementChild.addEventListener('click', go);
form.addEventListener('change', (e) => { if (e.target.type === 'radio') { keep(); next.firstElementChild.disabled = false; } });
// A tap or click moves on. Arrow keys only choose, so nobody is rushed past an answer.
let pointer = false; form.addEventListener('pointerdown', () => { pointer = true; }); form.addEventListener('keydown', () => { pointer = false; });
form.addEventListener('click', (e) => { if (e.target.type === 'radio' && pointer) { clearTimeout(timer); timer = setTimeout(go, 220); } });
addEventListener('keydown', (e) => {
  if (at === last || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target.matches?.('input:not([type=radio]),textarea,select'))) return;
  if (/^[1-4]$/.test(e.key)) { const input = steps[at].querySelectorAll('input[type=radio]')[e.key - 1]; if (input) { e.preventDefault(); input.checked = true; keep(); go(); } }
  else if (e.key === 'Enter' && e.target.type === 'radio') { e.preventDefault(); go(); }
});
form.addEventListener('submit', () => store((s) => s.removeItem(KEY)));

// Come back to the first gap, or to the details when only those need fixing.
const gap = steps.findIndex((s, i) => i < last && !picked(s)), wrong = Boolean(form.querySelector('[data-errors]'));
show(wrong ? (gap < 0 ? last : gap) : gap < 0 ? last : gap, false);
form.querySelector('[data-errors]')?.focus();
