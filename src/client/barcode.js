// "Generate barcode": asks for the ISBN in a pop-up and shows the result.
// If anything fails, the button's own page does the same job.
const dialog = document.createElement('dialog'); dialog.className = 'sheet'; dialog.setAttribute('aria-labelledby', 'barcode-title'); document.body.append(dialog);
let book = '';
async function show(url, options) {
  const res = await fetch(url, { ...options, headers: { 'X-Fragment': '1' } }); if ((!res.ok && res.status !== 422) || !res.headers.get('vary')?.includes('X-Fragment')) throw new Error(String(res.status));
  dialog.innerHTML = await res.text(); // rendered and escaped by our own server
  if (!dialog.open) dialog.showModal(); const input = dialog.querySelector('[name=isbn]'), isbn = dialog.querySelector('[data-isbn]')?.dataset.isbn;
  if (res.status === 422 || !isbn) { input.focus(); input.select(); } else dialog.querySelector('.btn').focus();
  return res.ok ? isbn : '';
}
document.addEventListener('click', async (e) => {
  const png = e.target.closest('[data-png]'); if (png) { e.preventDefault(); return picture(png); }
  const link = e.target.closest('[data-barcode]'); if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return undefined;
  e.preventDefault(); book = link.dataset.barcode; try { await show(link.href); } catch { location.assign(link.href); } return undefined;
});
dialog.addEventListener('submit', async (e) => {
  const form = e.target; e.preventDefault(); const button = form.querySelector('button'), body = new URLSearchParams(new FormData(form)); button.disabled = true;
  try {
    const isbn = await show(form.getAttribute('action'), { method: 'POST', body }); if (!isbn) return;
    // The book's own form may be open behind: saving it must not undo this.
    const field = document.getElementById('f-isbn'); if (field) field.value = isbn;
    document.querySelectorAll(`[data-barcode="${book}"]`).forEach((b) => { b.firstChild.textContent = 'View barcode'; });
  } catch { form.submit(); }
});
/** The same drawing as a large picture, twelve dots to a stripe. */
function picture(link) {
  const img = new Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); c.toBlob((blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = link.dataset.png; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }, 'image/png'); };
  img.onerror = () => location.assign(link.href); img.src = link.href;
}
