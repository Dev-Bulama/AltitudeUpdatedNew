// Runs the scripts staff added, once the page itself is done. The server has
// already chosen them for this page and allowed only their own domains.
const list = JSON.parse(document.getElementById('embeds').textContent), phone = matchMedia('(max-width: 767px)').matches;

function run({ code, position }) {
  const box = document.createElement('template'); box.innerHTML = code;
  // A script written through innerHTML never runs, so each one is made again.
  for (const old of box.content.querySelectorAll('script')) { const s = document.createElement('script'); for (const a of old.attributes) s.setAttribute(a.name, a.value); s.textContent = old.textContent; if (s.src && !old.hasAttribute('async')) s.async = false; old.replaceWith(s); }
  document[position === 'head' ? 'head' : 'body'].append(box.content);
}

// The bar with the price and button stays usable: a chat button that lands on
// top of it moves up by the height of the bar.
const bar = document.querySelector('.buy-bar');
function clear() {
  const height = bar.hidden || getComputedStyle(bar).display === 'none' ? 0 : bar.offsetHeight;
  for (const top of document.body.children) if (!own.has(top)) for (const el of [top, ...top.querySelectorAll('*')]) {
    const s = getComputedStyle(el); if (s.position !== 'fixed' || s.display === 'none') continue;
    const r = el.getBoundingClientRect(); if (r.height > innerHeight * 0.6) { el.style.removeProperty('margin-bottom'); continue; } // an open chat
    if (innerHeight - r.bottom < 140) el.style.setProperty('margin-bottom', `${height}px`, 'important');
  }
}
const own = new Set(document.body.children);
if (bar) { let t; const soon = () => { clearTimeout(t); t = setTimeout(clear, 120); }; new MutationObserver(soon).observe(document.body, { childList: true }); new MutationObserver(soon).observe(bar, { attributes: true, attributeFilter: ['hidden'] }); addEventListener('resize', soon); for (const wait of [1500, 4000, 9000]) setTimeout(soon, wait); }

for (const s of list) if (s.device === 'all' || (s.device === 'mobile') === phone) setTimeout(() => { try { run(s); } catch (e) { console.warn('A script from the shop settings failed.', e); } }, s.delay_seconds * 1000);
