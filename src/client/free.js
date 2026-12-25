// Free downloads: the email form opens in a pop-up over the page. Without
// JavaScript, or if anything fails, the link goes to the resource's own page.
const dialog = document.getElementById('free-popup');
let asked = 0;

function show(html) {
  dialog.innerHTML = html; // rendered and escaped by our own server
  if (!dialog.open) dialog.showModal();
  const file = dialog.querySelector('[data-autostart]');
  if (file) { const f = document.createElement('iframe'); f.hidden = true; f.src = file.href; document.body.append(f); file.focus(); return; }
  (dialog.querySelector('[data-errors]') || (matchMedia('(pointer: fine)').matches && dialog.querySelector('input[type=email]')) || dialog.querySelector('[data-close]')).focus();
}
async function get(url, options) {
  const res = await fetch(url, { ...options, headers: { 'X-Fragment': '1' } });
  if (!res.ok && res.status !== 422) throw new Error(String(res.status)); return res.text();
}
document.addEventListener('click', async (e) => {
  const link = e.target.closest('[data-free]'); if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault(); const mine = asked += 1;
  try { const html = await get(link.href); if (mine === asked) show(html); } catch { location.assign(link.href); }
});
dialog.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-free-form]'); if (!form) return;
  e.preventDefault(); const button = form.querySelector('button:not([type])'), body = new URLSearchParams(new FormData(form)); button.disabled = true;
  try { show(await get(form.getAttribute('action'), { method: 'POST', body })); } catch { form.submit(); }
});
